// The wallet check, in a real browser against X Layer itself. It reads and sends nothing.
// Usage: node tools/e2e-check.mjs [folder for screenshots] [address of a site to check instead of app/out]
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { zeroAddress } from 'viem';
import { publicKeyToAddress } from 'viem/accounts';
import { client } from './xlayer.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');
const [, , out = 'shots', site = 'http://localhost:4100'] = process.argv; mkdirSync(out, { recursive: true });
let bad = 0; const want = (name, ok) => { if (!ok) bad++; console.log(`${ok ? '✓' : '✗'} ${name}`); };
const OURS = '0x1041942AF3baA55FaD9DF679cbCE1D0944C716c1', VAULT = '0x933c46B8883bc37e4f44E352bA4E9626C5bF28D8', USDC = '0xB6CEceAB302E2E4948951eE7843FC24E92933061', FRESH = '0x00000000000000000000000000000000C0FFeE11';
// One wallet for each kind of transaction in the newest blocks, so every way of signing gets tried.
const kinds = new Map(), now = await client.getBlockNumber();
for (const block of await Promise.all([0n, 1n, 2n, 3n].map((i) => client.getBlock({ blockNumber: now - i, includeTransactions: true }))))
  for (const t of block.transactions) if (t.r && t.from !== zeroAddress && ['legacy', 'eip1559', 'eip2930', 'eip7702'].includes(t.type) && !kinds.has(t.type)) kinds.set(t.type, t.from);
const browser = await chromium.launch(), errors = [];
const ask = async (who, width = 1280) => {
  const page = await browser.newPage({ viewport: { width, height: 900 } }); page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => /Content Security/.test(m.text()) && errors.push(m.text()));
  await page.goto(`${site}/check/#${who}`); await page.locator('.answer h2').waitFor({ timeout: 30_000 }); return page;
};
try {
  await Promise.all([
    ...[['our wallet', OURS], ...kinds].map(async ([kind, who], i) => {
      const page = await ask(who, i ? 1280 : 390); await page.locator('.pubkey').waitFor({ timeout: 70_000 });
      const key = (await page.locator('.pubkey').innerText()).replace(/\s/g, '');
      want(`the key shown for ${kind} leads back to the wallet, ${who}`, key.length === 128 && publicKeyToAddress(`0x04${key}`).toLowerCase() === who.toLowerCase());
      if (!i) { await page.getByText('Right now that’s').waitFor({ timeout: 30_000 }).catch(() => want('what the wallet holds is shown', false)); await page.waitForTimeout(2500); await page.screenshot({ path: `${out}/check.png`, fullPage: true }); }
      if (!i) want('the shared post does not hold the address', !(await page.getByRole('link', { name: 'Share on X' }).getAttribute('href')).toLowerCase().includes(who.slice(2, 12).toLowerCase()));
    }),
    ...[['a Moat vault is recognised', VAULT, 'This one is behind a moat'], ['a token is a contract', USDC, 'That’s a contract'], ['an unused address', FRESH, 'Not on X Layer yet']].map(async ([name, who, title]) => want(name, (await (await ask(who)).locator('.answer h2').innerText()) === title)),
    (async () => { const page = await browser.newPage(); await page.goto(`${site}/`); await page.getByLabel('Wallet address').fill(FRESH); await page.getByRole('button', { name: 'Check this wallet' }).click(); await page.getByText('Not on X Layer yet').waitFor({ timeout: 30_000 }).then(() => want('the box on the front page works', true), () => want('the box on the front page works', false)); })(),
  ]);
  want(`no errors on the page${errors.length ? `: ${errors[0]}` : ''}`, !errors.length);
} finally { await browser.close(); }
process.exit(bad ? 1 : 0);
