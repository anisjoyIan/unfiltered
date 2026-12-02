import { createServer } from 'vite';
import { configuration, start } from '../server/index.mjs';

const config = configuration();
const vite = await createServer({ server: { middlewareMode: true, hmr: false } });
const server = start({ ...config, devMiddleware: vite.middlewares });
server.on('close', () => vite.close());
server.on('error', () => vite.close());
