import express from 'express';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { existsSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { unwrap, wrap, newRecoveryKey } from './crypto.mjs';
import { Vault, backupLimit, restoreBackup, maxOriginal, maxTitle, validId } from './vault.mjs';
import { defaultModel, maxAiCharacters, modelPattern, reviewThought } from './gemini.mjs';
import { vaultIdentity } from './launcher.mjs';

const token = () => randomBytes(32).toString('hex');
const validPassword = value => typeof value === 'string' && value.length <= 256 && [...value].length >= 12;
const within = (value, limit) => typeof value === 'string' && value.length <= limit;
const safeEqual = (left, right) => typeof left === 'string' && typeof right === 'string' &&
  /^[a-f0-9]{64}$/.test(left) && timingSafeEqual(Buffer.from(left), Buffer.from(right));
const idleDefault = 15 * 60 * 1000;
const csp = "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'";

export function createApp({
  root, directory = root, label = 'Main vault', port = 3000, idleMs = idleDefault,
  staticDir = resolve('dist'), devMiddleware, fetchImpl,
}) {
  const app = express();
  const host = '127.0.0.1:' + port;
  const origin = 'http://' + host;
  const cookieName = 'unfiltered_session_' + port;
  const vault = new Vault(directory);
  const csrf = token();
  const instanceIdentity = vaultIdentity(directory);
  const pendingReviews = new Set();
  let session;
  let failures = 0;
  let blockedUntil = 0;

  function lock() {
    if (!session) return;
    session.key.fill(0);
    session.controller.abort();
    session = undefined;
  }

  function expire() {
    if (session && Date.now() >= session.expiration) lock();
  }

  function begin(res, key) {
    lock();
    session = { key, id: token(), expiration: Date.now() + idleMs, controller: new AbortController() };
    res.cookie(cookieName, session.id, { httpOnly: true, sameSite: 'strict', path: '/api' });
  }

  function current(req) {
    expire();
    const value = req.headers.cookie?.split(';').map(item => item.trim())
      .find(item => item.startsWith(cookieName + '='))?.slice(cookieName.length + 1);
    return safeEqual(value, session?.id) ? session : undefined;
  }

  function guardFailures(res) {
    const seconds = Math.ceil((blockedUntil - Date.now()) / 1000);
    if (seconds <= 0) return true;
    res.set('Retry-After', String(seconds));
    res.status(429).json({ error: 'Too many attempts. Try again in ' + seconds + ' seconds.' });
    return false;
  }

  function failed(res, message) {
    failures += 1;
    if (failures >= 5) blockedUntil = Date.now() + Math.min(300, 30 * 2 ** Math.min(failures - 5, 4)) * 1000;
    return res.status(401).json({ error: message, invalidCredential: true });
  }

  function succeeded() {
    failures = 0;
    blockedUntil = 0;
  }

  const expirationTimer = setInterval(expire, Math.min(1000, idleMs)).unref();
  const error = (res, status, message) => res.status(status).json({ error: message });
  function passwordInput(body, res) {
    if (!validPassword(body?.password)) {
      error(res, 400, 'Use a master password between 12 and 256 characters.');
      return false;
    }
    if (body.password !== body.confirm) {
      error(res, 400, 'The passwords do not match.');
      return false;
    }
    return true;
  }

  app.disable('x-powered-by');
  app.use((req, res, next) => {
    res.set({
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'X-Frame-Options': 'DENY',
      'Cross-Origin-Resource-Policy': 'same-origin',
    });
    if (!devMiddleware) res.set('Content-Security-Policy', csp);
    if (req.headers.host !== host) return error(res, 403, 'Use ' + origin + ' to open Unfiltered.');
    if (req.headers.origin && req.headers.origin !== origin) return error(res, 403, 'Invalid origin.');
    next();
  });

  app.get('/api/status', (req, res) => {
    if (req.get('Sec-Fetch-Site') && !['same-origin', 'none'].includes(req.get('Sec-Fetch-Site'))) {
      return error(res, 403, 'Invalid request.');
    }
    const expectedInstance = req.get('X-Unfiltered-Instance');
    if (expectedInstance !== undefined) {
      if (!safeEqual(expectedInstance, instanceIdentity)) return error(res, 409, 'Another vault is using this port.');
      return res.set('X-Unfiltered-Running', '1').status(204).end();
    }
    res.json({ initialized: vault.initialized, unlocked: !!current(req), csrf, idleMs, label });
  });

  app.use('/api', (req, res, next) => {
    if ((!['GET', 'HEAD'].includes(req.method) && req.headers.origin !== origin) ||
        !safeEqual(req.get('X-Unfiltered-CSRF'), csrf)) return error(res, 403, 'Invalid request. Reload Unfiltered.');
    next();
  });
  app.use('/api', express.json({ limit: '768kb' }));

  app.post('/api/setup', (req, res) => {
    if (vault.initialized) return error(res, 409, 'The vault already exists.');
    if (!passwordInput(req.body, res)) return;
    const { key, recovery } = vault.initialize(req.body.password);
    begin(res, key);
    res.json({ recovery, ...vault.automaticBackup(key) });
  });

  app.post('/api/login', (req, res) => {
    if (!vault.initialized) return error(res, 409, 'Create your vault first.');
    if (!guardFailures(res)) return;
    let key;
    try {
      key = unwrap(vault.getWrapper('password'), req.body?.password, 'password');
    } catch {
      return failed(res, 'Incorrect master password.');
    }
    succeeded();
    begin(res, key);
    res.json({});
  });

  app.post('/api/recover', (req, res) => {
    if (!vault.initialized) return error(res, 409, 'Create your vault first.');
    if (!guardFailures(res) || !passwordInput(req.body, res)) return;
    let key;
    try {
      key = unwrap(vault.getWrapper('recovery'), req.body.recovery, 'recovery');
    } catch {
      return failed(res, 'Incorrect recovery key.');
    }
    try {
      vault.setWrapper('password', wrap(key, req.body.password, 'password'));
    } catch (exception) {
      key.fill(0);
      throw exception;
    }
    succeeded();
    begin(res, key);
    res.json(vault.automaticBackup(key));
  });

  app.use('/api', (req, res, next) => {
    res.locals.session = current(req);
    if (!res.locals.session) return error(res, 401, 'Your vault is locked.');
    next();
  });

  app.post('/api/activity', (_req, res) => {
    session.expiration = Date.now() + idleMs;
    res.json({});
  });

  app.post('/api/lock', (_req, res) => {
    lock();
    res.clearCookie(cookieName, { httpOnly: true, sameSite: 'strict', path: '/api' });
    res.json({});
  });

  app.get('/api/draft', (_req, res) => res.json(vault.draft(session.key)));
  app.put('/api/draft', (req, res) => {
    const { title, original, revision } = req.body ?? {};
    if (!within(title, maxTitle) || !within(original, maxOriginal) ||
        !(revision === null || validId(revision))) return error(res, 400, 'Invalid draft.');
    const next = vault.writeDraft(session.key, revision, { title, original });
    if (!next) return error(res, 409, 'The draft changed in another tab. Copy any unsaved text, then reload this page.');
    res.json({ revision: next });
  });

  app.post('/api/entries', (req, res) => {
    const revision = req.body?.revision;
    if (!validId(revision)) return error(res, 400, 'Save a draft before committing.');
    const id = vault.commit(session.key, revision);
    if (!id) return error(res, 409, 'The draft is empty or has changed. Reload before committing.');
    res.status(201).json({ id, ...vault.automaticBackup(session.key) });
  });

  app.get('/api/entries', (req, res) => {
    if (req.query.q !== undefined && !within(req.query.q, 250)) return error(res, 400, 'Search is too long.');
    let locale = 'en';
    try { locale = Intl.getCanonicalLocales(req.query.locale ?? 'en')[0] || locale; } catch { /* Use English. */ }
    let zone = 'UTC';
    if (within(req.query.zone, 80)) {
      try { zone = new Intl.DateTimeFormat(locale, { timeZone: req.query.zone }).resolvedOptions().timeZone; }
      catch { /* Use UTC. */ }
    }
    res.json(vault.archive(session.key, req.query.q?.trim() ?? '', locale, zone));
  });

  app.get('/api/entries/:id', (req, res) => {
    const data = vault.entry(session.key, req.params.id);
    if (!data) return error(res, 404, 'Thought not found.');
    res.json(data);
  });

  app.post('/api/entries/:id/reflections', (req, res) => {
    const { id, text } = req.body ?? {};
    if (!validId(id) || !within(text, maxOriginal) || !text.trim()) return error(res, 400, 'Write a reflection first.');
    if (!vault.addReflection(session.key, req.params.id, id, text)) return error(res, 409, 'Could not append this reflection.');
    res.status(201).json(vault.automaticBackup(session.key));
  });

  app.post('/api/entries/:id/review', async (req, res) => {
    if (req.body?.consent !== true) return error(res, 400, 'Confirm that you want to send this thought to Gemini.');
    const { id } = req.params;
    const originalSession = res.locals.session;
    const entry = vault.entry(originalSession.key, id);
    if (!entry) return error(res, 404, 'Thought not found.');
    if (entry.review) return res.json({ review: entry.review });
    if (pendingReviews.has(id)) return error(res, 409, 'Gemini is already reviewing this thought.');
    if (entry.original.length > maxAiCharacters) return error(res, 400, 'This thought exceeds the 18,000-character Gemini limit.');
    const { apiKey, model = defaultModel } = vault.settings(originalSession.key);
    if (!apiKey) return error(res, 400, 'Add a Gemini API key in Settings first.');
    pendingReviews.add(id);
    try {
      let review;
      try {
        review = await reviewThought({
          apiKey, model, original: entry.original, generateTitle: !entry.title,
          fetchImpl, signal: originalSession.controller.signal,
        });
      } catch (exception) {
        return error(res, 502, exception.message);
      }
      expire();
      if (session !== originalSession) return error(res, 401, 'Your vault is locked.');
      vault.addReview(session.key, id, review);
      res.json({ review, ...vault.automaticBackup(session.key) });
    } finally {
      pendingReviews.delete(id);
    }
  });

  app.get('/api/settings', (_req, res) => {
    const { apiKey, model = defaultModel } = vault.settings(session.key);
    res.json({ configured: !!apiKey, model, directory: vault.directory, backupDirectory: vault.backupDirectory });
  });

  app.put('/api/settings', (req, res) => {
    const { apiKey, model, removeKey } = req.body ?? {};
    if (!within(model, 87) || !modelPattern.test(model)) return error(res, 400, 'Enter a valid Gemini model identifier.');
    // AI Studio authentication keys use an AQ. prefix. Keep the credential opaque.
    if (apiKey !== undefined && (!within(apiKey, 1024) || apiKey.length < 10 || /[^A-Za-z0-9._~+/=-]/.test(apiKey))) {
      return error(res, 400, 'Use the copy icon in Google AI Studio to paste the full Gemini API key.');
    }
    const previous = vault.settings(session.key);
    vault.saveSettings(session.key, { model, apiKey: removeKey ? '' : apiKey ?? previous.apiKey ?? '' });
    res.json(vault.automaticBackup(session.key));
  });

  function verifyCurrent(req, res) {
    if (!guardFailures(res)) return false;
    let key;
    try {
      key = unwrap(vault.getWrapper('password'), req.body?.current, 'password');
    } catch {
      failed(res, 'Incorrect current master password.');
      return false;
    }
    key.fill(0);
    succeeded();
    return true;
  }

  app.post('/api/password', (req, res) => {
    if (!passwordInput(req.body, res) || !verifyCurrent(req, res)) return;
    vault.setWrapper('password', wrap(session.key, req.body.password, 'password'));
    res.json(vault.automaticBackup(session.key));
  });

  app.post('/api/recovery-key', (req, res) => {
    if (!verifyCurrent(req, res)) return;
    const recovery = newRecoveryKey();
    vault.setWrapper('recovery', wrap(session.key, recovery, 'recovery'));
    res.json({ recovery, ...vault.automaticBackup(session.key) });
  });

  app.get('/api/backup', (_req, res) => {
    const backup = vault.snapshot(session.key);
    res.attachment('Unfiltered-' + new Date().toISOString().slice(0, 10) + '.unfiltered')
      .type('application/octet-stream').send(backup);
  });

  app.post('/api/restore', express.raw({ type: 'application/octet-stream', limit: backupLimit, inflate: false }),
    (req, res) => {
      if (!guardFailures(res)) return;
      const kind = req.get('X-Unfiltered-Backup-Credential');
      const encoded = req.get('X-Unfiltered-Backup-Secret');
      if (!['password', 'recovery'].includes(kind) || !within(encoded, 3100) || !Buffer.isBuffer(req.body)) {
        return error(res, 400, 'Choose a backup file and enter its password or recovery key.');
      }
      let restored;
      try {
        restored = restoreBackup(root, req.body, decodeURIComponent(encoded), kind);
      } catch {
        return failed(res, 'Could not restore the backup. Check the backup credential and file.');
      }
      succeeded();
      res.status(201).json({ restored });
    });

  app.use('/api', (_req, res) => error(res, 404, 'This action is unavailable.'));
  if (devMiddleware) app.use(devMiddleware);
  else if (existsSync(join(staticDir, 'index.html'))) {
    app.use(express.static(staticDir, { cacheControl: false, dotfiles: 'deny' }));
  }
  app.use((_req, res) => error(res, 404, 'Page not found.'));
  app.use((exception, _req, res, next) => {
    if (res.headersSent) return next(exception);
    if (exception.status === 413) return error(res, 413, 'The request is too large.');
    if (exception.status === 400) return error(res, 400, 'The request could not be read.');
    if (exception.status === 415) return error(res, 415, 'The file format is unsupported.');
    return error(res, 500, 'Unfiltered could not complete this action. Check available disk space and try again.');
  });
  return { app, close: () => { clearInterval(expirationTimer); lock(); vault.close(); } };
}
