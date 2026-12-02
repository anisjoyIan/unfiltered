import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { spawnSync } from 'node:child_process';
import { cp, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:net';
import { DatabaseSync } from 'node:sqlite';
import { createApp } from '../server/app.mjs';
import { defaultModel, validatedResult } from '../server/gemini.mjs';
import { Vault, createPersonalVault, personalVaultPath } from '../server/vault.mjs';
import { unwrap } from '../server/crypto.mjs';
import { isRunningVault } from '../server/launcher.mjs';

const initialPassword = 'synthetic-test-password';
const nextPassword = 'another-synthetic-password';
const recoveredPassword = 'recovered-synthetic-password';
const note = 'Synthetic lighthouse note: The lanterns was bright. <img src=x onerror=alert(1)>';
const reflection = 'Synthetic reflection: it was a quiet night.';
const mockKey = 'AQ.synthetic_auth-key.1234567890+/=';
const output = {
  title: 'Quiet Lanterns',
  refinedText: '<script>Never execute this literal text.</script> The lanterns were bright.',
  grammarFeedback: [{ original: 'lanterns was', corrected: 'lanterns were', explanation: 'Match the verb to the plural subject.' }],
};

async function freePort() {
  const socket = createServer().listen(0, '127.0.0.1');
  await once(socket, 'listening');
  const { port } = socket.address();
  await new Promise(resolve => socket.close(resolve));
  return port;
}

async function fixture(t, options = {}) {
  const root = await mkdtemp(join(tmpdir(), 'unfiltered-test-'));
  const port = await freePort();
  const origin = 'http://127.0.0.1:' + port;
  let cookie = '';
  let csrf = '';
  let server;
  let instance;

  async function start() {
    instance = createApp({ root, port, ...options });
    server = instance.app.listen(port, '127.0.0.1');
    await once(server, 'listening');
    assert.equal(server.address().address, '127.0.0.1');
    const response = await fetch(origin + '/api/status', { headers: { Connection: 'close' } });
    csrf = (await response.json()).csrf;
  }

  async function stop() {
    if (!server) return;
    await new Promise(resolve => server.close(resolve));
    instance.close();
    server = null;
  }

  await start();
  t.after(async () => { await stop(); await rm(root, { recursive: true, force: true }); });
  async function send(path, { method = 'GET', data, headers, body } = {}) {
    const response = await fetch(origin + '/api' + path, {
      method,
      headers: {
        Connection: 'close', Origin: origin, 'X-Unfiltered-CSRF': csrf, ...(cookie ? { Cookie: cookie } : {}),
        ...(data !== undefined ? { 'Content-Type': 'application/json' } : {}), ...headers,
      },
      body: data === undefined ? body : JSON.stringify(data),
    });
    const set = response.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    return response;
  }
  async function call(path, data, expected = 200, method = data === undefined ? 'GET' : 'POST', headers) {
    const response = await send(path, { method, data, headers });
    const result = await response.json();
    assert.equal(response.status, expected, JSON.stringify(result));
    return result;
  }
  async function setup() {
    return call('/setup', { password: initialPassword, confirm: initialPassword });
  }
  async function commit(original = note, title = '') {
    const draft = await call('/draft', { revision: null, original, title }, 200, 'PUT');
    return call('/entries', { revision: draft.revision }, 201);
  }
  return { root, start, stop, send, call, setup, commit, origin };
}

test('auth setup, request boundaries, password changes and recovery', async t => {
  const f = await fixture(t);
  assert.equal((await f.call('/status')).initialized, false);
  await f.call('/entries', undefined, 401);
  await f.call('/setup', { password: 'short', confirm: 'short' }, 400);
  await f.call('/setup', { password: initialPassword, confirm: nextPassword }, 400);
  assert.equal((await f.send('/setup', { method: 'POST', headers: { Origin: 'https://unrelated.example' } })).status, 403);
  assert.equal((await f.send('/setup', { method: 'POST', headers: { 'X-Unfiltered-CSRF': 'wrong' } })).status, 403);
  const result = await f.send('/setup', { method: 'POST', data: { password: initialPassword, confirm: initialPassword } });
  assert.equal(result.status, 200);
  assert.match(result.headers.get('set-cookie'), /HttpOnly; SameSite=Strict/);
  assert.equal(result.headers.get('cache-control'), 'no-store');
  const { recovery } = await result.json();
  assert.match(recovery, /^[0-9A-F-]{71}$/);
  await f.call('/setup', { password: initialPassword, confirm: initialPassword }, 409);
  await f.call('/password', { current: 'wrong', password: nextPassword, confirm: nextPassword }, 401);
  await f.call('/password', { current: initialPassword, password: nextPassword, confirm: nextPassword });
  await f.call('/lock', {});
  await f.call('/entries', undefined, 401);
  await f.call('/login', { password: initialPassword }, 401);
  await f.call('/login', { password: nextPassword });
  const replacement = await f.call('/recovery-key', { current: nextPassword });
  assert.notEqual(replacement.recovery, recovery);
  await f.call('/lock', {});
  await f.call('/recover', { recovery, password: recoveredPassword, confirm: recoveredPassword }, 401);
  await f.call('/recover', { recovery: replacement.recovery, password: recoveredPassword, confirm: recoveredPassword });
  await f.call('/lock', {});
  await f.call('/login', { password: recoveredPassword });
});

test('server-side inactivity, lock on restart and login throttling', async t => {
  const f = await fixture(t, { idleMs: 850 });
  await f.setup();
  await f.call('/activity', {});
  assert.equal((await f.call('/status')).unlocked, true);
  await new Promise(resolve => setTimeout(resolve, 975));
  await f.call('/entries', undefined, 401);
  await f.call('/login', { password: initialPassword });
  await f.stop();
  await f.start();
  assert.equal((await f.call('/status')).unlocked, false);
  await f.call('/entries', undefined, 401);
  for (let attempt = 0; attempt < 5; ++attempt) await f.call('/login', { password: 'wrong' }, 401);
  const limited = await f.send('/login', { method: 'POST', data: { password: initialPassword } });
  assert.equal(limited.status, 429);
  assert.ok(Number(limited.headers.get('retry-after')) > 0);
});

test('encrypted drafts, immutable commits, reflections, local search and restart', async t => {
  const f = await fixture(t, { fetchImpl: () => assert.fail('Offline flow must never call Gemini') });
  await f.setup();
  const initial = await f.call('/draft');
  assert.equal(initial.revision, null);
  const draft = await f.call('/draft', { original: note, title: 'Lighthouse', revision: null }, 200, 'PUT');
  await f.call('/draft', { original: 'stale overwrite', title: '', revision: null }, 409, 'PUT');
  await f.stop();
  await f.start();
  await f.call('/login', { password: initialPassword });
  assert.equal((await f.call('/draft')).original, note);
  const { id } = await f.call('/entries', { revision: draft.revision }, 201);
  const duplicate = await f.call('/entries', { revision: draft.revision }, 201);
  assert.equal(duplicate.id, id);
  const next = await f.commit('Second synthetic note', 'Second');
  assert.equal((await f.call('/entries'))[0].id, next.id);
  assert.deepEqual((await f.call('/entries?q=LANTERNS')).map(x => x.id), [id]);
  assert.deepEqual((await f.call('/entries?q=lighthouse')).map(x => x.id), [id]);
  const reflectionId = randomUUID();
  for (let attempt = 0; attempt < 2; ++attempt) await f.call('/entries/' + id + '/reflections', { id: reflectionId, text: reflection }, 201);
  let entry = await f.call('/entries/' + id);
  assert.equal(entry.original, note);
  assert.equal(entry.reflections.length, 1);
  assert.equal(entry.reflections[0].text, reflection);
  assert.equal((await f.send('/entries/' + id, { method: 'DELETE' })).status, 404);
  assert.equal((await f.send('/entries/' + id, { method: 'PUT', data: { original: 'changed' } })).status, 404);
  const database = join(f.root, 'journal.sqlite');
  const direct = new DatabaseSync(database);
  try {
    assert.throws(() => direct.prepare('UPDATE entries SET created = 0 WHERE id = ?').run(id), /immutable/);
    assert.throws(() => direct.prepare('DELETE FROM entries WHERE id = ?').run(id), /immutable/);
    assert.throws(() => direct.prepare("INSERT OR REPLACE INTO entries VALUES (?, 0, 'changed')").run(id), /immutable/);
    assert.throws(() => direct.prepare('DELETE FROM reflections WHERE id = ?').run(reflectionId), /immutable/);
  } finally { direct.close(); }
  for (const path of [database, database + '-wal', join(f.root, 'backups', 'latest.unfiltered')]) {
    const bytes = await readFile(path);
    for (const secret of [note, 'Lighthouse', initialPassword, reflection]) assert.ok(!bytes.includes(secret), path);
  }
  const created = entry.created;
  await f.stop();
  await f.start();
  await f.call('/login', { password: initialPassword });
  entry = await f.call('/entries/' + id);
  assert.equal(entry.created, created);
  assert.equal(entry.original, note);
});

test('app validates, isolates and authenticates restores; old credentials follow snapshots', async t => {
  const f = await fixture(t);
  const { recovery } = await f.setup();
  const { id } = await f.commit();
  const exported = await f.send('/backup');
  assert.match(exported.headers.get('content-disposition'), /attachment;.*\.unfiltered/);
  const bytes = Buffer.from(await exported.arrayBuffer());
  assert.ok(!bytes.includes(note));
  await f.commit('A newer thought stays in the main vault');
  await f.call('/password', { current: initialPassword, password: nextPassword, confirm: nextPassword });
  const restore = (secret, body, kind = 'password') => f.send('/restore', {
    method: 'POST', body,
    headers: { 'Content-Type': 'application/octet-stream', 'X-Unfiltered-Backup-Credential': kind,
      'X-Unfiltered-Backup-Secret': encodeURIComponent(secret) },
  });
  assert.equal((await restore(nextPassword, bytes)).status, 401);
  const tampered = JSON.parse(bytes.toString('utf8'));
  tampered.payload = (tampered.payload[0] === 'A' ? 'B' : 'A') + tampered.payload.slice(1);
  assert.equal((await restore(initialPassword, JSON.stringify(tampered))).status, 401);
  const response = await restore(recovery, bytes, 'recovery');
  assert.equal(response.status, 201);
  const { restored } = await response.json();
  assert.match(restored, /^restored-/);
  assert.equal((await f.call('/entries')).length, 2);
  const copy = new Vault(join(f.root, 'restores', restored));
  const key = unwrap(copy.getWrapper('password'), initialPassword, 'password');
  try {
    assert.equal(copy.archive(key, '', 'en', 'UTC').length, 1);
    assert.equal(copy.entry(key, id).original, note);
  } finally { key.fill(0); copy.close(); }
});

test('opt-in Gemini request, mocked failures, validation, concurrency and persistence', async t => {
  let calls = 0;
  let outcome = 'quota';
  let release;
  const manualTitle = 'My own title';
  const { title, ...grammarOnly } = output;
  const f = await fixture(t, { fetchImpl: async (url, options) => {
    ++calls;
    assert.match(url, new RegExp('/' + defaultModel + ':generateContent$'));
    assert.equal(options.headers['x-goog-api-key'], mockKey);
    const request = JSON.parse(options.body);
    assert.deepEqual(request.contents, [{ role: 'user', parts: [{ text: note }] }]);
    assert.equal(request.generationConfig.thinkingConfig.thinkingLevel, 'MINIMAL');
    assert.equal(request.tools, undefined);
    const schema = request.generationConfig.responseJsonSchema;
    assert.equal('expressionFeedback' in schema.properties, false);
    assert.equal(schema.required.includes('title'), outcome !== 'manual');
    assert.equal('title' in schema.properties, outcome !== 'manual');
    assert.equal(request.systemInstruction.parts[0].text.includes('Generate a title'), outcome !== 'manual');
    assert.ok(!options.body.includes(manualTitle));
    assert.ok(!options.body.includes(initialPassword));
    assert.ok(!options.body.includes('Unrelated entry'));
    if (outcome === 'quota') return new Response(null, { status: 429 });
    if (outcome === 'unavailable') return new Response(null, { status: 404 });
    if (outcome === 'provider-delay') return new Response(null, { status: 503, headers: { 'Retry-After': '30' } });
    if (outcome === 'server-error') return new Response('Private upstream details', { status: 500 });
    if (outcome === 'overloaded') return new Response(null, { status: 503 });
    if (outcome === 'retry') {
      outcome = 'success';
      return new Response(null, { status: 503 });
    }
    if (outcome === 'network') throw new TypeError('Failed to fetch');
    if (outcome === 'safety') return Response.json({ promptFeedback: { blockReason: 'SAFETY' } });
    if (outcome === 'manual') return Response.json({ candidates: [{
      finishReason: 'STOP', content: { parts: [{ text: JSON.stringify(grammarOnly) }] },
    }] });
    if (outcome === 'hold') await new Promise(resolve => { release = resolve; });
    return Response.json({ candidates: [{
      finishReason: 'STOP', content: { parts: [{ text: JSON.stringify(outcome === 'invalid' ? {} : output) }] },
    }] });
  } });
  await f.setup();
  const { id } = await f.commit();
  await f.commit('Unrelated entry');
  const path = '/entries/' + id + '/review';
  await f.call(path, {}, 400);
  await f.call(path, { consent: true }, 400);
  const legacyKey = 'AIzaSynthetic_example-11111111111111';
  await f.call('/settings', { model: defaultModel, apiKey: legacyKey }, 200, 'PUT');
  for (const malformed of ['...IMUA', mockKey + '\r\n', mockKey + ' extra', '"' + mockKey + '"']) {
    await f.call('/settings', { model: defaultModel, apiKey: malformed }, 400, 'PUT');
  }
  await f.call('/settings', { model: defaultModel, apiKey: mockKey }, 200, 'PUT');
  const settings = await f.call('/settings');
  assert.equal(settings.configured, true);
  assert.ok(!JSON.stringify(settings).includes(mockKey));
  assert.equal(calls, 0);
  for (const [mode, message, attempts = 1] of [['quota', /quota/], ['unavailable', /unavailable/], ['network', /reached/],
    ['safety', /declined/], ['invalid', /invalid/], ['server-error', /HTTP 500/],
    ['provider-delay', /HTTP 503/], ['overloaded', /HTTP 503/, 2]]) {
    outcome = mode;
    const previousCalls = calls;
    const failure = await f.call(path, { consent: true }, 502);
    assert.match(failure.error, message);
    assert.doesNotMatch(failure.error, /Private upstream details/);
    assert.equal(calls - previousCalls, attempts);
    assert.equal((await f.call('/entries/' + id)).original, note);
  }
  outcome = 'hold';
  const beforeProcessing = calls;
  const processing = f.call(path, { consent: true });
  while (!release) await new Promise(resolve => setTimeout(resolve, 5));
  await f.call(path, { consent: true }, 409);
  release();
  assert.deepEqual((await processing).review, output);
  assert.deepEqual((await f.call(path, { consent: true })).review, output);
  assert.equal(calls, beforeProcessing + 1);
  assert.equal((await f.call('/entries?q=quiet%20lanterns'))[0].id, id);
  const retry = await f.commit();
  outcome = 'retry';
  const beforeRetry = calls;
  assert.deepEqual((await f.call('/entries/' + retry.id + '/review', { consent: true })).review, output);
  assert.equal(calls, beforeRetry + 2);
  const manual = await f.commit(note, manualTitle);
  outcome = 'manual';
  assert.deepEqual((await f.call('/entries/' + manual.id + '/review', { consent: true })).review, grammarOnly);
  assert.equal((await f.call('/entries/' + manual.id)).title, manualTitle);
  assert.equal((await f.call('/entries?q=my%20own%20title'))[0].id, manual.id);
  assert.throws(() => validatedResult({ ...output, title: 'Three Word Title' }));
  assert.throws(() => validatedResult({ ...output, grammarFeedback: [null] }));
  await f.stop();
  await f.start();
  await f.call('/login', { password: initialPassword });
  assert.deepEqual((await f.call('/entries/' + id)).review, output);
  const disk = await readFile(join(f.root, 'backups', 'latest.unfiltered'));
  assert.ok(!disk.includes(mockKey) && !disk.includes(output.refinedText));
});

test('one-time personal vault preserves credentials, settings and the trial vault', async t => {
  const f = await fixture(t);
  const { recovery } = await f.setup();
  await f.call('/settings', { model: defaultModel, apiKey: mockKey }, 200, 'PUT');
  const { id } = await f.commit(note, 'Sample title');
  await f.call('/draft', { revision: null, original: 'Sample draft', title: '' }, 200, 'PUT');
  assert.equal(await isRunningVault(f.origin, f.root), true);
  assert.equal(await isRunningVault(f.origin, personalVaultPath(f.root)), false);
  await f.stop();

  const sampleFiles = [join(f.root, 'journal.sqlite'), join(f.root, 'backups', 'latest.unfiltered')];
  const before = await Promise.all(sampleFiles.map(file => readFile(file)));
  const standalone = join(f.root, 'startup-files');
  await cp(new URL('../server/', import.meta.url), standalone, { recursive: true });
  const result = spawnSync(process.execPath, [join(standalone, 'fresh-start.mjs')], {
    cwd: standalone,
    env: { ...process.env, UNFILTERED_DATA_DIR: f.root, UNFILTERED_PORT: String(await freePort()) },
    encoding: 'utf8',
  });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Your empty personal vault is ready/);

  const personal = new Vault(personalVaultPath(f.root));
  const key = unwrap(personal.getWrapper('password'), initialPassword, 'password');
  const recovered = unwrap(personal.getWrapper('recovery'), recovery, 'recovery');
  try {
    assert.deepEqual(recovered, key);
    assert.deepEqual(personal.settings(key), { model: defaultModel, apiKey: mockKey });
    assert.deepEqual(personal.archive(key, '', 'en', 'UTC'), []);
    assert.equal(personal.draft(key).revision, null);
    const own = personal.writeDraft(key, null, { original: 'First real synthetic entry', title: '' });
    assert.equal(personal.commit(key, own), own);
    assert.equal(createPersonalVault(f.root), false);
    assert.equal(personal.entry(key, own).original, 'First real synthetic entry');
  } finally {
    key.fill(0);
    recovered.fill(0);
    personal.close();
  }
  assert.deepEqual(await Promise.all(sampleFiles.map(file => readFile(file))), before);
  await f.start();
  await f.call('/login', { password: initialPassword });
  assert.equal((await f.call('/entries/' + id)).original, note);
});
