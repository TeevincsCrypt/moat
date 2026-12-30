// Walks through the whole app in a real browser at phone size, against the local copy of X Layer.
// Needs: npm run local:chain, node tools/local.mjs, and `npm run dev` in app/. Screenshots go to the folder given.
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { createPublicClient, formatEther, http, parseAbi } from 'viem';
const { chromium } = createRequire(import.meta.url)('playwright');
const out = process.argv[2] ?? 'shots'; mkdirSync(out, { recursive: true });
const APP = 'http://localhost:3000', RPC = 'http://127.0.0.1:8545', WALLET = '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266';
const chain = createPublicClient({ transport: http(RPC, { timeout: 60_000 }) });
const rpc = (method, params = []) => chain.request({ method, params });
const okbOf = (address) => chain.getBalance({ address });
const start = Date.now();
const say = (t) => console.log(`${((Date.now() - start) / 1000).toFixed(0).padStart(3)}s ✓ ${t}`);

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce', permissions: ['clipboard-read', 'clipboard-write'] });
const page = await context.newPage();
page.setDefaultTimeout(15_000);
const problems = [];
page.on('pageerror', (e) => problems.push(`page error: ${e.message}`));
page.on('console', (m) => ['error', 'warning'].includes(m.type()) && problems.push(m.text().slice(0, 700)));
// A stand-in for a browser wallet, which passes everything to the local chain's unlocked test account.
await context.exposeFunction('localRpc', (method, params) => rpc(method, params).then((result) => ({ result }), (e) => ({ error: e.message })));
await context.addInitScript((wallet) => {
  const provider = { on() {}, removeListener() {}, request: async ({ method, params }) => {
    if (method === 'eth_requestAccounts') { localStorage.setItem('testwallet', '1'); return [wallet]; }
    if (method === 'eth_accounts') return localStorage.getItem('testwallet') ? [wallet] : [];
    if (method.startsWith('wallet_')) return null;
    const r = await window.localRpc(method, params ?? []); if (r.error) throw new Error(r.error); return r.result;
  } };
  const announce = () => dispatchEvent(new CustomEvent('eip6963:announceProvider', { detail: Object.freeze({ info: { uuid: 'e2e00000-0000-4000-8000-000000000000', name: 'Test wallet', icon: 'data:image/svg+xml,<svg/>', rdns: 'app.test' }, provider }) }));
  addEventListener('eip6963:requestProvider', announce); announce();
}, WALLET);

const shot = (name) => page.screenshot({ path: `${out}/${name}.png`, fullPage: true });
const click = (name, o = {}) => page.getByRole('button', { name, ...o }).first().click({ timeout: 50_000 });
const see = (text) => page.getByText(text).first().waitFor({ timeout: 25_000 }); // a local copy is slow the first time it meets a pool
const go = async (path) => { await page.goto(APP + path); };
const PASSWORD = 'correct horse 9';
const words = async () => {
  const list = await page.locator('.words li').allTextContents();
  await click('I wrote them down');
  for (const label of await page.locator('label').allTextContents()) { const n = Number(label.match(/Word (\d+)/)?.[1]); if (n) await page.getByLabel(`Word ${n}`, { exact: true }).fill(list[n - 1]); }
  await click('Check words');
  return list.join(' ');
};
const unlock = async (button, scope = page) => { await scope.getByLabel('Password').last().fill(PASSWORD); await scope.getByRole('button', { name: button }).click(); };

