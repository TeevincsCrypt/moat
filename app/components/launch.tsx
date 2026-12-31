'use client';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { encodeDeployData, formatEther, getAddress, isAddress, zeroAddress, type Address, type Hex } from 'viem';
import { useAccount } from 'wagmi';
import { FACTORY, IS_LOCAL, V2_FACTORY, V3_FACTORY, V4_MANAGER, WOKB, client, xlayer } from '@/lib/chain';
import { walletOnXLayer } from '@/lib/actions';
import { Plain } from '@/lib/errors';
import { okb } from '@/lib/format';
import { factoryAbi, vaultAbi } from '@/lib/generated';
import { useReady, useTask, useWallet } from '@/lib/use';
import { Addr, Connect, Copy, Problem, Tx } from './ui';

// Puts Moat's contracts on X Layer from the wallet connected here. Used once, by the team.
const FEE_BPS = 25n, NOTE = 'moat-launch-tx';

async function deployData(feeTo: Address) {
  const { factoryCode } = await import('@/lib/generated-launch');
  return encodeDeployData({ abi: factoryAbi, bytecode: factoryCode, args: [WOKB, V2_FACTORY, V3_FACTORY, V4_MANAGER, feeTo, FEE_BPS] });
}

/** Reads the settings back from the chain, so the page reports what is there and not what was asked for. */
async function check(hash: Hex) {
  const receipt = await client.waitForTransactionReceipt({ hash, timeout: 120_000 });
  if (receipt.status !== 'success' || !receipt.contractAddress) throw new Plain('X Layer included the transaction but it failed. Nothing was launched, and it can be tried again.');
  const factory = getAddress(receipt.contractAddress);
  const vault = await client.readContract({ address: factory, abi: factoryAbi, functionName: 'implementation' });
  const [feeTo, feeBps] = await Promise.all([client.readContract({ address: vault, abi: vaultAbi, functionName: 'feeTo' }), client.readContract({ address: vault, abi: vaultAbi, functionName: 'feeBps' })]);
  return { factory, vault, feeTo, feeBps, paid: receipt.gasUsed * receipt.effectiveGasPrice };
}

export function LaunchScreen() {
  const ready = useReady();
  const { address } = useAccount();
  const wallet = useWallet();
  const { busy, error, run } = useTask();
  const [text, setText] = useState(''), [sure, setSure] = useState(false), [sent, setSent] = useState<Hex | null>(null);
  const hash = sent ?? (ready ? (localStorage.getItem(NOTE) as Hex | null) : null);
  const typed = text.trim();
  const feeTo = isAddress(typed) && getAddress(typed) !== zeroAddress ? getAddress(typed) : null;
  const cost = useQuery({ queryKey: ['launch', address, feeTo], enabled: !!address && !!feeTo && !hash, refetchInterval: 20_000, queryFn: async () => {
    const [gas, price, balance, code] = await Promise.all([deployData(feeTo!).then((data) => client.estimateGas({ account: address!, data })), client.getGasPrice(), client.getBalance({ address: address! }), client.getCode({ address: feeTo! })]);
    return { gas, fee: gas * price, balance, contract: !!code && code !== '0x' };
  } });
  const done = useQuery({ queryKey: ['launched', hash], enabled: !!hash, queryFn: () => check(hash!), retry: 5 });
  const short = cost.data && cost.data.balance < cost.data.fee * 2n;

  const launch = () => run('launch', async () => {
    if (!feeTo || !cost.data) return;
    const { wallet: ready, account } = await walletOnXLayer(wallet);
    if (account.address !== address) throw new Plain('Your wallet switched to another account. Check it and try again.');
    const tx = await ready.sendTransaction({ account, chain: xlayer, data: await deployData(feeTo), gas: (cost.data.gas * 12n) / 10n });
    localStorage.setItem(NOTE, tx); // so that closing the page loses nothing, and it cannot be launched twice by accident
    setSent(tx);
  });

  if (!ready) return <main aria-busy="true"><p className="soft">Loading…</p></main>;
  if (FACTORY && !IS_LOCAL) return <main><h1>Moat is live</h1><p>Its contracts are already on X Layer: <Addr a={FACTORY} /></p></main>;
  if (hash) return (
    <main>
      <h1>{done.data ? 'Moat is on X Layer' : done.error ? 'Launch not confirmed' : 'Launching…'}</h1>
      {!done.data && !done.error && <p>Waiting for X Layer to confirm. <Tx hash={hash} /></p>}
      {done.error && <><Problem text={done.error instanceof Plain ? done.error.message : 'Could not confirm the transaction yet. Look at it on OKLink before you do anything else.'} /><p><Tx hash={hash} /></p>
        <div className="chips"><button onClick={() => void done.refetch()}>Check again</button>{done.error instanceof Plain && <button className="plain" onClick={() => { localStorage.removeItem(NOTE); setSent(null); location.reload(); }}>Start over</button>}</div></>}
      {done.data && <>
        <section className="card key"><h2>Send this address to Claude</h2><p className="mono">{done.data.factory}</p><Copy text={done.data.factory} label="Copy address" /></section>
        <section className="card"><h2>Read back from X Layer</h2><dl><dt>Vault code</dt><dd><Addr a={done.data.vault} /></dd><dt>Trade fee</dt><dd>{Number(done.data.feeBps) / 100}%</dd><dt>Fees go to</dt><dd><Addr a={done.data.feeTo} /></dd><dt>Network fee paid</dt><dd>{Number(formatEther(done.data.paid)).toFixed(6)} OKB</dd></dl><p><Tx hash={hash} /></p></section>
      </>}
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
        <button className="fastb full" disabled={!!busy || !cost.data || !!short || !sure || !feeTo || !address} onClick={() => void launch()}>{busy ? 'Confirm in your wallet…' : 'Launch on mainnet'}</button>
        <p className="soft small">Your wallet shows a “contract creation” or “contract deployment” with 0 OKB sent, plus the network fee. If it shows anything else, cancel.</p>
      </section>
    </main>
  );
}
