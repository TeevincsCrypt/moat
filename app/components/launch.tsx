'use client';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { concat, encodeDeployData, formatEther, getAddress, getContractAddress, isAddress, zeroAddress, zeroHash, type Address, type Hex } from 'viem';
import { useAccount } from 'wagmi';
import { FACTORY, IS_LOCAL, V2_FACTORY, V3_FACTORY, V4_MANAGER, WOKB, client, xlayer } from '@/lib/chain';
import { walletOnXLayer } from '@/lib/actions';
import { Plain } from '@/lib/errors';
import { okb } from '@/lib/format';
import { factoryAbi, vaultAbi } from '@/lib/generated';
import { useReady, useTask, useWallet } from '@/lib/use';
import { Addr, Connect, Copy, Problem, Tx } from './ui';

// Puts Moat's contracts on X Layer from the wallet connected here. Used once, by the team.
const FEE_BPS = 25n, NOTE = 'moat-launch';
// The usual public deployer: a contract with no owner that anyone can call. The launch is then an ordinary transaction,
// which every wallet can send, and where the contracts will be is known before sending.
const DEPLOYER: Address = '0x4e59b44847b379578588920cA78FbF26c0B4956C';

async function plan(feeTo: Address) {
  const { factoryCode } = await import('@/lib/generated-launch');
  const code = encodeDeployData({ abi: factoryAbi, bytecode: factoryCode, args: [WOKB, V2_FACTORY, V3_FACTORY, V4_MANAGER, feeTo, FEE_BPS] });
  return { data: concat([zeroHash, code]), factory: getContractAddress({ opcode: 'CREATE2', from: DEPLOYER, salt: zeroHash, bytecode: code }) };
}

const exists = async (a: Address) => { const code = await client.getCode({ address: a }); return !!code && code !== '0x'; };

/** Reads the settings back from the chain, so the page reports what is there and not what was asked for. */
async function look(factory: Address) {
  if (!(await exists(factory))) return null;
  const vault = await client.readContract({ address: factory, abi: factoryAbi, functionName: 'implementation' });
  const [feeTo, feeBps] = await Promise.all([client.readContract({ address: vault, abi: vaultAbi, functionName: 'feeTo' }), client.readContract({ address: vault, abi: vaultAbi, functionName: 'feeBps' })]);
  return { factory, vault, feeTo, feeBps };
}

/** Did it land? Wallets sometimes report an error for something they did send. */
async function landed(factory: Address, tries: number) {
  for (let i = 0; i < tries; i++) { if (await exists(factory).catch(() => false)) return true; await new Promise((r) => setTimeout(r, 1500)); }
  return false;
}

