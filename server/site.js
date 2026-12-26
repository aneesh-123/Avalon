// Public-site routes: visit beacons, feedback, the owner's /admin page, the
// per-game landing pages search engines index, robots.txt and sitemap.xml.

const path    = require('path');
const crypto  = require('crypto');
const express = require('express');
const metrics = require('./metrics');
const factory = require('./factory');

const PUBLIC = path.join(__dirname, '..', 'public');
const GAME_PAGES = { '/avalon': 'avalon.html', '/imposter': 'imposter.html', '/trivia': 'trivia.html' };

// A small fixed-window limiter per IP, so nobody can flood the tables.
function rateLimit(max, windowMs) {
  const hits = new Map();
  setInterval(() => hits.clear(), windowMs).unref();
  return (req, res, next) => {
    const n = (hits.get(req.ip) || 0) + 1;
    hits.set(req.ip, n);
    if (n > max) return res.status(429).json({ ok: false, error: 'Too many requests. Try again in a minute.' });
    next();
  };
}

function sameSecret(given, expected) {
  const a = Buffer.from(String(given)), b = Buffer.from(String(expected));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// Browser password prompt (HTTP Basic auth). Any username; the password is
// ADMIN_PASSWORD. With no password set, the admin page stays switched off.
function adminOnly(req, res, next) {
  const pw = process.env.ADMIN_PASSWORD;
  if (!pw) return res.status(503).type('text').send('Admin page is off. Set ADMIN_PASSWORD to turn it on.');
  const [scheme, encoded] = (req.headers.authorization || '').split(' ');
  if (scheme === 'Basic' && encoded) {
    const given = Buffer.from(encoded, 'base64').toString().split(':').slice(1).join(':');
    if (sameSecret(given, pw)) return next();
  }
  res.set('WWW-Authenticate', 'Basic realm="Game Night admin"').status(401).send('Password required.');
}

// The public address, for the sitemap. SITE_URL wins; otherwise the host the
// request came in on.
function siteUrl(req) {
  return (process.env.SITE_URL || `${req.protocol}://${req.get('host')}`).replace(/\/+$/, '');
}

function registerSiteRoutes(app) {
  // Render and most hosts sit behind one proxy; this makes req.ip the player's.
  app.set('trust proxy', 1);

  // sendBeacon posts as text/plain, so accept both.
  const json = express.json({ limit: '8kb', type: ['application/json', 'text/plain'] });

  app.post('/api/visit', rateLimit(30, 60_000), json, (req, res) => {
    const b = req.body || {};
    metrics.recordVisit({ visitor: b.visitor, page: b.page, ref: b.ref, ua: req.get('user-agent'), host: req.get('host') });
    res.status(204).end();
  });

  app.post('/api/feedback', rateLimit(5, 60_000), json, (req, res) => {
    const b = req.body || {};
    const result = metrics.recordFeedback({
      message: b.message, rating: b.rating, game: b.game, contact: b.contact,
      visitor: b.visitor, ua: req.get('user-agent'),
    });
    res.status(result.ok ? 200 : 400).json(result);
    // Raw words on to the ingester (server/factory.js). Never blocks or fails
    // the player's send.
    if (result.ok) {
      factory.forwardFeedback({ message: b.message, rating: b.rating, game: b.game, device: result.device })
        .catch(err => console.warn('[factory] feedback not forwarded:', err.message));
    }
  });

  // admin.html lives outside public/ so it is only ever served behind the password.
  app.get('/admin', adminOnly, (req, res) => res.sendFile(path.join(__dirname, 'admin.html')));
  app.get('/api/admin/stats', adminOnly, async (req, res) => {
    const days = Math.min(Math.max(parseInt(req.query.days, 10) || 30, 1), 365);
    res.set('Cache-Control', 'no-store').json(await metrics.getStats(days));
  });

  // The idea factory (see server/factory.js). Every route is behind the
  // admin password; players never see any of it.
  const ideaError = res => err => res.status(502).json({ ok: false, error: `GitHub: ${err.message}` });
  app.get('/api/admin/ideas', adminOnly, (req, res) => {
    res.set('Cache-Control', 'no-store');
    factory.listIdeas().then(r => res.json(r), ideaError(res));
  });
  app.get('/api/admin/ingester', adminOnly, (req, res) => {
    res.set('Cache-Control', 'no-store');
    factory.ingesterLog().then(r => res.json(r), ideaError(res));
  });
  app.post('/api/admin/ideas', adminOnly, rateLimit(10, 60_000), json, (req, res) => {
    const b = req.body || {};
    factory.createIdea({ text: b.text, game: b.game })
      .then(r => res.status(r.ok ? 200 : 400).json(r), ideaError(res));
  });
  app.post('/api/admin/ideas/:n/:kind(ship|change|discard|build)', adminOnly, rateLimit(20, 60_000), json, (req, res) => {
    factory.answer(req.params.n, req.params.kind, (req.body || {}).text)
      .then(r => res.status(r.ok ? 200 : 400).json(r), ideaError(res));
  });

  // The factory floor: a live view of what the software factory is doing.
  // Admin-only unless FACTORY_PAGE_PUBLIC=1. Never shows players' raw words.
  const floorGate = (req, res, next) => (process.env.FACTORY_PAGE_PUBLIC === '1' ? next() : adminOnly(req, res, next));
  // The Analyst's numbers (analyst.yml). Counts only, never feedback words.
  // The workflow proves it holds FACTORY_FEEDBACK_KEY without sending it.
  app.get('/api/factory/digest', rateLimit(10, 60_000), (req, res) => {
    if (!factory.analystKeyOk(req.get('x-factory-key'))) return res.status(401).json({ ok: false });
    metrics.getStats(28).then(s => res.json({ ok: true, ...metrics.digest(s, 28) }),
      e => res.status(500).json({ ok: false, error: e.message }));
  });
  app.post('/api/admin/analyst', adminOnly, rateLimit(4, 60_000), (req, res) => {
    factory.askAnalyst().then(r => res.json(r), ideaError(res));
  });

  app.get('/factory', floorGate, (req, res) => res.sendFile(path.join(__dirname, 'factory.html')));
  app.get('/api/factory/floor', floorGate, (req, res) => {
    res.set('Cache-Control', 'no-store');
    factory.floor().then(r => res.status(r.ok ? 200 : 503).json(r), ideaError(res));
  });

  for (const [route, file] of Object.entries(GAME_PAGES)) {
    app.get(route, (req, res) => res.sendFile(path.join(PUBLIC, 'pages', file)));
  }

  app.get('/robots.txt', (req, res) => {
    res.type('text').send(`User-agent: *\nAllow: /\nDisallow: /admin\nDisallow: /factory\nDisallow: /api/\n\nSitemap: ${siteUrl(req)}/sitemap.xml\n`);
  });

  app.get('/sitemap.xml', (req, res) => {
    const base = siteUrl(req);
    const urls = ['/', ...Object.keys(GAME_PAGES)]
      .map(p => `  <url><loc>${base}${p === '/' ? '/' : p}</loc></url>`).join('\n');
    res.type('application/xml').send(
      `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`);
  });
}

module.exports = { registerSiteRoutes };
