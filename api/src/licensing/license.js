'use strict';
/*
 * Velzenix licence: limits on users, items, branches, registers and an expiry
 * date, carried in a signed key.
 *
 * A key is  base64url(payload-json) + '.' + base64url(ed25519-signature).
 * The PRIVATE key never ships; only the public half is embedded below, so a
 * client can read and verify a key but cannot make one. (The source is open, so
 * a determined developer could still remove the check - this is a business
 * control, not DRM.)
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const PUBLIC_KEY_DER_B64 = 'MCowBQYDK2VwAyEALgqyyqsjGCCZS3qH4XWfI/9mOtFDZJbrRA9Pcd1wY2Y=';
const DAY = 86400000;

const TRADE_CFG = (() => {
  try { return JSON.parse(fs.readFileSync(path.join(__dirname, 'trades.json'), 'utf8')); }
  catch (e) { return { sections: {}, trades: { all: { label: 'All features', restaurant: true, hide: [] } } }; }
})();
const TRADES = TRADE_CFG.trades;
const SECTIONS = TRADE_CFG.sections || {};
/* A key issued before trades existed carries edition 'clothing'; honour it. */
function tradeOf(payload) {
  const t = String((payload && (payload.trade || payload.edition)) || 'all').toLowerCase();
  return TRADES[t] ? t : 'all';
}

const SETTINGS = (() => {
  try { return JSON.parse(fs.readFileSync(path.join(__dirname, 'edition.json'), 'utf8')); }
  catch (e) { return { enforce: false, edition: 'standard' }; }
})();

function b64u(buf) { return Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, ''); }
function fromB64u(s) { return Buffer.from(String(s).replace(/-/g, '+').replace(/_/g, '/'), 'base64'); }

function appDataDir() {
  if (process.env.VELZENIX_USER_DATA) return process.env.VELZENIX_USER_DATA;
  if (process.platform === 'win32') return path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'velzenix');
  if (process.platform === 'darwin') return path.join(os.homedir(), 'Library', 'Application Support', 'velzenix');
  return path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'velzenix');
}
function licenseFile() { return process.env.VELZENIX_LICENSE_FILE || path.join(appDataDir(), 'license.key'); }
function stampFile() { return path.join(path.dirname(licenseFile()), 'license.seen'); }

/* Verify a key string. Returns { ok, payload, reason }. */
function verifyKey(key, publicKeyDerB64) {
  try {
    const parts = String(key || '').replace(/\s+/g, '').split('.');
    if (parts.length !== 2) return { ok: false, reason: 'Key format is wrong.' };
    const payloadBuf = fromB64u(parts[0]);
    const pub = crypto.createPublicKey({ key: Buffer.from(publicKeyDerB64 || PUBLIC_KEY_DER_B64, 'base64'), format: 'der', type: 'spki' });
    if (!crypto.verify(null, payloadBuf, pub, fromB64u(parts[1]))) return { ok: false, reason: 'Key is not valid (signature mismatch).' };
    const payload = JSON.parse(payloadBuf.toString('utf8'));
    return { ok: true, payload };
  } catch (e) {
    return { ok: false, reason: 'Key could not be read.' };
  }
}

function readKey() {
  try { return fs.readFileSync(licenseFile(), 'utf8').replace(/\s+/g, ''); } catch (e) { return ''; }
}

/* The newest date this machine has ever seen: winding the clock back must not
   revive an expired licence. Tolerates one day of drift. */
function lastSeen() {
  try { return Number(fs.readFileSync(stampFile(), 'utf8')) || 0; } catch (e) { return 0; }
}
function touchSeen(now) {
  try {
    if (now > lastSeen()) {
      fs.mkdirSync(path.dirname(stampFile()), { recursive: true });
      fs.writeFileSync(stampFile(), String(now));
    }
  } catch (e) { /* read-only disk: licence still works */ }
}

/*
 * Pure evaluation (testable): given a payload and a clock, what is the state?
 *   state: 'active' | 'expiring' | 'grace' | 'expired' | 'unlicensed' | 'tampered'
 */
