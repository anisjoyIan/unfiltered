import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { personalVaultPath } from './vault.mjs';

export const staticDir = fileURLToPath(new URL('../dist/', import.meta.url));

export function configuration(args = [], { preparingPersonal = false } = {}) {
  const base = process.env.LOCALAPPDATA || (process.platform === 'win32'
    ? join(homedir(), 'AppData', 'Local')
    : (process.env.XDG_DATA_HOME || join(homedir(), '.local', 'share')));
  const root = resolve(process.env.UNFILTERED_DATA_DIR || join(base, 'Unfiltered'));
  const requested = args.filter(arg => arg !== '--open');
  const target = requested[0];
  const personal = personalVaultPath(root);
  const personalExists = existsSync(personal);
  const usePersonal = target === '--personal' || (!target && personalExists);
  const restored = target && target !== '--personal' ? target : null;
  if (requested.length > 1 || (restored && !/^restored-[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(restored))) {
    throw new Error('Supply the restored vault name shown in Settings.');
  }
  if (usePersonal && !existsSync(join(personal, 'journal.sqlite'))) {
    if (personalExists) throw new Error('The personal vault database is missing. Restore its backup before opening it.');
    if (!preparingPersonal) throw new Error('The personal vault has not been created. Run start-fresh.bat first.');
  }
  const port = Number(process.env.UNFILTERED_PORT || (usePersonal ? 3030 : 3000));
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('UNFILTERED_PORT must be between 1024 and 65535.');
  const directory = restored ? join(root, 'restores', restored) : usePersonal ? personal : root;
  if (restored && !existsSync(join(directory, 'journal.sqlite'))) throw new Error('That restored vault could not be found.');
  const label = restored ?? (usePersonal ? 'Personal vault' : 'Main vault');
  return { root, directory, label, port, staticDir };
}
