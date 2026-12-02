import { createServer } from 'node:net';
import { once } from 'node:events';
import { configuration } from './config.mjs';
import { createPersonalVault } from './vault.mjs';

try {
  const config = configuration(['--personal'], { preparingPersonal: true });
  const gate = createServer();
  gate.listen(config.port, '127.0.0.1');
  await once(gate, 'listening');
  try {
    if (createPersonalVault(config.root)) {
      console.log('Your empty personal vault is ready. Your existing password, recovery key and Gemini settings carry over.');
      console.log('The previous vault and its backups are still in the original data folder.');
    } else {
      console.log('Your personal vault already exists. Opening it with its saved thoughts.');
    }
  } finally {
    await new Promise(resolve => gate.close(resolve));
  }
} catch (exception) {
  if (exception.code === 'EADDRINUSE') {
    console.error('The personal vault port is in use. Close the server using that port, then open start-fresh.bat again.');
  } else if (/^(Open and set up|Set up your existing|The existing vault format|The personal vault|UNFILTERED_PORT)/.test(exception.message)) {
    console.error(exception.message);
  } else {
    console.error('Could not create the personal vault. Check the data folder and available disk space.');
  }
  process.exitCode = 1;
}