export function LaunchScreen() {
  const ready = useReady();
  const { address } = useAccount();
  const wallet = useWallet();
  const { busy, error, run } = useTask();
  const [text, setText] = useState(''), [sure, setSure] = useState(false), [sent, setSent] = useState<Hex | null>(null);
  const typed = text.trim();
  const feeTo = isAddress(typed) && getAddress(typed) !== zeroAddress ? getAddress(typed) : null;
  const there = useQuery({ queryKey: ['launched', feeTo], enabled: ready, queryFn: async () => {
    const noted = localStorage.getItem(NOTE), planned = feeTo && (await plan(feeTo)).factory;
    for (const a of [noted, planned]) if (a && isAddress(a)) { const found = await look(a); if (found) return found; }
    return null;
  } });
  const cost = useQuery({ queryKey: ['launch', address, feeTo], enabled: !!address && !!feeTo && !there.data, refetchInterval: 20_000, queryFn: async () => {
    const { data, factory } = await plan(feeTo!);
    const [gas, price, balance, contract] = await Promise.all([client.estimateGas({ account: address!, to: DEPLOYER, data }), client.getGasPrice(), client.getBalance({ address: address! }), exists(feeTo!)]);
    return { gas, fee: gas * price, balance, contract, factory };
  } });
  const short = cost.data && cost.data.balance < cost.data.fee * 2n;

  const launch = () => run('launch', async () => {
    if (!feeTo || !cost.data) return;
    const { wallet: w, account } = await walletOnXLayer(wallet);
    if (account.address !== address) throw new Plain('Your wallet switched to another account. Check it and try again.');
    const { data, factory } = await plan(feeTo);
    localStorage.setItem(NOTE, factory); // so that closing the page loses nothing
    let tx: Hex;
    try { tx = await w.sendTransaction({ account, chain: xlayer, to: DEPLOYER, data, gas: (cost.data.gas * 12n) / 10n }); }
    catch (e) { if (await landed(factory, 5)) { await there.refetch(); return; } throw e; }
    setSent(tx);
    if (!(await landed(factory, 60))) throw new Plain('Your wallet sent it, but X Layer has not confirmed it. Open the transaction below to see what happened.');
    await there.refetch();
  });

  if (!ready) return <main aria-busy="true"><p className="soft">Loading…</p></main>;
  if (FACTORY && !IS_LOCAL) return <main><h1>Moat is live</h1><p>Its contracts are already on X Layer: <Addr a={FACTORY} /></p></main>;
  if (there.data) return (
    <main>
      <h1>Moat is on X Layer</h1>
      <section className="card key"><h2>Send this address to Claude</h2><p className="mono">{there.data.factory}</p><Copy text={there.data.factory} label="Copy address" /></section>
      <section className="card"><h2>Read back from X Layer</h2><dl><dt>Vault code</dt><dd><Addr a={there.data.vault} /></dd><dt>Trade fee</dt><dd>{Number(there.data.feeBps) / 100}%</dd><dt>Fees go to</dt><dd><Addr a={there.data.feeTo} /></dd></dl>{sent && <p><Tx hash={sent} /></p>}</section>
    </main>
  );
  return (
    <main>
      <div className="stack"><h1>Launch Moat on X Layer</h1><p>For the Moat team, once. This puts the contracts on mainnet from your wallet. They can’t be changed or switched off afterwards, by anyone.</p></div>
      <section className="card"><h2>1. Your wallet</h2><Connect why="It only pays the network fee. It gets no special powers over Moat." /></section>
      <section className="card fast"><h2>2. Where trade fees go</h2>
        <label>Address for the 0.25% fee<span className="hint">Use a wallet you control, not an exchange deposit address. Fees arrive as wrapped OKB (WOKB), which an exchange may not credit.</span><input className="mono" placeholder="0x…" autoComplete="off" spellCheck={false} value={text} onChange={(e) => { setText(e.target.value); setSure(false); }} /></label>
        {address && typed.toLowerCase() !== address.toLowerCase() && <button type="button" className="plain chip" onClick={() => { setText(address); setSure(false); }}>Use the connected wallet</button>}
        {typed && !feeTo && <p className="note bad">That is not a complete, correct address.</p>}
        {cost.data?.contract && <p className="note warn">This address is a contract. Only use it if you are sure it can move wrapped OKB.</p>}
        {feeTo && <><p className="mono">{feeTo}</p><label className="check"><input type="checkbox" checked={sure} onChange={(e) => setSure(e.target.checked)} />I control this address on X Layer, and I know it can never be changed.</label></>}
      </section>
      <section className="card"><h2>3. Launch</h2>
        <dl><dt>Network fee, about</dt><dd>{cost.data ? `${Number(formatEther(cost.data.fee)).toFixed(6)} OKB` : '…'}</dd><dt>Your wallet holds</dt><dd>{cost.data ? okb(cost.data.balance) : '…'}</dd></dl>
        {short && <p className="note bad">This wallet needs a little more OKB on X Layer.</p>}
        <Problem text={error ?? (cost.error ? 'The test run did not work, so nothing can be sent. Tell Claude.' : null)} />
        <button className="fastb full" disabled={!!busy || !cost.data || !!short || !sure || !feeTo || !address} onClick={() => void launch()}>{sent && busy ? 'Waiting for X Layer…' : busy ? 'Confirm in your wallet…' : 'Launch on mainnet'}</button>
        {sent && <p><Tx hash={sent} /></p>}
        <p className="soft small">Your wallet should show 0 OKB sent to <Addr a={DEPLOYER} />, the public contract that deploys contracts, plus the network fee. If it shows anything else, cancel.</p>
        {cost.data && <p className="soft small">Moat’s address will be <span className="mono">{cost.data.factory}</span></p>}
      </section>
    </main>
  );
}
