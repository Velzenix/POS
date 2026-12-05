const express = require('express');
const router = express.Router();
const campaignController = require('../controllers/campaign.controller');
const { protect } = require('../middleware/auth');

const bindController = (handler) => {
  if (typeof handler === 'function') return handler.bind(campaignController);
  return (req, res) => campaignController.error(res, 'Handler not implemented', 501);
};

// Every campaign route needs an authenticated user (sets req.user + tenant context).
router.use(protect);

// ---- campaign poster routes (one poster image used by WhatsApp campaigns) ----
const posterFs = require('fs');
const posterPath = require('path');
const posterDir = () => posterPath.join(process.env.APPDATA || require('os').homedir(), 'velzenix');
const posterNames = ['campaign-poster.jpg', 'campaign-poster.png'];
const posterFind = () => {
  for (const n of posterNames) {
    const p = posterPath.join(posterDir(), n);
    if (posterFs.existsSync(p)) return p;
  }
  return null;
};
const posterInfo = () => {
  const p = posterFind();
  if (!p) return { has_poster: false };
  const buf = posterFs.readFileSync(p);
  const mime = /\.png$/i.test(p) ? 'image/png' : 'image/jpeg';
  return {
    has_poster: true,
    file: posterPath.basename(p),
    kb: Math.round(buf.length / 1024),
    preview: buf.length < 600000 ? 'data:' + mime + ';base64,' + buf.toString('base64') : null,
  };
};
router.get('/poster', (req, res) => {
  res.json({ type: 'success', status: true, data: posterInfo(), message: 'Poster' });
});
router.post('/poster', (req, res) => {
  try {
    const m = /^data:image\/(jpeg|png);base64,([A-Za-z0-9+/=]+)$/.exec(String((req.body || {}).image || ''));
    if (!m) return res.status(400).json({ type: 'error', status: false, message: 'Choose a JPG or PNG image.' });
    const buf = Buffer.from(m[2], 'base64');
    const okJpg = buf.length > 4 && buf[0] === 0xff && buf[1] === 0xd8;
    const okPng = buf.length > 4 && buf[0] === 0x89 && buf[1] === 0x50;
    if (!okJpg && !okPng) return res.status(400).json({ type: 'error', status: false, message: 'That file is not a valid image.' });
    if (buf.length > 2 * 1024 * 1024) return res.status(400).json({ type: 'error', status: false, message: 'Image is too large. Use one under 2 MB.' });
    posterFs.mkdirSync(posterDir(), { recursive: true });
    for (const n of posterNames) { try { posterFs.unlinkSync(posterPath.join(posterDir(), n)); } catch (e) {} }
    posterFs.writeFileSync(posterPath.join(posterDir(), okPng ? 'campaign-poster.png' : 'campaign-poster.jpg'), buf);
    res.json({ type: 'success', status: true, data: posterInfo(), message: 'Poster saved' });
  } catch (e) {
    res.status(500).json({ type: 'error', status: false, message: 'Could not save the poster.' });
  }
});
router.post('/poster/remove', (req, res) => {
  for (const n of posterNames) { try { posterFs.unlinkSync(posterPath.join(posterDir(), n)); } catch (e) {} }
  res.json({ type: 'success', status: true, data: { has_poster: false }, message: 'Poster removed' });
});
// ---- end campaign poster routes ----

// Audience reach for a segment, and the scheduled-run tick. Before /:id routes.
router.post('/preview', bindController(campaignController.preview));
router.get('/audience-options', bindController(campaignController.audienceOptions));
router.post('/run-due', bindController(campaignController.runDue));

// CRUD.
router.get('/', bindController(campaignController.list));
router.post('/', bindController(campaignController.create));
router.get('/:id', bindController(campaignController.get));
router.put('/:id', bindController(campaignController.update));
router.delete('/:id', bindController(campaignController.remove));

// Actions on a campaign.
router.post('/:id/send', bindController(campaignController.send));
router.post('/:id/schedule', bindController(campaignController.schedule));

module.exports = router;
