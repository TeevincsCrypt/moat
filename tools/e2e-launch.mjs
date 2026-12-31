// Rehearses the launch page against the local copy of X Layer, then compares what it deployed with a fresh build.
import { readFileSync } from 'node:fs';
import { createPublicClient, http } from 'viem';
import { openApp } from './e2e-wallet.mjs';
const chain = createPublicClient({ transport: http('http://127.0.0.1:8545', { timeout: 60_000 }) });
const art = (n) => JSON.parse(readFileSync(new URL(`../out/${n}.sol/${n}.json`, import.meta.url)));
const FEE_TO = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8';
/** Is this the built code, apart from the settings written into it at launch? */
const sameCode = (code, a) => {
  let x = code.slice(2), y = a.deployedBytecode.object.slice(2);
  for (const spots of Object.values(a.deployedBytecode.immutableReferences)) for (const { start, length } of spots) { const cut = (s) => s.slice(0, start * 2) + '0'.repeat(length * 2) + s.slice((start + length) * 2); x = cut(x); y = cut(y); }
  return x === y;
};
const { browser, page } = await openApp(chain); let ok = true;
const snapshot = await chain.request({ method: 'evm_snapshot' });
const want = (name, yes) => { if (!yes) ok = false; console.log(yes ? '✓' : '✗', name); };
try {
  const button = page.getByRole('button', { name: 'Launch on mainnet' });
  await page.goto('http://localhost:3000/launch/'); await page.getByRole('button', { name: 'Connect Test wallet' }).click();
  const box = page.getByLabel('Address for the 0.25% fee');
  await box.fill(FEE_TO.slice(0, -1)); await page.getByText('not a complete, correct address').waitFor(); want('a cut-off address is refused', await button.isDisabled());
  await box.fill(FEE_TO.replace('dc79C8', 'dC79C8')); want('a mistyped address is refused', await page.getByText('not a complete, correct address').isVisible());
  await box.fill(FEE_TO); await page.getByText(/Your wallet holds/).waitFor(); await page.waitForTimeout(3000); want('waits for the tick box', await button.isDisabled());
  await page.getByRole('checkbox').check(); await page.screenshot({ path: `${process.argv[2] ?? 'shots'}/launch.png`, fullPage: true });
  const factory = (await page.getByText('Moat’s address will be').innerText()).match(/0x\w{40}/)[0], abi = art('VaultFactory').abi;
  // A wallet that fails must be quoted, not guessed at. The contract code in the request holds "429", which once read as "busy".
  await page.evaluate(() => localStorage.setItem('testfail', 'the wallet’s own words')); await button.click();
  await page.getByText('the wallet’s own words').waitFor({ timeout: 30_000 }); want('a wallet error is shown in its own words', !(await page.getByText('X Layer is busy').isVisible()));
  await page.evaluate(() => localStorage.removeItem('testfail'));
  await button.click(); await page.getByText('Moat is on X Layer').waitFor({ timeout: 30_000 });
  want('the page shows the right address', await page.getByText(factory).isVisible());
  const vault = await chain.readContract({ address: factory, abi, functionName: 'implementation' });
  want('the factory code matches the build', sameCode(await chain.getCode({ address: factory }), art('VaultFactory')));
  want('the vault code matches the build', sameCode(await chain.getCode({ address: vault }), art('Vault')));
  want('fees go to the chosen address', (await chain.readContract({ address: vault, abi: art('Vault').abi, functionName: 'feeTo' })) === FEE_TO);
  await page.reload(); await page.getByText('Moat is on X Layer').waitFor(); want('a reload does not offer to launch again', !(await button.isVisible()));
  await page.screenshot({ path: `${process.argv[2] ?? 'shots'}/launch-done.png`, fullPage: true });
} catch (e) { ok = false; console.log('✗', e.message.slice(0, 500), (await page.locator('main').innerText()).slice(0, 800)); } finally { await browser.close(); await chain.request({ method: 'evm_revert', params: [snapshot] }); }
process.exit(ok ? 0 : 1);
