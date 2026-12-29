// Static file server for local use. No dependencies.
// Sends the same security headers as the hosted site, read from vercel.json.
import { createServer } from 'node:http';
import { createReadStream } from 'node:fs';
import { readFile, realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HOST = '127.0.0.1';
const PORT = process.env.PORT ? Number(process.env.PORT) : 4173;
const ROOT = await realpath(fileURLToPath(new URL('..', import.meta.url)));

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/plain; charset=utf-8',
};

const config = JSON.parse(await readFile(path.join(ROOT, 'vercel.json'), 'utf8'));
const HEADERS = Object.fromEntries(
  config.headers.find((rule) => rule.source === '/(.*)').headers.map(({ key, value }) => [key, value]),
);

/** The real path of the file to send, or null if there is nothing to send. */
async function resolveFile(url) {
  try {
    const pathname = decodeURIComponent(url.split(/[?#]/)[0]);
    const parts = pathname.split(/[/\\]/);
    // Dot segments and hidden files (.git, .env) are never served.
    if (pathname.includes('\0') || parts.some((part) => part.startsWith('.'))) return null;
    let file = path.join(ROOT, ...parts);
    if (pathname.endsWith('/')) file = path.join(file, 'index.html');
    file = await realpath(file); // a link must not lead outside the project
    if (!file.startsWith(ROOT + path.sep)) return null;
    const info = await stat(file);
    return info.isFile() ? { file, size: info.size } : null;
  } catch {
    return null;
  }
}

const server = createServer(async (req, res) => {
  const plain = (status, text, extra = {}) => {
    res.writeHead(status, { ...HEADERS, 'Content-Type': TYPES['.txt'], ...extra });
    res.end(req.method === 'HEAD' ? undefined : text);
  };
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return plain(405, 'This server only sends files.\n', { Allow: 'GET, HEAD' });
  }
  const found = await resolveFile(req.url);
  if (!found) return plain(404, 'Page not found. The app is at /\n');
  res.writeHead(200, {
    ...HEADERS,
    'Content-Type': TYPES[path.extname(found.file).toLowerCase()] ?? 'application/octet-stream',
    'Content-Length': found.size,
    'Cache-Control': 'no-cache',
  });
  if (req.method === 'HEAD') return res.end();
  createReadStream(found.file).on('error', () => res.destroy()).pipe(res);
});

server.on('error', (error) => {
  console.error(error.code === 'EADDRINUSE'
    ? `Port ${PORT} is already in use. Try: PORT=${PORT + 1} make start`
    : `Could not start the server: ${error.message}`);
  process.exit(1);
});

server.listen(PORT, HOST, () => {
  console.log(`AllHeard is running at http://${HOST}:${server.address().port}`);
});
