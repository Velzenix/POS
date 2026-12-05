'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vlic-'));
process.env.VELZENIX_LICENSE_FILE = path.join(tmp, 'license.key');
const lic = require('../api/src/licensing/license');
const guard = require('../api/src/middleware/license-guard');

const toolDir = path.join(__dirname, '..', '..', 'license-tool');
const hasTool = fs.existsSync(path.join(toolDir, 'private.pem'));
function issue(extra) {
  const args = ['generate-license.js', '--customer', 'T', ...extra];
  const out = execFileSync('node', args, { cwd: toolDir }).toString();
  return out.split('\n').find((l) => /^[\w-]{20,}\.[\w-]{20,}$/.test(l.trim())).trim();
}
const day = 86400000;
const payload = (o) => ({ customer: 'T', expires: new Date(Date.now() + 30 * day).toISOString().slice(0, 10), graceDays: 3, ...o });

test('evaluate: active, expiring, grace, expired, clock rollback', () => {
  const now = Date.now();
  assert.strictEqual(lic.evaluate(payload({}), now, 0).state, 'active');
  assert.strictEqual(lic.evaluate(payload({ expires: new Date(now + 5 * day).toISOString().slice(0, 10) }), now, 0).state, 'expiring');
  assert.strictEqual(lic.evaluate(payload({ expires: new Date(now - 1 * day).toISOString().slice(0, 10) }), now, 0).state, 'grace');
  assert.strictEqual(lic.evaluate(payload({ expires: new Date(now - 10 * day).toISOString().slice(0, 10) }), now, 0).state, 'expired');
  assert.strictEqual(lic.evaluate(payload({}), now - 5 * day, now).state, 'tampered');
  assert.strictEqual(lic.evaluate(null, now, 0).state, 'unlicensed');
});

test('keys: valid verifies, edited or garbage is refused', { skip: !hasTool }, () => {
  const key = issue(['--days', '30', '--users', '3']);
  assert.strictEqual(lic.verifyKey(key).ok, true);
  assert.strictEqual(lic.verifyKey(key).payload.maxUsers, 3);
  const [p, s] = key.split('.');
  const edited = JSON.parse(Buffer.from(p, 'base64url').toString());
  edited.maxUsers = 999;
  assert.strictEqual(lic.verifyKey(Buffer.from(JSON.stringify(edited)).toString('base64url') + '.' + s).ok, false);
  assert.strictEqual(lic.verifyKey('nonsense').ok, false);
  const other = crypto.generateKeyPairSync('ed25519');
  const body = Buffer.from(JSON.stringify(edited));
  const forged = body.toString('base64url') + '.' + crypto.sign(null, body, other.privateKey).toString('base64url');
  assert.strictEqual(lic.verifyKey(forged).ok, false);
});

test('activate writes the key and status reflects the limits', { skip: !hasTool }, () => {
  assert.strictEqual(lic.status().state, 'unlicensed');
  const key = issue(['--days', '90', '--users', '2', '--items', '10', '--branches', '1', '--registers', '2']);
  const r = lic.activate(key);
  assert.strictEqual(r.ok, true);
  const s = lic.status();
  assert.strictEqual(s.state, 'active');
  assert.deepStrictEqual(s.limits, { users: 2, items: 10, branches: 1, registers: 2 });
});

test('guard: limits are enforced per creation path', async () => {
  const counts = { users: 2, items: 9, branches: 1 };
  const fake = {
    collection: (c) => ({
      countDocuments: async () => counts[c],
      find: () => ({ toArray: async () => [{ register: [{}, {}] }] }),
      findOne: async () => ({ register: [{}, {}] }),
    }),
  };
  const Module = require('module');
  const basePath = require.resolve('../api/src/models/base.model');
  const stub = new Module(basePath); stub.filename = basePath; stub.loaded = true; stub.exports = { database: fake };
  require.cache[basePath] = stub;
  require('../api/src/db/tenant-context').currentDb = () => fake;
  const st = { enforced: true, state: 'active', limits: { users: 2, items: 10, branches: 1, registers: 2 } };
  const run = (m, p, b) => guard.check(m, p, b, st);
  assert.match(await run('POST', '/api/users', {}), /User limit/);
  assert.match(await run('POST', '/users/register', {}), /User limit/);
  assert.strictEqual(await run('PUT', '/api/users/abc', {}), '');
  assert.strictEqual(await run('POST', '/api/items', {}), '');
  assert.match(await run('POST', '/api/items', {}).then(async () => { counts.items = 10; return run('POST', '/api/items', {}); }), /Item limit/);
  counts.items = 8;
  assert.match(await run('POST', '/api/items/itemsImport', { items: [1, 2, 3] }), /Item limit/);
  assert.match(await run('POST', '/api/branches', {}), /Branch limit/);
  counts.branches = 0;
  assert.match(await run('POST', '/api/branches', { register: ['a', 'b', 'c'] }), /Register limit/);
  assert.strictEqual(await run('POST', '/api/branches', { register: [] }), '');
  assert.strictEqual(await run('PUT', '/api/branches/64b000000000000000000001', { register: ['a', 'b'] }), '');
  assert.match(await run('PUT', '/api/branches/64b000000000000000000001', { register: ['a', 'b', 'c', 'd'] }), /Register limit/);
  assert.strictEqual(await run('GET', '/api/items', {}), '');
});

