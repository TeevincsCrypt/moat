// A phone-size browser with a stand-in wallet, which passes everything to the local chain's unlocked test account.
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
export const WALLET = '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266';
export async function openApp(chain) {
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce', permissions: ['clipboard-read', 'clipboard-write'] });
  const page = await context.newPage();
  page.setDefaultTimeout(15_000);
  const problems = [];
  page.on('pageerror', (e) => problems.push(`page error: ${e.message}`));
  page.on('console', (m) => ['error', 'warning'].includes(m.type()) && problems.push(m.text().slice(0, 700)));
    await context.exposeFunction('localRpc', (method, params) => chain.request({ method, params }).then((result) => ({ result }), (e) => ({ error: e.message })));
  await context.addInitScript((wallet) => {
    const provider = { on() {}, removeListener() {}, request: async ({ method, params }) => {
      if (method === 'eth_requestAccounts') { localStorage.setItem('testwallet', '1'); return [wallet]; }
      if (method === 'eth_accounts') return localStorage.getItem('testwallet') ? [wallet] : [];
      // Like a real one: slow, set to another network, and it has never heard of X Layer.
      await new Promise((r) => setTimeout(r, 150));
      if (method === 'eth_chainId') return localStorage.getItem('testchain') ?? '0x1';
      if (method === 'wallet_addEthereumChain') { if (params[0].chainId !== '0xc4') throw new Error('wrong network'); localStorage.setItem('testadded', '1'); return null; }
      if (method === 'wallet_switchEthereumChain') { if (!localStorage.getItem('testadded')) throw Object.assign(new Error('Unrecognized chain ID'), { code: 4902 }); localStorage.setItem('testchain', params[0].chainId); return null; }
      if (method === 'eth_sendTransaction' && localStorage.getItem('testfail')) throw Object.assign(new Error(localStorage.getItem('testfail')), { code: -32603 });
      if (method === 'eth_sendTransaction' && localStorage.getItem('testchain') !== '0xc4') throw new Error('sent on the wrong network');
      if (method.startsWith('wallet_')) return null;
      const r = await window.localRpc(method, params ?? []); if (r.error) throw new Error(r.error); return r.result;
    } };
    const announce = () => dispatchEvent(new CustomEvent('eip6963:announceProvider', { detail: Object.freeze({ info: { uuid: 'e2e00000-0000-4000-8000-000000000000', name: 'Test wallet', icon: 'data:image/svg+xml,<svg/>', rdns: 'app.test' }, provider }) }));
    addEventListener('eip6963:requestProvider', announce); announce();
  }, WALLET);
  await context.route('https://api.geckoterminal.com/**', (r) => r.abort()); // charts are down: trading must not care
  return { browser, context, page, problems };
}
