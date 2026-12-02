import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';

export function vaultIdentity(directory) {
  const path = resolve(directory);
  return createHash('sha256').update(process.platform === 'win32' ? path.toLowerCase() : path).digest('hex');
}

export async function isRunningVault(url, directory) {
  try {
    const response = await fetch(url + '/api/status', {
      headers: { 'X-Unfiltered-Instance': vaultIdentity(directory) },
      redirect: 'error', signal: AbortSignal.timeout(1800),
    });
    return response.status === 204 && response.headers.get('X-Unfiltered-Running') === '1';
  } catch {
    return false;
  }
}

export function openWindowsBrowser(url) {
  function openDefault() {
    const command = process.env.ComSpec || 'cmd.exe';
    const child = spawn(command, ['/d', '/c', 'start', '""', url], {
      detached: true, stdio: 'ignore', windowsHide: true, windowsVerbatimArguments: true,
    });
    const manual = () => console.log('Open ' + url + ' in your browser.');
    child.once('error', manual);
    child.once('exit', code => { if (code !== 0) manual(); });
  }

  const brave = [process.env.ProgramW6432, process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA]
    .filter(Boolean)
    .map(base => join(base, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'))
    .find(existsSync);
  if (!brave) {
    openDefault();
    return;
  }

  const child = spawn(brave, [url], { detached: true, stdio: 'ignore', windowsHide: true });
  child.once('error', openDefault);
  child.once('exit', code => { if (code !== 0) openDefault(); });
  child.unref();
}
