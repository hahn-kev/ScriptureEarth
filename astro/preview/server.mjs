// Live preview server for database editors.
//
// GET /preview/<idx>/ fetches ONE language from the dump API, runs the normal
// projector (scripts/extract.mjs) on it, and returns that language's page.
// The extract code is not changed: a one-language dump is a normal dump with
// one entry, projected with SE_MIN_LANGS=1.
//
// Two modes (PREVIEW_MODE):
//   fast        (default) an `astro dev` server that this server starts and
//               keeps warm renders the page. Astro's file loader sees the new
//               content files and saves its content store (about 0.6 s), then
//               the page renders in a few milliseconds. Uses about 230 MB.
//   low-memory  each preview runs a full `astro build` (2 to 5 s) and serves
//               the built page and its assets. Uses about 25 MB between
//               previews. The HTML is the same as on the public site.
//
// Env:
//   SE_KEY        (required)  API key for /api/db_dump.php
//   SE_BASE       default https://www.scriptureearth.org   API host (on the SE
//                 server this can be the PHP container, e.g. http://server)
//   SE_DUMP_PATH  default /api/db_dump.php
//   SE_DUMP_URL   optional full endpoint URL; overrides SE_BASE + SE_DUMP_PATH
//   SE_SITE_URL   default https://se-proto-en.pages.dev     public new site; every
//                 link off the preview page (home, other languages) goes there
//   PORT          default 8080
//   BUILD_TIMEOUT_MS  default 180000
//   PREVIEW_MODE      default fast   fast or low-memory (see above)
//   PREVIEW_DEV_PORT  default 4321   port of the internal astro dev server (fast)
//   PREVIEW_ASSETS_DIR  default <tmp>/se-preview-assets  built assets (low-memory)
//
// One preview runs at a time (extract and astro write to fixed folders in
// this package).
// Requests for the same idx while it runs share that run.
import http from 'node:http';
import { spawn } from 'node:child_process';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { cp, mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..'); // the astro/ package
const CONTENT = path.join(ROOT, 'content');
// astro dev saves its content store here about 500 ms after a data file
// changes; that save is what makes pages see the new data.
const DATA_STORE = path.join(ROOT, '.astro', 'data-store.json');

const KEY = process.env.SE_KEY || '';
const BASE = (process.env.SE_BASE || 'https://www.scriptureearth.org').replace(/\/+$/, '');
const DUMP_PATH = process.env.SE_DUMP_PATH || '/api/db_dump.php';
const DUMP_URL = process.env.SE_DUMP_URL || `${BASE}${DUMP_PATH.startsWith('/') ? '' : '/'}${DUMP_PATH}`;
const SITE = (process.env.SE_SITE_URL || 'https://se-proto-en.pages.dev').replace(/\/+$/, '');
const PORT = Number(process.env.PORT || 8080);
const BUILD_TIMEOUT_MS = Number(process.env.BUILD_TIMEOUT_MS || 180000);
const DEV_PORT = Number(process.env.PREVIEW_DEV_PORT || 4321);
const DEV = `http://127.0.0.1:${DEV_PORT}`;
const MODE = (process.env.PREVIEW_MODE || 'fast').trim().toLowerCase();
const DIST = path.join(ROOT, 'dist');
// Static assets (/_astro, /i18n, icons, logos) of every build so far. Hashed
// names make this safe to merge: a page from an earlier build keeps its files.
const ASSETS = process.env.PREVIEW_ASSETS_DIR || path.join(os.tmpdir(), 'se-preview-assets');

if (MODE !== 'fast' && MODE !== 'low-memory') {
  console.error(`FATAL: PREVIEW_MODE must be fast or low-memory, not "${MODE}".`);
  process.exit(1);
}

if (!KEY && !process.env.SE_DUMP_URL) {
  console.error('FATAL: set SE_KEY (or SE_DUMP_URL with the key in it).');
  process.exit(1);
}

const log = (...a) => console.log(new Date().toISOString(), ...a);
const redact = (s) => String(s).replace(/key=[^&\s]+/gi, 'key=***').split(KEY || '\u0000').join('***');

// ---------- dump ----------

function dumpUrl(idx) {
  const u = new URL(DUMP_URL);
  if (!u.searchParams.has('v')) u.searchParams.set('v', '1');
  u.searchParams.set('idx', String(idx));
  if (KEY && !u.searchParams.has('key')) u.searchParams.set('key', KEY);
  return u.toString();
}

// Returns a dump object holding only the entry for idx, or null if there is none.
// Filters locally too, so this works before the API supports ?idx= (it then
// downloads the full dump, which is slower).
async function fetchOne(idx) {
  const res = await fetch(dumpUrl(idx), { headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error(`dump API answered HTTP ${res.status}`);
  const all = await res.json();
  for (const [k, e] of Object.entries(all || {})) {
    if (Number(e?.relationships?.idx) === idx) return { [k]: e };
  }
  return null;
}

// ---------- build ----------

function run(cmd, args, env) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { cwd: ROOT, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    p.stdout.on('data', (d) => { out += d; });
    p.stderr.on('data', (d) => { out += d; });
    const t = setTimeout(() => p.kill('SIGKILL'), BUILD_TIMEOUT_MS);
    p.on('error', (e) => { clearTimeout(t); reject(e); });
    p.on('close', (code) => {
      clearTimeout(t);
      if (code === 0) resolve(out);
      else reject(new Error(`${path.basename(args[0] || cmd)} failed (exit ${code}):\n${out.slice(-2000)}`));
    });
  });
}

const ASTRO = path.join(ROOT, 'node_modules', 'astro', 'astro.js');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- astro dev ----------

let dev = null; // { proc, ready: Promise<void> }

function startDev() {
  const proc = spawn(process.execPath, [ASTRO, 'dev', '--config', 'preview/astro.preview.config.mjs',
    '--host', '127.0.0.1', '--port', String(DEV_PORT)], {
    cwd: ROOT, env: { ...process.env, ASTRO_TELEMETRY_DISABLED: '1' }, stdio: ['ignore', 'pipe', 'pipe'],
  });
  // Known dev-only warnings that are not problems for the preview:
  // src/scripts/i18n.js imports public/i18n/locales.json. A production build
  // bundles it; in dev, Vite serves it but warns on every page load.
  const IGNORE = [/Assets in public directory cannot be imported from JavaScript/];
  const onData = (d) => {
    const text = String(d);
    for (const line of text.split('\n')) {
      if (/error|warn/i.test(line) && !IGNORE.some((re) => re.test(line))) log(`astro dev: ${line.trim()}`);
    }
  };
  proc.stdout.on('data', onData);
  proc.stderr.on('data', onData);
  proc.on('exit', (code) => {
    log(`astro dev exited (code ${code}); it starts again on the next preview`);
    if (dev?.proc === proc) dev = null;
  });
  const ready = (async () => {
    const until = Date.now() + BUILD_TIMEOUT_MS;
    while (Date.now() < until) {
      if (proc.exitCode !== null) throw new Error('astro dev stopped while starting');
      try { await fetch(DEV + '/', { signal: AbortSignal.timeout(2000) }); return; } catch { await sleep(200); }
    }
    proc.kill('SIGKILL');
    throw new Error('astro dev did not start in time');
  })();
  dev = { proc, ready };
  ready.catch(() => { if (dev?.proc === proc) dev = null; });
  return dev;
}

// The files the content collections load (see src/content.config.ts).
async function collectionData() {
  const read = (f) => readFile(path.join(CONTENT, f), 'utf8').catch(() => '');
  return (await read('languages.json')) + '\n' + (await read('countries.json'));
}

async function mtime(file) {
  try { return (await stat(file)).mtimeMs; } catch { return 0; }
}

// ---------- preview ----------

const build = (idx) => (MODE === 'fast' ? buildFast(idx) : buildLowMemory(idx));

// low-memory: extract, then a full `astro build`; no process stays running.
async function buildLowMemory(idx) {
  const started = Date.now();
  const entry = await fetchOne(idx);
  if (!entry) return { notFound: true };
  const fetched = Date.now();

  const tmp = await mkdtemp(path.join(os.tmpdir(), `se-preview-${idx}-`));
  try {
    const json = path.join(tmp, 'scripture.json');
    await writeFile(json, JSON.stringify(entry));
    const env = { SE_JSON: json, SE_DATA_DIR: tmp, SE_MIN_LANGS: '1', ASTRO_TELEMETRY_DISABLED: '1' };
    await run(process.execPath, ['scripts/extract.mjs'], env);
    await run(process.execPath, ['scripts/build_search_index.mjs'], env);
    await run(process.execPath, ['scripts/gen_map.mjs'], env);
    await run(process.execPath, [ASTRO, 'build'], env);
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }

  const langs = JSON.parse(await readFile(path.join(CONTENT, 'languages.json'), 'utf8'));
  const lang = langs.find((l) => l.idx === idx) || langs[0];
  const slug = lang?.identity?.slug;
  if (!slug) throw new Error('the build produced no language page');
  const html = await readFile(path.join(DIST, 'language', slug, 'index.html'), 'utf8');

  await mkdir(ASSETS, { recursive: true });
  await cp(DIST, ASSETS, { recursive: true, force: true });
  log(`idx=${idx} slug=${slug}: api ${fetched - started} ms, build ${Date.now() - fetched} ms`);
  return { html: decorate(html, slug), slug };
}

// fast: extract, then let the warm astro dev server render the page.
async function buildFast(idx) {
  const started = Date.now();
  const entry = await fetchOne(idx);
  if (!entry) return { notFound: true };
  const fetched = Date.now();

  // Fresh data dir per preview: no stale playlist cache, no config.env from elsewhere.
  const tmp = await mkdtemp(path.join(os.tmpdir(), `se-preview-${idx}-`));
  const running = dev;
  const storeBefore = await mtime(DATA_STORE);
  const dataBefore = await collectionData();
  try {
    const json = path.join(tmp, 'scripture.json');
    await writeFile(json, JSON.stringify(entry));
    const env = { SE_JSON: json, SE_DATA_DIR: tmp, SE_MIN_LANGS: '1' };
    await run(process.execPath, ['scripts/extract.mjs'], env);
    if (!running) {
      // First preview: the home page's map and the search index must exist
      // before astro dev starts. The language page does not use them.
      await run(process.execPath, ['scripts/build_search_index.mjs'], env);
      await run(process.execPath, ['scripts/gen_map.mjs'], env);
    }
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }

  if (running && (await collectionData()) !== dataBefore) {
    // Wait for astro dev to save its content store. (Same data as last time:
    // nothing to wait for, astro dev already has it.)
    const until = Date.now() + 3000;
    while (Date.now() < until && (await mtime(DATA_STORE)) === storeBefore) await sleep(25);
    await sleep(50); // let the dev server see the save and clear its route cache
  } else if (!running) {
    await startDev().ready;
  }
  const extracted = Date.now();

  const langs = JSON.parse(await readFile(path.join(CONTENT, 'languages.json'), 'utf8'));
  const lang = langs.find((l) => l.idx === idx) || langs[0];
  const slug = lang?.identity?.slug;
  if (!slug) throw new Error('extract produced no language');
  // The page must be this language's. Retry briefly if astro dev still has
  // the previous language (a 404 for the new slug, or another idx in the h1).
  let r, html;
  for (let tries = 0; ; tries++) {
    r = await fetch(`${DEV}/language/${encodeURIComponent(slug)}/`, { signal: AbortSignal.timeout(BUILD_TIMEOUT_MS) });
    html = await r.text();
    if (r.ok && html.includes(`data-i18n-name="${idx}"`)) break;
    if (tries >= 15) {
      if (!r.ok) throw new Error(`astro dev answered HTTP ${r.status} for /language/${slug}/\n${html.slice(0, 500)}`);
      break;
    }
    await sleep(200);
  }

  log(`idx=${idx} slug=${slug}: api ${fetched - started} ms, extract+reload ${extracted - fetched} ms, render ${Date.now() - extracted} ms`);
  return { html: decorate(html, slug), slug };
}

// One preview at a time; the same idx asked twice while queued shares one run.
let queue = Promise.resolve();
const pending = new Map();
function buildQueued(idx) {
  if (pending.has(idx)) return pending.get(idx);
  const p = queue.then(() => build(idx)).finally(() => pending.delete(idx));
  queue = p.catch(() => {});
  pending.set(idx, p);
  return p;
}

// ---------- page ----------

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

function decorate(html, slug) {
  const when = new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
  const banner =
    `<div role="note" style="background:#fff4d6;color:#4a3500;border-bottom:2px solid #e0b84a;padding:.6rem 1rem;font:14px/1.4 system-ui,sans-serif;text-align:center">` +
    `<strong>Preview</strong> from the live database, ${esc(when)}. Reload to see new changes. ` +
    `Links off this page go to the public site. <a href="${esc(`${SITE}/language/${slug}/`)}" style="color:inherit">Open the public page</a></div>`;
  return html
    .replace(/<head([^>]*)>/i, `<head$1><meta name="robots" content="noindex,nofollow">`)
    .replace(/<body([^>]*)>/i, `<body$1>${banner}`);
}

function page(res, status, title, body) {
  res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', 'X-Robots-Tag': 'noindex, nofollow', 'Cache-Control': 'no-store' });
  res.end(`<!doctype html><meta charset="utf-8"><meta name="robots" content="noindex,nofollow"><title>${esc(title)}</title>` +
    `<body style="font:16px/1.5 system-ui,sans-serif;max-width:40rem;margin:3rem auto;padding:0 1rem"><h1>${esc(title)}</h1>${body}</body>`);
}

// ---------- everything else ----------

const TYPES = {
  '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.webp': 'image/webp', '.jxl': 'image/jxl', '.ico': 'image/x-icon',
  '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8', '.xml': 'application/xml',
};

// low-memory: files from the builds so far; pages go to the public site.
function serveAsset(req, res, urlPath) {
  let rel;
  try { rel = decodeURIComponent(urlPath); } catch { rel = urlPath; }
  const file = path.join(ASSETS, path.normalize(rel));
  const inside = file.startsWith(ASSETS + path.sep);
  const ext = path.extname(file).toLowerCase();
  if (!inside || ext === '' || ext === '.html' || !existsSync(file) || !statSync(file).isFile()) {
    res.writeHead(302, { Location: SITE + urlPath + (req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '') });
    return res.end();
  }
  const longCache = rel.startsWith('/_astro/');
  res.writeHead(200, {
    'Content-Type': TYPES[ext] || 'application/octet-stream',
    'Cache-Control': longCache ? 'public, max-age=31536000, immutable' : 'no-cache',
  });
  if (req.method === 'HEAD') return res.end();
  createReadStream(file).pipe(res);
}

// fast: pages (paths ending in / or .html: home, other languages, countries) come
// from the public site, because the preview holds only one language. Anything
// else (/src/…, /@vite/…, /node_modules/…, /i18n/…, icons) is a file the
// preview page loads from astro dev, so it is passed through.
function serveOther(req, res, urlPath) {
  const query = req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '';
  if (!dev || urlPath.endsWith('/') || urlPath.endsWith('.html')) {
    res.writeHead(302, { Location: SITE + urlPath + query });
    return res.end();
  }
  // The Vite client always opens a websocket for hot reload. The preview has
  // no hot reload and the websocket can't get through a proxy or tunnel, so
  // remove the connect call to keep the browser console clean.
  const isClient = urlPath === '/@vite/client';
  const up = http.request(DEV + urlPath + query, {
    method: req.method,
    headers: { accept: req.headers.accept || '*/*', 'accept-encoding': isClient ? 'identity' : (req.headers['accept-encoding'] || 'identity') },
  }, (r) => {
    const headers = { ...r.headers };
    delete headers.connection;
    if (!isClient || r.statusCode !== 200) {
      res.writeHead(r.statusCode || 502, headers);
      return r.pipe(res);
    }
    const chunks = [];
    r.on('data', (c) => chunks.push(c));
    r.on('end', () => {
      const body = Buffer.from(Buffer.concat(chunks).toString('utf8')
        .replace('transport.connect(createHMRHandler(handleMessage));', '/* preview: no hot reload */'));
      delete headers['content-length'];
      delete headers.etag;
      headers['content-length'] = String(body.length);
      res.writeHead(200, headers);
      res.end(req.method === 'HEAD' ? undefined : body);
    });
  });
  up.on('error', () => { if (!res.headersSent) res.writeHead(502); res.end(); });
  up.end();
}

// ---------- server ----------

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const p = url.pathname;
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); return res.end(); }
  if (p === '/healthz') { res.writeHead(200, { 'Content-Type': 'text/plain' }); return res.end('ok'); }

  const m = p.match(/^\/preview\/(\d{1,7})(\/?)$/);
  if (m) {
    if (!m[2]) { res.writeHead(301, { Location: `/preview/${m[1]}/` }); return res.end(); }
    const idx = Number(m[1]);
    try {
      const r = await buildQueued(idx);
      if (r.notFound) return page(res, 404, 'Language not found', `<p>The database has no language with idx ${idx}.</p>`);
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'X-Robots-Tag': 'noindex, nofollow', 'Cache-Control': 'no-store' });
      return res.end(req.method === 'HEAD' ? undefined : r.html);
    } catch (e) {
      log(`build failed idx=${idx}: ${redact(e.message)}`);
      return page(res, 502, 'Preview failed', `<p>The preview could not be built. Reload to try again.</p><pre style="white-space:pre-wrap">${esc(redact(e.message))}</pre>`);
    }
  }
  // Anything else under /preview/ is a bad idx: answer here, not with a
  // redirect to the public site, so the editor stays on the preview server.
  if (p.startsWith('/preview/') && p !== '/preview/') {
    return page(res, 404, 'Language not found', '<p>Use <code>/preview/&lt;idx&gt;/</code>, where idx is a number.</p>');
  }
  if (p === '/' || p === '/preview/') {
    return page(res, 200, 'ScriptureEarth preview', '<p>Open <code>/preview/&lt;idx&gt;/</code>, where idx is the language’s index in the database.</p>');
  }
  return MODE === 'fast' ? serveOther(req, res, p) : serveAsset(req, res, p);
});

server.listen(PORT, () => log(`preview server on :${PORT} (${MODE} mode), dump ${redact(dumpUrl(0)).replace('idx=0', 'idx=<idx>')}, links to ${SITE}`));

// Docker stops the container with SIGTERM; stop astro dev with it.
for (const sig of ['SIGTERM', 'SIGINT']) {
  process.on(sig, () => {
    dev?.proc.kill('SIGTERM');
    server.close();
    process.exit(0);
  });
}
