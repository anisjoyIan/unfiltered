import { DatabaseSync } from 'node:sqlite';
import { randomBytes, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, writeFileSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { seal, open, wrap, unwrap, validWrapper, newRecoveryKey } from './crypto.mjs';

export const maxOriginal = 100000;
export const maxTitle = 120;
export const backupLimit = 128 * 1024 * 1024;
const databaseName = 'journal.sqlite';
const backupFormat = 'Unfiltered backup v1';
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const validId = value => typeof value === 'string' && uuidPattern.test(value);
const validDate = value => Number.isSafeInteger(value) && value > 0 && value <= 8640000000000000;
const version = 1;
const immutableTables = ['entries', 'reflections', 'reviews'];
const tables = ['draft', 'entries', 'reflections', 'reviews', 'settings'];
const fields = {
  draft: 'id, revision, payload',
  entries: 'id, created, payload',
  reflections: 'id, entry, created, payload',
  reviews: 'entry, payload',
  settings: 'id, payload',
};

const schema = `
  CREATE TABLE credentials (
    kind TEXT PRIMARY KEY CHECK(kind IN ('password', 'recovery')), wrapper TEXT NOT NULL
  ) STRICT;
  CREATE TABLE draft (
    id INTEGER PRIMARY KEY CHECK(id = 1), revision TEXT NOT NULL, payload TEXT NOT NULL
  ) STRICT;
  CREATE TABLE entries (
    id TEXT PRIMARY KEY, created INTEGER NOT NULL, payload TEXT NOT NULL
  ) STRICT;
  CREATE INDEX entries_created ON entries(created DESC, id DESC);
  CREATE TABLE reflections (
    id TEXT PRIMARY KEY, entry TEXT NOT NULL REFERENCES entries(id), created INTEGER NOT NULL, payload TEXT NOT NULL
  ) STRICT;
  CREATE INDEX reflections_entry ON reflections(entry, created, id);
  CREATE TABLE reviews (
    entry TEXT PRIMARY KEY REFERENCES entries(id), payload TEXT NOT NULL
  ) STRICT;
  CREATE TABLE settings (
    id INTEGER PRIMARY KEY CHECK(id = 1), payload TEXT NOT NULL
  ) STRICT;
  ${immutableTables.map(table => ['UPDATE', 'DELETE'].map(action => `
    CREATE TRIGGER ${table}_prevent_${action.toLowerCase()} BEFORE ${action} ON ${table}
    BEGIN SELECT RAISE(ABORT, 'Committed content is immutable'); END;
  `).join('')).join('')}
  ${immutableTables.map(table => {
    const field = table === 'reviews' ? 'entry' : 'id';
    return `
      CREATE TRIGGER ${table}_prevent_replace BEFORE INSERT ON ${table}
      WHEN EXISTS (SELECT 1 FROM ${table} WHERE ${field} = NEW.${field})
      BEGIN SELECT RAISE(ABORT, 'Committed content is immutable'); END;
    `;
  }).join('')}
  PRAGMA user_version = ${version};
`;

function transaction(db, work, mode = '') {
  db.exec('BEGIN ' + mode);
  try {
    const result = work();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

function rowContext(table, row) {
  switch (table) {
    case 'entries': return 'original:' + row.id + ':' + row.created;
    case 'draft': return 'draft:' + row.revision;
    case 'reflections': return 'reflection:' + row.entry + ':' + row.id + ':' + row.created;
    case 'reviews': return 'review:' + row.entry;
    case 'settings': return 'settings';
    default: throw new Error('Invalid table');
  }
}

function encryptRow(key, table, row, value) {
  return { ...row, payload: seal(key, value, rowContext(table, row)) };
}

function decryptRow(key, table, row) {
  return open(key, row.payload, rowContext(table, row));
}

function insertRow(db, table, row, replace = false) {
  const columns = fields[table].split(', ');
  const values = columns.map(column => row[column]);
  const verb = replace ? 'INSERT OR REPLACE' : 'INSERT';
  db.prepare(`${verb} INTO ${table} (${fields[table]}) VALUES (${columns.map(() => '?').join(', ')})`)
    .run(...values);
}

function backupContext(wrappers) {
  return [backupFormat, wrappers.password.salt, wrappers.password.ciphertext,
    wrappers.recovery.salt, wrappers.recovery.ciphertext].join(':');
}

function validateRow(key, table, row) {
  if (!row || typeof row !== 'object') throw new Error('Invalid backup row');
  if ((table === 'entries' || table === 'reflections') && (!validId(row.id) || !validDate(row.created))) {
    throw new Error('Invalid journal metadata');
  }
  if ((table === 'reflections' || table === 'reviews') && !validId(row.entry)) {
    throw new Error('Invalid related entry');
  }
  if ((table === 'draft' || table === 'settings') && row.id !== 1) throw new Error('Invalid singleton');
  if (table === 'draft' && !validId(row.revision)) throw new Error('Invalid draft revision');
  const data = decryptRow(key, table, row);
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Invalid journal content');
}

export class Vault {
  constructor(directory) {
    this.directory = directory;
    this.backupDirectory = join(directory, 'backups');
    mkdirSync(this.backupDirectory, { recursive: true, mode: 0o700 });
    this.db = new DatabaseSync(join(directory, databaseName), { timeout: 3000, allowExtension: false });
    try {
      this.db.exec('PRAGMA trusted_schema = OFF; PRAGMA foreign_keys = ON; PRAGMA recursive_triggers = ON;');
      this.db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA secure_delete = ON;');
      transaction(this.db, () => {
        const { user_version: current } = this.db.prepare('PRAGMA user_version').get();
        if (current === 0) this.db.exec(schema);
        else if (current !== version) throw new Error('Vault version is incompatible');
      }, 'IMMEDIATE');
    } catch (error) {
      this.db.close();
      throw error;
    }
  }

  get initialized() {
    return !!this.db.prepare("SELECT 1 FROM credentials WHERE kind = 'password'").get();
  }

  getWrapper(kind) {
    return JSON.parse(this.db.prepare('SELECT wrapper FROM credentials WHERE kind = ?').get(kind)?.wrapper ?? 'null');
  }

  setWrapper(kind, wrapper) {
    this.db.prepare('INSERT OR REPLACE INTO credentials VALUES (?, ?)').run(kind, JSON.stringify(wrapper));
  }

  initialize(password) {
    const key = randomBytes(32);
    const recovery = newRecoveryKey();
    try {
      transaction(this.db, () => {
        if (this.initialized) throw new Error('Vault already exists');
        this.setWrapper('password', wrap(key, password, 'password'));
        this.setWrapper('recovery', wrap(key, recovery, 'recovery'));
      }, 'IMMEDIATE');
      return { key, recovery };
    } catch (error) {
      key.fill(0);
      throw error;
    }
  }

  draft(key) {
    const row = this.db.prepare('SELECT * FROM draft WHERE id = 1').get();
    return row ? { ...decryptRow(key, 'draft', row), revision: row.revision } :
      { title: '', original: '', revision: null };
  }

  writeDraft(key, expected, content) {
    return transaction(this.db, () => {
      const current = this.db.prepare('SELECT revision FROM draft WHERE id = 1').get()?.revision ?? null;
      if (current !== expected) return null;
      const revision = randomUUID();
      insertRow(this.db, 'draft', encryptRow(key, 'draft', { id: 1, revision }, content), true);
      return revision;
    }, 'IMMEDIATE');
  }

  commit(key, expected) {
    return transaction(this.db, () => {
      const existing = this.db.prepare('SELECT 1 FROM entries WHERE id = ?').get(expected);
      if (existing) return expected;
      const draft = this.draft(key);
      if (draft.revision !== expected || !draft.original.trim()) return null;
      const { title, original } = draft;
      const row = { id: expected, created: Date.now() };
      insertRow(this.db, 'entries', encryptRow(key, 'entries', row, { title: title.trim(), original }));
      this.db.exec('DELETE FROM draft WHERE id = 1');
      return row.id;
    }, 'IMMEDIATE');
  }

  review(key, id) {
    const row = this.db.prepare('SELECT * FROM reviews WHERE entry = ?').get(id);
    return row ? decryptRow(key, 'reviews', row) : null;
  }

  entry(key, id) {
    const row = this.db.prepare('SELECT * FROM entries WHERE id = ?').get(id);
    if (!row) return null;
    const reflections = this.db.prepare('SELECT * FROM reflections WHERE entry = ? ORDER BY created, id').all(id);
    return {
      id, created: row.created, ...decryptRow(key, 'entries', row), review: this.review(key, id),
      reflections: reflections.map(reflection => ({
        id: reflection.id, created: reflection.created, ...decryptRow(key, 'reflections', reflection),
      })),
    };
  }

  archive(key, query, locale, zone) {
    const normalize = value => value.normalize('NFKC').toLowerCase();
    const match = normalize(query);
    const fallback = new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeZone: zone });
    const results = [];
    for (const row of this.db.prepare('SELECT * FROM entries ORDER BY created DESC, id DESC').iterate()) {
      const { original, title } = decryptRow(key, 'entries', row);
      const aiTitle = title ? '' : this.review(key, row.id)?.title ?? '';
      if (match && ![title, aiTitle, fallback.format(row.created), original]
        .some(value => normalize(value).includes(match))) continue;
      const preview = original.trim().replace(/\s+/g, ' ');
      results.push({
        id: row.id, created: row.created, title: title || aiTitle,
        preview: preview.length > 170 ? preview.slice(0, 169) + '…' : preview,
      });
    }
    return results;
  }

  addReflection(key, entry, id, text) {
    const row = { id, entry, created: Date.now() };
    return transaction(this.db, () => {
      const existing = this.db.prepare('SELECT * FROM reflections WHERE id = ?').get(id);
      if (existing) return existing.entry === entry && decryptRow(key, 'reflections', existing).text === text;
      if (!this.db.prepare('SELECT 1 FROM entries WHERE id = ?').get(entry)) return false;
      insertRow(this.db, 'reflections', encryptRow(key, 'reflections', row, { text }));
      return true;
    }, 'IMMEDIATE');
  }

  addReview(key, entry, review) {
    transaction(this.db, () => insertRow(this.db, 'reviews', encryptRow(key, 'reviews', { entry }, review)), 'IMMEDIATE');
  }

  settings(key) {
    const row = this.db.prepare('SELECT * FROM settings WHERE id = 1').get();
    return row ? decryptRow(key, 'settings', row) : {};
  }

  saveSettings(key, value) {
    insertRow(this.db, 'settings', encryptRow(key, 'settings', { id: 1 }, value), true);
  }

  snapshot(key) {
    return transaction(this.db, () => {
      const wrappers = { password: this.getWrapper('password'), recovery: this.getWrapper('recovery') };
      const data = Object.fromEntries(tables.map(table => [table, this.db.prepare('SELECT * FROM ' + table).all()]));
      return JSON.stringify({ format: backupFormat, wrappers, payload: seal(key, data, backupContext(wrappers)) });
    });
  }

  automaticBackup(key) {
    const temp = join(this.backupDirectory, randomUUID() + '.tmp');
    try {
      writeFileSync(temp, this.snapshot(key), { mode: 0o600, flag: 'wx', flush: true });
      renameSync(temp, join(this.backupDirectory, 'latest.unfiltered'));
      return {};
    } catch {
      return { warning: 'Your changes were saved to the journal. The automatic backup failed. Export a backup in Settings.' };
    } finally {
      try { rmSync(temp, { force: true }); } catch { /* A leftover temp file is encrypted. */ }
    }
  }

  close() {
    this.db.close();
  }
}

export function restoreBackup(root, bytes, secret, kind) {
  const backup = JSON.parse(bytes.toString('utf8'));
  const wrappers = backup?.wrappers;
  if (backup?.format !== backupFormat || !validWrapper(wrappers?.password) ||
      !validWrapper(wrappers?.recovery)) throw new Error('Unsupported backup format');
  const key = unwrap(wrappers[kind], secret, kind);
  try {
    const data = open(key, backup.payload, backupContext(wrappers));
    if (!data || tables.some(table => !Array.isArray(data[table]))) throw new Error('Invalid backup');
    for (const table of tables) {
      for (const row of data[table]) validateRow(key, table, row);
    }
    const name = 'restored-' + randomUUID();
    const directory = join(root, 'restores', name);
    mkdirSync(join(root, 'restores'), { recursive: true, mode: 0o700 });
    mkdirSync(directory, { mode: 0o700 });
    try {
      const vault = new Vault(directory);
      try {
        transaction(vault.db, () => {
          for (const type of ['password', 'recovery']) vault.setWrapper(type, wrappers[type]);
          for (const table of tables) {
            for (const row of data[table]) insertRow(vault.db, table, row);
          }
        }, 'IMMEDIATE');
        const integrity = vault.db.prepare('PRAGMA integrity_check').get();
        if (integrity.integrity_check !== 'ok') throw new Error('Restored copy failed integrity check');
      } finally {
        vault.close();
      }
    } catch (error) {
      rmSync(directory, { recursive: true, force: true });
      throw error;
    }
    return name;
  } finally {
    key.fill(0);
  }
}

export const personalVaultPath = root => join(root, 'personal');

export function createPersonalVault(root) {
  const destination = personalVaultPath(root);
  if (existsSync(destination)) return false;

  const sampleDatabase = join(root, databaseName);
  if (!existsSync(sampleDatabase)) throw new Error('Open and set up your existing vault first.');
  const source = new DatabaseSync(sampleDatabase, { readOnly: true, timeout: 3000, allowExtension: false });
  let saved;
  try {
    source.exec('PRAGMA trusted_schema = OFF;');
    saved = transaction(source, () => {
      const { user_version: current } = source.prepare('PRAGMA user_version').get();
      if (current !== version) throw new Error('The existing vault format is incompatible.');
      const credentials = source.prepare('SELECT kind, wrapper FROM credentials').all();
      if (credentials.length !== 2 || !credentials.every(row => validWrapper(JSON.parse(row.wrapper)))) {
        throw new Error('Set up your existing vault before starting a personal one.');
      }
      const settings = source.prepare('SELECT id, payload FROM settings WHERE id = 1').get();
      return { credentials, settings };
    });
  } finally {
    source.close();
  }

  // Publish the complete vault in one rename. The source, including its backups, stays in place.
  const temp = mkdtempSync(join(root, 'personal-'));
  try {
    const fresh = new Vault(temp);
    try {
      transaction(fresh.db, () => {
        const addCredential = fresh.db.prepare('INSERT INTO credentials (kind, wrapper) VALUES (?, ?)');
        for (const row of saved.credentials) addCredential.run(row.kind, row.wrapper);
        if (saved.settings) insertRow(fresh.db, 'settings', saved.settings);
      }, 'IMMEDIATE');
      fresh.db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
    } finally {
      fresh.close();
    }
    try {
      renameSync(temp, destination);
    } catch (exception) {
      if (['EEXIST', 'ENOTEMPTY', 'EPERM'].includes(exception.code) && existsSync(destination)) return false;
      throw exception;
    }
    return true;
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}
