// Tries every attack on the built site, against real X Layer. Usage: node tools/e2e-steal.mjs [folder for screenshots] [address of a live site]
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const { chromium } = createRequire(import.meta.url)('playwright');
const shots = process.argv[2] ?? 'shots'; mkdirSync(shots, { recursive: true });
const site = process.argv[3]?.replace(/\/$/, '') ?? 'http://localhost:4173';
const root = fileURLToPath(new URL('../app/out', import.meta.url));
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
const server = createServer((q, r) => { let f = join(root, decodeURIComponent(new URL(q.url, 'http://x').pathname)); if (existsSync(f) && statSync(f).isDirectory()) f = join(f, 'index.html'); if (!existsSync(f)) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': types[extname(f)] ?? 'application/octet-stream' }); r.end(readFileSync(f)); }).listen(4173);
const browser = await chromium.launch();
let bad = 0;
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const said = []; page.on('console', (m) => m.type() === 'error' && said.push(m.text().slice(0, 300))); page.on('pageerror', (e) => said.push(e.message));
  // The browser here cannot use this machine's proxy, so Node carries its requests to X Layer unchanged.
  await page.route('https://rpc.xlayer.tech/**', async (route) => {
    const res = await fetch('https://rpc.xlayer.tech', { method: 'POST', headers: { 'content-type': 'application/json' }, body: route.request().postData() });
    await route.fulfill({ status: res.status, body: await res.text(), headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*' } });
  });
  if (process.argv[3]) await page.route(`${site}/**`, async (route) => {
    const res = await fetch(route.request().url()), headers = Object.fromEntries(res.headers);
    delete headers['content-encoding']; delete headers['content-length'];
    await route.fulfill({ status: res.status, headers, body: Buffer.from(await res.arrayBuffer()) });
  });
  await page.goto(`${site}/steal/`);
  const items = page.locator('.attack'), n = await items.count();
  for (let i = 0; i < n; i++) {
    const item = items.nth(i); const t = Date.now();
    await item.getByRole('button').click(); await item.locator('[aria-live] p').waitFor({ timeout: 30_000 });
    const text = await item.locator('[aria-live]').innerText(); const want = i < 7 ? 'Blocked' : 'Went through';
    if (!text.startsWith(want)) bad++;
    console.log(`${text.startsWith(want) ? '✓' : '✗'} ${await item.locator('h3').innerText()} → ${text} (${Date.now() - t} ms)`);
  }
  await page.screenshot({ path: `${shots}/steal.png`, fullPage: true });
  await page.goto(`${site}/`); await page.waitForTimeout(2600); await page.screenshot({ path: `${shots}/home-phone.png`, fullPage: true });
  await page.goto(`${site}/open/`); await page.screenshot({ path: `${shots}/open-not-launched.png`, fullPage: true });
  await page.setViewportSize({ width: 1280, height: 860 }); await page.goto(`${site}/`); await page.waitForTimeout(2600); await page.screenshot({ path: `${shots}/home-desktop.png`, fullPage: true });
  if (said.length) { bad++; console.log('browser said:', [...new Set(said)].join('\n')); }
} finally { await browser.close(); server.close(); }
process.exit(bad ? 1 : 0);
