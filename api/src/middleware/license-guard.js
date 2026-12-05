'use strict';
/*
 * Enforces the licence (see src/licensing/license.js).
 *
 *  - Expired / not activated / clock wound back  -> the app becomes read-only:
 *    everything can be looked at, nothing can be saved, except signing in and
 *    activating a key.
 *  - Creating a user, item, branch or register past the licence limit is refused.
 *
 * It looks at the request path only, so it protects every way in (screens,
 * imports, mobile) without touching the controllers.
 */
const path = require('path');
const express = require('express');
const lic = require('../licensing/license');

const CONTACT = 'Contact Velzenix Infotech - Phone 6385336777, velzenixinfotech@gmail.com.';
const SAFE = new Set(['GET', 'HEAD', 'OPTIONS']);

/* Writes allowed even when the licence is not usable. */
const ALWAYS_ALLOWED = [
  /^\/license(\/|$)/,
  /^\/users\/(login|verify|logOut|mobileLogin|kioskMobileLogin|updateNewPassword)$/i,
  /^\/auth(\/|$)/,
  /^\/auth-utils(\/|$)/,
  /^\/install(\/|$)/,
  /^\/client-errors(\/|$)/,
  /* The till polls these in the background to print what is already queued. */
  /^\/sales\/(claimPrintJobs|printJobsNeedingAttention)$/i,
];

function normalize(p) {
  let s = String(p || '/').split('?')[0].replace(/\/+$/, '') || '/';
  if (s === '/api' || s.startsWith('/api/')) s = s.slice(4) || '/';
  return s;
}

function db() {
  const { currentDb } = require('../db/tenant-context');
  const BaseModel = require('../models/base.model');
  return currentDb(BaseModel.database);
}

const notDeleted = { deleted: { $ne: true } };
async function count(collection) { return db().collection(collection).countDocuments(notDeleted); }

async function registerTotal() {
  const rows = await db().collection('branches').find({}, { projection: { register: 1 } }).toArray();
  return rows.reduce((n, b) => n + (Array.isArray(b.register) ? b.register.length : 0), 0);
}
async function registersOf(branchId) {
  const { ObjectId } = require('mongodb');
  try {
    const b = await db().collection('branches').findOne({ _id: new ObjectId(String(branchId)) }, { projection: { register: 1 } });
    return b && Array.isArray(b.register) ? b.register.length : 0;
  } catch (e) { return 0; }
}

function incoming(body) {
  if (!body || typeof body !== 'object') return 1;
  for (const k of ['items', 'rows', 'data', 'variants', 'members']) if (Array.isArray(body[k]) && body[k].length) return body[k].length;
  return 1;
}

function blocked(res, code, message) {
  return res.status(code).json({ type: 'error', status: false, message, data: null, license: true });
}

/* Decide: returns a message string if the request must be refused, else ''. */
async function check(method, rawPath, body, status) {
  if (!status.enforced) return '';
  if (SAFE.has(method)) return '';
  const p = normalize(rawPath);
  if (ALWAYS_ALLOWED.some((re) => re.test(p))) return '';

  if (['unlicensed', 'expired', 'tampered'].includes(status.state)) {
    if (status.state === 'unlicensed') return 'This copy is not activated. Open /license in the app and enter your licence key. ' + CONTACT;
    if (status.state === 'tampered') return 'The computer clock is behind a date it was already set to. Correct the date and time to continue. ' + CONTACT;
    return 'Your licence expired on ' + status.expires + '. The app is read-only until it is renewed. ' + CONTACT;
  }

  const L = status.limits || {};
  const lower = p.toLowerCase();

  if (method === 'POST' && (lower === '/users' || lower === '/users/register') && L.users > 0) {
    if ((await count('users')) >= L.users) return 'User limit reached (' + L.users + '). ' + CONTACT;
  }
  if (method === 'POST' && ['/items', '/items/instanceiteminsert', '/items/createfamily', '/items/itemsimport'].includes(lower) && L.items > 0) {
    if ((await count('items')) + incoming(body) > L.items) return 'Item limit reached (' + L.items + ' items). ' + CONTACT;
  }
  if (method === 'POST' && lower === '/branches' && L.branches > 0) {
    if ((await count('branches')) >= L.branches) return 'Branch limit reached (' + L.branches + '). ' + CONTACT;
  }
  if (L.registers > 0 && ((method === 'POST' && lower === '/branches') || (method === 'PUT' && /^\/branches\/[^/]+$/.test(lower)))) {
    const names = Array.isArray(body && body.register) ? body.register.filter(Boolean).length : 0;
    if (names) {
      const total = await registerTotal();
      const own = method === 'PUT' ? await registersOf(p.split('/')[2]) : 0;
      if (total - own + names > L.registers) return 'Register limit reached (' + L.registers + '). ' + CONTACT;
    }
  }
  return '';
}

function guard(req, res, next) {
  let status;
  try { status = lic.status(); } catch (e) { return next(); }
  if (!status.enforced || SAFE.has(req.method)) return next();
  check(req.method, req.originalUrl || req.path, req.body, status).then((msg) => {
    if (msg) return blocked(res, 402, msg);
    next();
  }).catch((err) => {
    /* A counting failure must not stop a till: fail open, but say so. */
    console.error('[license] check skipped:', err.message);
    next();
  });
}

const router = express.Router();
router.get('/status', (req, res) => {
  const s = lic.status();
  res.set('Cache-Control', 'no-store');
  res.json({ type: 'success', data: s });
});
router.post('/activate', (req, res) => {
  const r = lic.activate(req.body && req.body.key);
  res.status(r.ok ? 200 : 400).json({ type: r.ok ? 'success' : 'error', message: r.message, data: r.status || null });
});
router.get(['/', '/page'], (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.sendFile(path.join(__dirname, '../licensing/license.html'));
});
router.get('/license.js', (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.sendFile(path.join(__dirname, '../licensing/license-page.js'));
});

module.exports = { guard, router, check, normalize };
