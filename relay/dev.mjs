/* 내 컴퓨터에서만 쓰는 시험 서버: 앱(8765) + 중계 서버(8787, 가짜 노션).
   node relay/dev.mjs   — 접속 암호는 아래 DEV_KEY
   설치용 앱을 시험할 때: DEV_ORIGIN=tauri://localhost node relay/dev.mjs */
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { join, normalize, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import worker from './worker.mjs';
import { fakeNotion, T, E } from './fake-notion.mjs';
const DEV_KEY = 'test-only-key-for-local-preview-0000';
const root = join(fileURLToPath(new URL('.', import.meta.url)), '..');
const n = fakeNotion();
const env = { NOTION_TOKEN: 'fake', APP_KEY: DEV_KEY, DS_TASKS: T, DS_EVENTS: E, ALLOWED_ORIGIN: process.env.DEV_ORIGIN || 'http://localhost:8765', NOTION_FETCH: n.call };
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
http.createServer(async (q, s) => {
  const p = normalize(decodeURIComponent(new URL(q.url, 'http://x').pathname)).replace(/^\/+$/, '/index.html');
  if (!/^\/[\w.-]+$/.test(p) || !TYPES[extname(p)]) return s.writeHead(404).end();
  try { const b = await readFile(join(root, p)); s.writeHead(200, { 'Content-Type': TYPES[extname(p)], 'Cache-Control': 'no-store' }).end(b); }
  catch (e) { s.writeHead(404).end(); }
}).listen(8765, '127.0.0.1');
http.createServer(async (q, s) => {
  const c = []; for await (const x of q) c.push(x);
  const r = await worker.fetch(new Request('http://localhost:8787' + q.url, { method: q.method, headers: q.headers,
    body: c.length ? Buffer.concat(c) : undefined }), env);
  s.writeHead(r.status, Object.fromEntries(r.headers)).end(Buffer.from(await r.arrayBuffer()));
}).listen(8787, '127.0.0.1');
console.log('http://localhost:8765');
