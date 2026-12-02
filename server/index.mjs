import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.mjs';
import { isRunningVault, openWindowsBrowser } from './launcher.mjs';
import { configuration } from './config.mjs';

export { configuration } from './config.mjs';

export function start(config, openBrowser = false) {
  const instance = createApp(config);
  const url = 'http://127.0.0.1:' + config.port;
  const launchBrowser = openBrowser && process.platform === 'win32';
  let closed = false;
  function closeInstance() {
    if (closed) return;
    closed = true;
    instance.close();
  }
  const server = instance.app.listen(config.port, '127.0.0.1', () => {
    console.log((config.label === 'Personal vault' ? 'Unfiltered Personal vault' : 'Unfiltered') + ' is ready at ' + url);
    console.log('Keep this window open while using Unfiltered. Press Ctrl+C to stop.');
    if (launchBrowser) openWindowsBrowser(url);
  });
  server.on('error', async exception => {
    closeInstance();
    if (exception.code === 'EADDRINUSE' && launchBrowser && await isRunningVault(url, config.directory ?? config.root)) {
      console.log('Unfiltered is already running at ' + url);
      openWindowsBrowser(url);
      return;
    }
    const message = exception.code === 'EADDRINUSE'
      ? 'The port is busy. Close the previous Unfiltered server or choose a different UNFILTERED_PORT.'
      : 'The local server could not listen on ' + url + '.';
    console.error(message);
    process.exitCode = 1;
  });
  const stop = () => server.close();
  server.once('close', () => {
    process.removeListener('SIGINT', stop);
    process.removeListener('SIGTERM', stop);
    closeInstance();
  });
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, stop);
  return server;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const config = configuration(process.argv.slice(2));
    if (!existsSync(join(config.staticDir, 'index.html'))) {
      console.error('Build Unfiltered first by running setup.bat or npm run build.');
      process.exitCode = 1;
    } else start(config, process.argv.includes('--open'));
  } catch (exception) {
    const message = /^(UNFILTERED_PORT|Supply the restored vault|That restored vault|The personal vault)/.test(exception.message)
      ? exception.message : 'Could not open local storage. Check the data folder and available disk space.';
    console.error(message);
    process.exitCode = 1;
  }
}