test('guard: expired / unlicensed is read-only, login and licence still work', async () => {
  const exp = { enforced: true, state: 'expired', expires: '2025-01-01', limits: {} };
  const none = { enforced: true, state: 'unlicensed', limits: {} };
  assert.match(await guard.check('POST', '/api/sales', {}, exp), /expired/);
  assert.match(await guard.check('POST', '/api/items', {}, none), /not activated/);
  assert.strictEqual(await guard.check('GET', '/api/sales', {}, exp), '');
  assert.strictEqual(await guard.check('POST', '/api/users/login', {}, exp), '');
  assert.strictEqual(await guard.check('POST', '/license/activate', {}, none), '');
  assert.strictEqual(await guard.check('POST', '/api/sales/claimPrintJobs', {}, none), '');
  assert.strictEqual(await guard.check('POST', '/api/sales/printJobsNeedingAttention', {}, exp), '');
  assert.match(await guard.check('POST', '/api/sales', {}, none), /not activated/);
  assert.strictEqual(await guard.check('POST', '/api/sales', {}, { enforced: false }), '');
});

test('trade and brand: a key sets the trade, writes the brand, tolerates pasted whitespace', { skip: !hasTool }, () => {
  const brandDir = path.join(tmp, 'brand');
  process.env.VELZENIX_BRAND_DIR = brandDir;
  const key = issue(['--trade', 'clothing', '--brand', 'Example Brand', '--days', '60']);
  const wrapped = key.slice(0, 40) + '\n  ' + key.slice(40, 90) + ' \r\n' + key.slice(90);
  const r = lic.activate(wrapped);
  assert.strictEqual(r.ok, true);
  const s = lic.status();
  assert.strictEqual(s.trade, 'clothing');
  assert.strictEqual(s.features.restaurant, false);
  assert.strictEqual(s.brand, 'Example Brand');
  const brand = JSON.parse(fs.readFileSync(path.join(brandDir, 'brand.json'), 'utf8'));
  assert.deepStrictEqual([brand.enabled, brand.name], [true, 'Example Brand']);

  const rest = lic.activate(issue(['--trade', 'restaurant', '--days', '60']));
  assert.strictEqual(rest.ok, true);
  const s2 = lic.status();
  assert.strictEqual(s2.features.restaurant, true);
  assert.strictEqual(s2.brand, '');
  assert.strictEqual(JSON.parse(fs.readFileSync(path.join(brandDir, 'brand.json'), 'utf8')).enabled, false);
});

test('older keys without a trade still work (edition clothing means clothing)', () => {
  assert.strictEqual(lic.tradeOf({ edition: 'clothing' }), 'clothing');
  assert.strictEqual(lic.tradeOf({}), 'all');
  assert.strictEqual(lic.tradeOf({ trade: 'nonsense' }), 'all');
});

test('hidden sections: trade defaults plus what the key adds, unknown names ignored', { skip: !hasTool }, () => {
  const h = lic.hiddenFor('clothing', { hide: ['integrations', 'nonsense'] });
  assert.ok(h.sections.includes('restaurant') && h.sections.includes('integrations'));
  assert.ok(!h.sections.includes('nonsense'));
  assert.ok(h.routes.includes('#/settings/integrations') && h.routes.includes('#/kot_v2'));
  assert.deepStrictEqual(lic.hiddenFor('all', {}).routes, []);

  lic.activate(issue(['--trade', 'clothing', '--hide', 'extensions,updates', '--days', '60']));
  const s = lic.status();
  assert.ok(s.hide.routes.includes('#/extensions') && s.hide.routes.includes('#/settings/updates'));
  assert.strictEqual(s.features.restaurant, false);
  assert.throws(() => issue(['--trade', 'clothing', '--hide', 'bogus']));
});
