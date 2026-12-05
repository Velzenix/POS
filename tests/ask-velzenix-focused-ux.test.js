'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { JSDOM } = require('jsdom');
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const chat = read('frontend/modules/ask_velzenix.html');
const settings = new JSDOM(read('frontend/modules/settings_write.html')).window.document.querySelector('#v-pills-ai').outerHTML;
const script = read('frontend/static/script/js/modules/js/ask_velzenix.js');
function setup(admin = true) {
  const dom = new JSDOM(chat + settings);
  const $ = require('jquery')(dom.window), calls = [];
  $.fn.modal = function () { return this; };
  const VelzenixPro = { HideSideBarModal() {}, i18n: { t: (_key, fallback) => fallback }, alert() {}, settings: { ai: { load() { calls.push('provider'); } } },
    get(url, done) { calls.push(url); done({ data: url === 'ask-velzenix/status' ? { enabled: true, admin, scope: { license: 'shop', branch_id: 'outlet', user_id: 'user' }, preferences: {} } : [] }); }, request() {} };
  vm.runInNewContext(script, { VelzenixPro, $, window: dom.window });
  VelzenixPro.askvelzenix.bind();
  return { dom, $, VelzenixPro, calls, ui: VelzenixPro.askvelzenix };
}
test('conversation opens without settings controls or admin API requests', () => {
  const { $, ui, calls } = setup();
  ui.showDataTablePage();
  assert.equal($('#askvelzenix #ask_velzenix_admin').length, 0);
  assert.equal($('#ask_velzenix_suggestions button').length, 3);
  assert.equal($('#ask_history_panel').prop('hidden'), true);
  assert.deepEqual(calls, ['ask-velzenix/status']);
});
test('settings gate admin data and lazy load only the selected tab', () => {
  const { $, ui, calls } = setup();
  ui.showSettings();
  assert.deepEqual(calls, ['ask-velzenix/status']);
  ui.settingsTab('knowledge');
  assert.equal($('.ask-settings-panel:not([hidden])').attr('id'), 'ask-settings-knowledge');
  assert.equal($('#ask-tab-knowledge').attr('aria-selected'), 'true');
  assert.equal(calls.at(-1), 'ask-velzenix/documents');
  ui.settingsTab('usage');
  assert.deepEqual(calls.slice(-3), ['provider', 'ask-velzenix/audit', 'ask-velzenix/recovery']);
  const denied = setup(false);
  denied.ui.showSettings(); denied.ui.settingsTab('knowledge');
  assert.deepEqual(denied.calls, ['ask-velzenix/status']);
  assert.equal(denied.$('#ask_velzenix_admin').css('display'), 'none');
});
test('preferences retain form ownership across tabs and save every section', () => {
  const { $, ui, VelzenixPro } = setup();
  ui.showSettings(); ui.settingsTab('access');
  let saved;
  VelzenixPro.request = options => { saved = JSON.parse(options.data); };
  $('#ask_pref_help_roles').val(['staff']);
  $('#ask_pref_retention').val('90');
  $('#ask_pref_own_semantic').prop('checked', true);
  $('.ask-allowed-action[value="stock_count"]').prop('checked', true);
  $('#ask_velzenix_preferences_form').trigger('submit');
  assert.deepEqual(saved.roles.help, ['staff']); assert.equal(saved.retention_days, 90);
  assert.equal(saved.own_key_semantic, true); assert.deepEqual(saved.allowed_actions, ['stock_count']);
  $('[id^="ask_pref_"],#ask_help_instructions,.ask-allowed-action').each(function () { assert.equal(this.form.id, 'ask_velzenix_preferences_form'); });
});

test('disabled Ask Velzenix never loads protected settings tab APIs', () => {
  const { ui, calls } = setup();
  ui.showSettings();
  ui.setEnabled(false);
  const before = calls.length;
  for (const tab of ['knowledge', 'usage', 'schedules']) ui.settingsTab(tab);
  assert.equal(calls.length, before);
});

test('one AI usage save writes provider settings before assistant preferences', () => {
  const { $, ui, VelzenixPro } = setup();
  ui.showSettings(); ui.settingsTab('usage');
  let finishProvider;
  let preferenceWrites = 0;
  VelzenixPro.settings.ai.save = done => { finishProvider = done; };
  VelzenixPro.request = () => { preferenceWrites++; };
  $('#ask_velzenix_preferences_form').triggerHandler('submit');
  assert.equal($('#ai_save').length, 0);
  assert.equal(preferenceWrites, 0);
  finishProvider();
  assert.equal(preferenceWrites, 1);
});
test('question progress, Enter and new conversation keep the chat usable', () => {
  const { $, ui, VelzenixPro } = setup();
  ui.showDataTablePage();
  let complete, payload;
  VelzenixPro.request = (options, done) => { payload = JSON.parse(options.data); complete = done; };
  $('#ask_velzenix_question').val('How are sales today?').trigger($.Event('keydown', { key: 'Enter' }));
  assert.equal(payload.question, 'How are sales today?');
  assert.equal($('#ask_velzenix_welcome').prop('hidden'), true);
  assert.equal($('#ask_velzenix_progress').prop('hidden'), false);
  assert.equal($('#ask_new_conversation').prop('disabled'), true);
  complete({ type: 'success', data: { answer: 'A real answer', conversation_id: 'saved' } });
  assert.equal($('#ask_velzenix_progress').prop('hidden'), true);
  $('#ask_new_conversation').trigger('click');
  assert.equal(ui.conversationId, null); assert.equal($('#ask_velzenix_thread').text(), '');
  assert.equal($('#ask_velzenix_welcome').prop('hidden'), false);
});
test('source review escapes untrusted content and publishes only after explicit review', () => {
  const { $, ui, VelzenixPro } = setup(); let writes = 0;
  VelzenixPro.get = (url, done) => done({ data: url.includes('?review=1') ? { title: 'Draft', content: '<img src=x onerror=alert(1)>', revision: 'r1', status: 'draft' } : [{ _id: 'source', title: 'Draft', kind: 'faq', status: 'draft', revision: 'r1' }, { _id: 'shared', title: 'Guide', origin: 'velzenix-intranet', status: 'published' }] });
  VelzenixPro.request = (options, done) => { writes++; assert.equal(JSON.parse(options.data).status, 'published'); done({ type: 'success' }); };
  ui.loadDocuments();
  assert.equal($('#ask_velzenix_documents .ask-doc-review').length, 1);
  assert.equal($('#ask_velzenix_shared_documents .ask-doc-review').length, 1);
  $('#ask_velzenix_documents .ask-doc-review').trigger('click');
  assert.equal(writes, 0); assert.equal($('#ask_source_content img').length, 0);
  assert.match($('#ask_source_content').text(), /<img/);
  $('#ask_source_publish').trigger('click'); assert.equal(writes, 1);
});
test('a late source response cannot replace the document currently being reviewed', () => {
  const { $, VelzenixPro } = setup(); const pending = [];
  VelzenixPro.get = (_url, done) => pending.push(done);
  $('#ask_velzenix_documents').html('<button class="ask-doc-review" data-id="first">First</button><button class="ask-doc-review" data-id="second">Second</button>');
  $('.ask-doc-review').eq(0).trigger('click'); $('.ask-doc-review').eq(1).trigger('click');
  pending[1]({ data: { title: 'Second', content: 'Second content', status: 'draft' } });
  pending[0]({ data: { title: 'First', content: 'First content', status: 'draft' } });
  assert.match($('#ask_source_title').text(), /^Second/);
  assert.equal($('#ask_source_content').text(), 'Second content');
  assert.equal($('#ask_source_publish').length, 1);
});
