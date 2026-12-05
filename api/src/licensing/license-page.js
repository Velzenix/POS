(function () {
  function api(p) { return '/license' + p; }
  function el(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  var names = { active: 'Active', expiring: 'Expiring soon', grace: 'Expired - grace period', expired: 'Expired', unlicensed: 'Not activated', tampered: 'Clock problem' };
  function row(k, v) { return '<div class="row"><span>' + k + '</span><b>' + esc(v) + '</b></div>'; }
  function show(s) {
    if (!s.enforced) { el('info').innerHTML = row('Licence', 'Not required for this edition'); return; }
    var l = s.limits || {};
    el('info').innerHTML =
      '<div class="row"><span>Status</span><span class="badge ' + esc(s.state) + '">' + esc(names[s.state] || s.state) + '</span></div>' +
      row('Trade', s.tradeLabel || s.trade) + (s.brand ? row('Brand', s.brand) : '') + row('Licensed to', s.customer || '-') + row('Expires', s.expires || '-') +
      (s.daysLeft != null && s.expires ? row('Days left', s.daysLeft < 0 ? 'Expired' : s.daysLeft) : '') +
      row('Max users', l.users || 'No limit') + row('Max items', l.items || 'No limit') +
      row('Max branches', l.branches || 'No limit') + row('Max registers', l.registers || 'No limit');
  }
  function load() {
    fetch(api('/status'), { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (j) { show(j.data || {}); })
      .catch(function () { el('info').textContent = 'Could not read the licence status.'; });
  }
  el('go').addEventListener('click', function () {
    var key = el('key').value.trim();
    if (!key) { el('msg').className = 'err'; el('msg').textContent = 'Paste a key first.'; return; }
    fetch(api('/activate'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key: key }) })
      .then(function (r) { return r.json(); })
      .then(function (j) { el('msg').className = j.type === 'success' ? 'ok' : 'err'; el('msg').textContent = j.message || ''; if (j.type === 'success') { el('key').value = ''; load(); } })
      .catch(function () { el('msg').className = 'err'; el('msg').textContent = 'Could not reach the app.'; });
  });
  load();
})();
