// Opens the trading terminal on the built site with real X Layer and real market data, as a visitor and with a vault.
// Reads only: nothing is sent. Usage: node tools/e2e-terminal.mjs [folder for screenshots] [address of a live site]
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { client } from './xlayer.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');
const shots = process.argv[2] ?? 'shots'; mkdirSync(shots, { recursive: true });
const site = process.argv[3]?.replace(/\/$/, '') ?? 'http://localhost:4174';
const root = fileURLToPath(new URL('../app/out', import.meta.url));
const FACTORY = readFileSync(new URL('../app/.env.production', import.meta.url), 'utf8').match(/FACTORY=(\S+)/)[1];
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
const server = createServer((q, r) => { let f = join(root, decodeURIComponent(new URL(q.url, 'http://x').pathname)); if (existsSync(f) && statSync(f).isDirectory()) f = join(f, 'index.html'); if (!existsSync(f)) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': types[extname(f)] ?? 'application/octet-stream' }); r.end(readFileSync(f)); }).listen(4174);
const vault = await client.readContract({ address: FACTORY, abi: [{ type: 'function', name: 'vaults', stateMutability: 'view', inputs: [{ type: 'uint256' }], outputs: [{ type: 'address' }] }], functionName: 'vaults', args: [0n] });
const browser = await chromium.launch(); let bad = 0; const calls = {};
const want = (name, yes) => { if (!yes) bad++; console.log(yes ? '✓' : '✗', name); };
// This machine shares its address, and so its allowance, with others: ask one at a time, wait when told to, and remember.
let line = Promise.resolve(); const kept = new Map();
const gecko = (url) => { const mine = line.then(async () => { for (let i = 0; !kept.has(url) && i < 12; i++) { const r = await fetch(url); if (r.status !== 429) kept.set(url, r); else await new Promise((ok) => setTimeout(ok, 3000)); } return (kept.get(url) ?? new Response('{}', { status: 429 })).clone(); }); line = mine.catch(() => {}); return mine; };
const open = async (size, saved) => {
  const context = await browser.newContext({ viewport: size }); const page = await context.newPage(); page.setDefaultTimeout(60_000);
  page.on('console', (m) => m.type() === 'error' && !/status of (429|404)/.test(m.text()) && (bad++, console.log('browser said:', m.text().slice(0, 300)))); page.on('pageerror', (e) => { bad++; console.log('page error:', e.message); });
  // Node carries the requests, since the browser here cannot use this machine's proxy.
  await page.route(/^https:/, async (route) => {
    const q = route.request(), host = new URL(q.url()).host; calls[host] = (calls[host] ?? 0) + 1;
    const res = await (host.includes('geckoterminal') ? gecko(q.url()) : fetch(q.url(), { method: q.method(), headers: q.method() === 'POST' ? { 'content-type': 'application/json' } : {}, body: q.postData() ?? undefined }));
    const headers = Object.fromEntries(res.headers); delete headers['content-encoding']; delete headers['content-length'];
    await route.fulfill({ status: res.status, headers: { ...headers, 'access-control-allow-origin': '*' }, body: Buffer.from(await res.arrayBuffer()) }).catch(() => {});
  });
  // Someone's public vault, looked at with a made-up key. It can show quotes but could never trade.
  if (saved) await page.addInitScript(([n, v]) => localStorage.setItem(n, v), [`moat:${FACTORY}`, JSON.stringify({ wallet: vault, vault, tradingKey: `0x${'11'.repeat(32)}`, box: {}, history: [] })]);
  return page;
};
try {
  await Promise.all([(async () => {
    const page = await open({ width: 1440, height: 900 }, true); await page.goto(`${site}/trade/`);
    await page.locator('.picks li').nth(3).waitFor(); want('the list fills', (await page.locator('.picks li').count()) > 3);
    await page.locator('.tape tbody tr').first().waitFor(); want('a token opens by itself, with trades', true);
    await page.locator('input.big').fill('0.001'); await page.locator('dd', { hasText: /^Uniswap/ }).waitFor(); want(`X Layer quotes it: ${(await page.locator('.side dl').first().innerText()).replace(/\s+/g, ' ').slice(0, 120)}`, true);
    await page.waitForTimeout(1500); want('the chart is drawn', (await page.locator('.chart canvas').count()) > 0 && !(await page.locator('.chart .wait').isVisible()));
    await page.screenshot({ path: `${shots}/terminal-desktop.png` });
    await page.getByRole('button', { name: 'New', exact: true }).click(); await page.locator('.picks small', { hasText: ' old' }).first().waitFor(); want(`new tokens are listed: ${await page.locator('.picks li').count()}`, true);
  })(), (async () => {
    const page = await open({ width: 390, height: 844 }); await page.goto(`${site}/trade/`);
    await page.locator('.picks li').nth(3).waitFor(); await page.screenshot({ path: `${shots}/terminal-phone-list.png` });
    await page.locator('.picks button').nth(1).click(); await page.locator('.tape tbody tr').first().waitFor(); await page.waitForTimeout(1500);
    want('a visitor sees chart and trades, and is told to open a vault', await page.getByRole('link', { name: 'Open a vault' }).first().isVisible());
    want('nothing is wider than the phone', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.screenshot({ path: `${shots}/terminal-phone.png`, fullPage: true });
  })()]);
} catch (e) { bad++; console.log('✗', e.message.slice(0, 600)); }
finally { await browser.close(); server.close(); console.log(calls); }
process.exit(bad ? 1 : 0);
