/**
 * Local smoke: require api/index.js and GET /api/health (+ /health).
 * Uses SQLite by default. Set DATABASE_URL to exercise Postgres.
 */
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, '..');
const require = createRequire(import.meta.url);

process.chdir(root);
process.env.SESSION_SECRET = process.env.SESSION_SECRET || 'smoke-test-session-secret';
process.env.NODE_ENV = process.env.NODE_ENV || 'development';

const handler = require('../api/index.js');

function request(appServer, urlPath) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: '127.0.0.1',
        port: appServer.address().port,
        path: urlPath,
        method: 'GET',
        headers: { accept: 'application/json' },
      },
      (res) => {
        let body = '';
        res.on('data', (c) => {
          body += c;
        });
        res.on('end', () => {
          resolve({ status: res.statusCode, body });
        });
      }
    );
    req.on('error', reject);
    req.end();
  });
}

const server = http.createServer((req, res) => {
  Promise.resolve(handler(req, res)).catch((err) => {
    console.error(err);
    if (!res.headersSent) res.statusCode = 500;
    res.end(String(err && err.message ? err.message : err));
  });
});

server.listen(0, '127.0.0.1', async () => {
  try {
    for (const p of ['/api/health', '/health']) {
      const result = await request(server, p);
      console.log(p, result.status, result.body);
      if (result.status !== 200) process.exitCode = 1;
      const json = JSON.parse(result.body);
      if (!json.ok) process.exitCode = 1;
    }
  } catch (err) {
    console.error(err);
    process.exitCode = 1;
  } finally {
    server.close();
  }
});