const snapshot = await rpc('evm_snapshot');
try {
  await go('/open/');
  await click('Connect Test wallet'); await see('Step 2 of 4'); await shot('open-2-words');
  const phrase = await words();
  await page.getByLabel('Password for this device').fill(PASSWORD); await page.getByLabel('Same password again').fill(PASSWORD); await click('Continue');
  await page.getByLabel('First deposit').fill('1'); await page.getByText('This wallet holds').waitFor(); await shot('open-4-limits');
  await click('Open the vault'); await page.waitForURL('**/vault/'); await see('OKB in the vault'); await see('Make your first trade');
  const saved = () => page.evaluate(() => JSON.parse(Object.entries(localStorage).find(([k]) => k.startsWith('moat:'))[1]));
  const { vault, tradingKey, box } = await saved();
  if (JSON.stringify(await saved()).includes(phrase.split(' ').slice(0, 3).join(' '))) throw new Error('the phrase was stored');
  if (!box.data) throw new Error('no encrypted key');
  say(`opened ${vault}`);

  // buy and sell on v3
  await go('/trade/'); await click('USDC'); await page.locator('input.big').fill('0.05'); await see('Uniswap v3');
  await shot('trade-buy'); await click('Buy USDC'); await see('Bought'); await shot('trade-done'); say(await page.getByText(/^Bought/).first().textContent());
  await page.locator('.seg').getByRole('button', { name: 'Sell' }).click(); await click('50%'); await click('Sell USDC'); await see(/^Sold/); say(await page.getByText(/^Sold/).first().textContent());
  // a memecoin on v2
  await go('/trade/'); await page.getByLabel('Token address').fill('0xe5AA3e35E30a48A08c6B213FcBbbf94B17dBF204'); await see('PQI');
  await page.locator('input.big').fill('0.05'); await click('Buy PQI'); await see(/^Bought/); say(await page.getByText(/^Bought/).first().textContent());
  // above the limits: the vault key steps in
  await page.locator('input.big').fill('0.3'); await see('This is above your limits'); await shot('trade-over-limit'); await unlock('Buy PQI'); await see(/^Bought/); say('traded above the limits with the vault key');
  await go('/vault/'); await see('PQI'); await page.waitForTimeout(3500); await shot('vault'); say('vault shows balances');

  // wrong password, then a withdrawal, then a token withdrawal
  await go('/withdraw/'); await see('Vault holds'); await page.locator('input.big').fill('0.1');
  await page.getByLabel('Password').fill('not the password'); await click('Withdraw OKB'); await see('That password is not right'); say('wrong password refused');
  const before = await okbOf(WALLET); await unlock('Withdraw OKB'); await see('Sent 0.1 OKB'); await shot('withdraw');
  if ((await okbOf(WALLET)) - before !== 10n ** 17n) throw new Error('the withdrawal did not arrive exactly'); say('0.1 OKB arrived');

  // limits, freeze, new trading key, backup key
  await go('/safety/'); await see('Freeze trading'); await shot('safety');
  const card = (t) => page.locator('section.card', { has: page.getByRole('heading', { name: t }) });
  await card('Limits and renewal').getByRole('button').first().click(); await page.getByLabel('Daily limit').fill('0.5'); await unlock('Save and renew for 30 days'); await see('Limits changed'); await see('0.5 OKB a day'); say('limits changed');
  await click('Freeze trading now'); await see('Trading is frozen'); say('frozen without a wallet pop-up');
  await go('/safety/'); await card('Create a new trading key').getByRole('button').first().click(); await unlock('Create new trading key'); await see('New trading key is on');
  const next = await saved(); if (next.tradingKey === tradingKey) throw new Error('same trading key'); say('new trading key');
  await card('Add a backup key').getByRole('button').first().click(); const backup = await words(); await unlock('Set the backup key'); await see('Backup key set'); say('backup key set');
  await card('Replace the vault key').getByRole('button').first().click(); const phrase2 = await words(); await unlock('Switch to the new vault key'); await see('Your new vault key is active'); say('vault key replaced');
  await go('/trade/'); await click('USDC'); await page.locator('input.big').fill('0.01'); await click('Buy USDC'); await see(/^Bought/); say('new trading key trades');

  // another device: wrong words, then the new ones
  await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('moat:')).forEach((k) => localStorage.removeItem(k)));
  await go('/restore/'); if (await page.getByRole('button', { name: 'Connect Test wallet' }).isVisible().catch(() => false)) await click('Connect Test wallet');
  await page.locator('textarea').fill(phrase); await click('Continue'); await see('Those words do not belong'); say('old words refused');
  await page.locator('textarea').fill(phrase2); await click('Continue'); await see('The words match');
  await page.getByLabel('Password for this device').fill(PASSWORD); await page.getByLabel('Same password again').fill(PASSWORD); await click('Restore on this device'); await page.waitForURL('**/vault/'); await see('OKB in the vault'); say('restored on another device');

  // recovery with the backup key
  await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('moat:')).forEach((k) => localStorage.removeItem(k)));
  await go('/restore/'); await page.locator('textarea').fill(backup); await click('Continue'); await see('Recover with your backup key'); await click('Start the two-day wait'); await see('The wait ends'); say('recovery started');
  await rpc('evm_increaseTime', ['0x2a301']); await rpc('evm_mine');
  await page.clock.install({ time: Date.now() + 2 * 86400_000 + 5000 });
  await go('/restore/'); await page.locator('textarea').fill(backup); await click('Continue'); await see('The wait is over'); await click('Finish the recovery'); await see('The words match');
  await page.getByLabel('Password for this device').fill(PASSWORD); await page.getByLabel('Same password again').fill(PASSWORD); await click('Restore on this device'); await page.waitForURL('**/vault/'); await see('OKB in the vault'); say('recovered with the backup key after two days');
  await go('/withdraw/'); await see('Vault holds'); await click('All'); await unlock('Withdraw OKB'); await see('Sent all your OKB'); say('withdrew everything');
  const wokb = await chain.readContract({ address: '0xe538905cf8410324e03A5A23C1c177a474D59b2b', abi: parseAbi(['function balanceOf(address) view returns (uint256)']), functionName: 'balanceOf', args: [vault] });
  if (wokb + (await okbOf(vault)) !== 0n) throw new Error(`left behind: ${formatEther(wokb)}`);
  await go('/stats/'); await see('vaults opened'); await shot('stats'); say('stats');
} catch (e) {
  await shot('failed'); console.log('✗', e.message.split('\n').slice(0, 6).join('\n')); console.log((await page.locator('main').innerText()).slice(0, 900)); process.exitCode = 1;
} finally {
  if (problems.length) console.log('browser said:\n' + [...new Set(problems)].slice(-6).join('\n'));
  await browser.close();
  await rpc('evm_revert', [snapshot]);
}
