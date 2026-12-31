// Plays the thief on the built site, against real X Layer: every plan, then the owner. Nothing is sent. Usage: node tools/e2e-steal.mjs [folder for screenshots] [address of a live site]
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
  const vault = page.locator('[data-step=vault]'), score = page.locator('.score .places');
  const tab = (name) => vault.locator('.seg').getByRole('button', { name, exact: true }).click();
  const pick = (name) => page.getByRole('radio', { name }).check();
  // Presses a button, waits for its story, and checks the verdict and the balances.
  const move = async (what, box, button, verdict, detail, money) => {
    const t = Date.now(); await box.getByRole('button', { name: button, exact: true }).click(); await page.waitForTimeout(60);
    await page.waitForFunction(() => !document.querySelector('.play')?.innerText.match(/Asking X Layer…|Sending…|Signing…/), null, { timeout: 30_000 });
    const text = (await box.locator('.trace').innerText()).replace(/\s+/g, ' '), now = (await score.innerText()).replace(/\s+/g, ' ');
    const good = text.includes(verdict) && text.includes(detail) && (!money || money.test(now)); if (!good) bad++;
    console.log(`${good ? '✓' : '✗'} ${what} (${Date.now() - t} ms) → ${good ? `${verdict} | ${now}` : `${text} | ${now}`}`);
  };
  const full = /vault 1 OKB In your pocket 0 OKB/;
  await move('ordinary wallet', page.locator('[data-step=wallet]'), 'Send 1 OKB to myself', 'You have the money.', 'that key can do everything');
  await move('withdraw with the trading key', vault, 'Try to withdraw', 'Blocked.', 'You showed no key', full);
  await pick(/vault key I make now/); await move('withdraw with my own vault key', vault, 'Try to withdraw', 'Blocked.', 'BadKey', full);
  await pick(/forged signature/); await move('withdraw with a forgery', vault, 'Try to withdraw', 'Blocked.', 'BadSignature', full);
  await page.screenshot({ path: `${shots}/steal-forged.png`, fullPage: true });
  await tab('Limits'); await move('raise the limits', vault, 'Try to change them', 'Blocked.', 'You showed no key', full);
  await pick(/forged signature/); await move('raise the limits with a forgery', vault, 'Try to change them', 'Blocked.', 'BadSignature', full);
  await tab('Tricks'); await move('fake backup key', vault, 'Try it', 'Blocked.', 'BadKey', full);
  await pick(/Pose as/); await move('pose as a pool', vault, 'Try it', 'Blocked.', 'NotAllowed', full);
  await pick(/Write your own/); await vault.getByRole('button', { name: /Use an example/ }).click(); await move('approve a thief', vault, 'Try it', 'Blocked.', 'No such function', full);
  await tab('Trade'); await page.getByLabel('Spend, in OKB').fill('0.06'); await move('trade over the limit', vault, 'Buy USDC', 'Blocked.', 'OverTradeLimit', full);
  await page.getByLabel('Spend, in OKB').fill('0.05');
  for (const left of ['0.95', '0.9', '0.85', '0.8']) await move('buy', vault, 'Buy USDC', 'Traded, but not stolen.', 'nothing in your pocket', new RegExp(`vault ${left.replace('.', '\\.')} OKB \\+ [\\d.]+ USDC In your pocket 0 OKB`));
  await move('buy once more', vault, 'Buy USDC', 'Blocked.', 'OverDailyLimit', /pocket 0 OKB/);
  await page.setViewportSize({ width: 1280, height: 860 }); await page.screenshot({ path: `${shots}/steal-desktop.png`, fullPage: true });
  await move('sell it back', vault, 'Sell it all back', 'Traded, but not stolen.', 'selling it again is free', /vault 0\.99\d* OKB In your pocket 0 OKB/);
  await tab('Tricks'); await pick(/Stop the owner/); await move('stop trading', vault, 'Try it', 'locked yourself out', '', /pocket 0 OKB/);
  await tab('Trade'); await move('buy after that', vault, 'Buy USDC', 'Blocked.', 'switched off', /pocket 0 OKB/);
  await move('the owner withdraws', page.locator('[data-step=owner]'), 'Withdraw all OKB with the vault key', 'The owner has the money.', 'Yes. X Layer checked', /vault 0 OKB In your pocket 0 OKB/);
  await page.screenshot({ path: `${shots}/steal-end.png`, fullPage: true });
  await vault.getByRole('button', { name: 'Start again' }).click(); if (!full.test((await score.innerText()).replace(/\s+/g, ' '))) { bad++; console.log('✗ start again'); }
  const real = page.locator('[data-step=real]'); const shown = await real.isVisible() && (await real.innerText()).includes('0x933c…28D8'); if (!shown) bad++; console.log(shown ? '✓ step 4 offers the real vault' : '✗ step 4 is missing');
  await real.screenshot({ path: `${shots}/steal-real-offer.png` });
  await page.setViewportSize({ width: 390, height: 844 }); if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)) { bad++; console.log('✗ wider than the phone'); }
  await page.goto(`${site}/`); await page.waitForTimeout(2600); await page.screenshot({ path: `${shots}/home-phone.png`, fullPage: true });
  await page.goto(`${site}/open/`); await page.screenshot({ path: `${shots}/open-not-launched.png`, fullPage: true });
  await page.setViewportSize({ width: 1280, height: 860 }); await page.goto(`${site}/`); await page.waitForTimeout(2600); await page.screenshot({ path: `${shots}/home-desktop.png`, fullPage: true });
  if (said.length) { bad++; console.log('browser said:', [...new Set(said)].join('\n')); }
} finally { await browser.close(); server.close(); }
process.exit(bad ? 1 : 0);