function evaluate(payload, now, seen) {
  if (!payload) return { state: 'unlicensed' };
  if (seen && now < seen - DAY) return { state: 'tampered', payload };
  const exp = Date.parse(payload.expires);
  if (!isFinite(exp)) return { state: 'unlicensed', payload };
  const endOfDay = exp + DAY - 1;
  const grace = Math.max(0, Number(payload.graceDays) || 0) * DAY;
  const daysLeft = Math.ceil((endOfDay - now) / DAY);
  if (now <= endOfDay) return { state: daysLeft <= 14 ? 'expiring' : 'active', daysLeft, payload };
  if (now <= endOfDay + grace) return { state: 'grace', daysLeft, payload };
  return { state: 'expired', daysLeft, payload };
}

/*
 * The customer's brand: the app already supports white-labelling through a
 * brand folder (brand.json + brand-logo.png + brand-login-logo.png). A licence
 * that carries a brand name writes brand.json there, so the sidebar, window
 * title and sign-in page show the customer's name. Logos are dropped into the
 * same folder by hand.
 */
function brandDir() { return process.env.VELZENIX_BRAND_DIR || path.join(appDataDir(), 'brand'); }
let brandSynced = null;
function syncBrand(payload) {
  try {
    const name = String((payload && payload.brand) || '').trim();
    if (brandSynced === name) return;
    const file = path.join(brandDir(), 'brand.json');
    let current = {};
    try { current = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { /* none yet */ }
    if (name) {
      if (current.enabled && current.name === name && current.source === 'license') { brandSynced = name; return; }
      fs.mkdirSync(brandDir(), { recursive: true });
      fs.writeFileSync(file, JSON.stringify({ ...current, enabled: true, name, source: 'license' }, null, 2));
    } else if (current.source === 'license') {
      fs.writeFileSync(file, JSON.stringify({ ...current, enabled: false }, null, 2));
    }
    brandSynced = name;
  } catch (e) { /* branding must never stop the till */ }
}

/* What to hide for a trade: its own defaults plus anything the key adds. */
function hiddenFor(trade, payload) {
  const extra = Array.isArray(payload && payload.hide) ? payload.hide : [];
  const names = Array.from(new Set([...(TRADES[trade].hide || []), ...extra])).filter((n) => SECTIONS[n]);
  const routes = [].concat(...names.map((n) => SECTIONS[n]));
  return { sections: names, routes };
}

function status(now = Date.now()) {
  if (!SETTINGS.enforce) return { enforced: false, state: 'active', edition: SETTINGS.edition, trade: 'all', tradeLabel: TRADES.all.label, features: { restaurant: true }, hide: { sections: [], routes: [] }, brand: '', limits: {} };
  const key = readKey();
  const v = key ? verifyKey(key) : { ok: false };
  const ev = evaluate(v.ok ? v.payload : null, now, lastSeen());
  if (ev.state !== 'tampered') touchSeen(now);
  const p = ev.payload || {};
  const usable = ['active', 'expiring', 'grace'].includes(ev.state);
  if (usable) syncBrand(p);
  const trade = usable ? tradeOf(p) : 'all';
  const hide = usable ? hiddenFor(trade, p) : { sections: [], routes: [] };
  return {
    enforced: true,
    edition: SETTINGS.edition,
    trade,
    tradeLabel: TRADES[trade].label,
    features: { restaurant: !!TRADES[trade].restaurant && !hide.sections.includes('restaurant') },
    hide,
    brand: usable ? String(p.brand || '') : '',
    state: ev.state,
    daysLeft: ev.daysLeft,
    customer: p.customer || '',
    expires: p.expires || '',
    limits: { users: p.maxUsers, items: p.maxItems, branches: p.maxBranches, registers: p.maxRegisters },
    invalidReason: key && !v.ok ? v.reason : '',
  };
}

function activate(key) {
  const v = verifyKey(key);
  if (!v.ok) return { ok: false, message: v.reason };
  const ev = evaluate(v.payload, Date.now(), lastSeen());
  if (ev.state === 'expired') return { ok: false, message: 'This key has already expired.' };
  fs.mkdirSync(path.dirname(licenseFile()), { recursive: true });
  fs.writeFileSync(licenseFile(), String(key).replace(/\s+/g, ''));
  brandSynced = null;
  return { ok: true, message: 'Licence activated for ' + (v.payload.customer || 'this shop') + '.', status: status() };
}

module.exports = { TRADES, SECTIONS, hiddenFor, tradeOf, brandDir, SETTINGS, verifyKey, evaluate, status, activate, licenseFile, DAY, b64u };
