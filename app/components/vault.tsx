'use client';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { zeroAddress, zeroHash } from 'viem';
import { useAccount } from 'wagmi';
import { LOW_GAS, TRADER_GAS, sendOkb } from '@/lib/actions';
import { privateKeyToAccount } from 'viem/accounts';
import { amount, okb, parse } from '@/lib/format';
import { findPools, quote } from '@/lib/pools';
import type { Saved } from '@/lib/store';
import { useGas, useHoldings, useTask, useVault, type VaultState, useWallet } from '@/lib/use';
import { Addr, Connect, Copy, Gauge, NeedVault, Problem, Tx } from './ui';

export const VaultScreen = () => <NeedVault>{(s) => <Mine saved={s} />}</NeedVault>;

type Holding = NonNullable<ReturnType<typeof useHoldings>['data']>[number];
function Row({ h, vault, state }: { h: Holding; vault: Saved['vault']; state: VaultState }) {
  const worth = useQuery({ queryKey: ['worth', h.address, h.balance.toString()], refetchInterval: 60_000, staleTime: 30_000,
    queryFn: async () => quote(vault, state.implementation, await findPools(h.address), false, h.address, h.balance, false) });
  return (
    <tr><td><Link href={`/trade/?token=${h.address}`}>{h.symbol}</Link><br /><span className="soft small">{amount(h.balance, h.decimals)}</span></td>
      <td className="n">{h.cost ? amount(h.cost) : '–'}</td><td className="n">{worth.isPending ? '…' : worth.error ? 'unknown' : worth.data ? amount(worth.data.out) : 'can’t sell'}</td></tr>
  );
}

function Mine({ saved }: { saved: Saved }) {
  const { data: state, error } = useVault(saved.vault);
  const holdings = useHoldings(saved.vault, state?.tokenCount);
  const gas = useGas(saved);
  const { address } = useAccount();
  const wallet = useWallet();
  const [text, setText] = useState('0.1'), [adding, setAdding] = useState(false), [sent, setSent] = useState<string | null>(null);
  const task = useTask();
  if (!state) return <main><h1>Your vault</h1>{error ? <Problem text="Could not read your vault from X Layer. It may still be opening. This page keeps trying." /> : <p className="soft">Reading X Layer…</p>}</main>;
  const { trader } = state;
  const off = trader.key === zeroAddress;
  const mine = privateKeyToAccount(saved.tradingKey).address;
  const days = Math.floor((Number(trader.expiry) - Date.now() / 1000) / 86400);
  const left = trader.dailyLimit ? Number((state.remaining * 10_000n) / trader.dailyLimit) / 10_000 : 0;
  const deposit = parse(text);
  const send = (to: Saved['vault'], value: bigint) => task.run('send', async () => { setSent(null); setSent((await sendOkb(wallet, to, value)).transactionHash); setAdding(false); });
  return (
    <main>
      <h1>Your vault</h1>
      {state.recoveryReadyAt !== 0n && <p className="note bad">Someone started a recovery with your backup key. If it was not you, stop it now under <Link href="/safety/">Safety</Link>.</p>}
      {off ? <p className="note warn">Trading is frozen. Your money is safe and withdrawals still work. <Link href="/safety/">Turn trading back on</Link>.</p>
        : trader.key !== mine ? <p className="note warn">This device’s trading key is no longer in use. <Link href="/safety/">Create a new one</Link>.</p>
        : days < 0 ? <p className="note warn">Your trading key has expired. <Link href="/safety/">Renew it</Link>.</p>
        : days < 4 ? <p className="note">Your trading key expires in {days < 1 ? 'less than a day' : `${days} day${days === 1 ? '' : 's'}`}. <Link href="/safety/">Renew it</Link>.</p> : null}
      {state.backupKeyHash === zeroHash && <p className="note warn"><b>No backup key yet.</b> If you lose your 24 words and this browser’s data, nobody can bring this vault back. <Link href="/safety/#backup">Add a backup key</Link>.</p>}
      <div className="card key">
        <div className="row"><div><span className="soft">OKB in the vault</span><h2 style={{ fontSize: '2.8rem' }}>{amount(state.okb)}</h2></div>
          <div className="chips"><button className="plain" onClick={() => setAdding(!adding)}>Deposit</button><Link className="button" href="/withdraw/">Withdraw</Link></div></div>
        {adding && <div className="stack">
          <p>Send OKB on X Layer to your vault from any wallet, or use the one connected here.</p>
          <div className="row"><span className="mono">{saved.vault}</span><Copy text={saved.vault} label="Copy address" /></div>
          {address ? <form className="stack" onSubmit={(e) => { e.preventDefault(); if (deposit) void send(saved.vault, deposit); }}><label>Amount, in OKB<input inputMode="decimal" value={text} onChange={(e) => setText(e.target.value)} /></label><button disabled={!!task.busy || !deposit}>{task.busy ? 'Confirm in your wallet…' : 'Deposit'}</button></form> : <Connect why="Connect a wallet to deposit from here." />}
        </div>}
        <Problem text={task.error} />{sent && <p className="note good">Received. <Tx hash={sent} /></p>}
      </div>
      {!off && <Gauge left={left} limit={okb(trader.dailyLimit)}><b style={{ fontSize: 30, letterSpacing: '-0.03em', lineHeight: 1.1 }}>{amount(state.remaining)}</b></Gauge>}
      <section className="card"><div className="row"><h2>Tokens</h2><Link className="button plain chip" href="/move/">Move tokens in</Link></div>
        {!holdings.data ? <p className="soft">Reading X Layer…</p> : !holdings.data.length ? <p>Nothing yet. <Link href="/trade/">Make your first trade</Link>.</p>
          : <><table className="table"><thead><tr><th>Token</th><th className="n">Paid, OKB</th><th className="n">Sells for, OKB</th></tr></thead><tbody>{holdings.data.map((h) => <Row key={h.address} h={h} vault={saved.vault} state={state} />)}</tbody></table>
            {state.tokenCount > 50 && <p className="soft small">Showing tokens from the last 50 this vault bought.</p>}</>}
      </section>
      <section className="card"><h2>Trades from this device</h2>
        {!saved.history.length ? <p className="soft">Trades you make here show up in this list. The full record is on <a href={`https://www.oklink.com/x-layer/address/${saved.vault}`} target="_blank" rel="noreferrer">OKLink</a>.</p>
          : <table className="table"><tbody>{saved.history.slice(0, 30).map((d) => <tr key={d.hash}><td>{d.buy ? 'Bought' : 'Sold'} {amount(BigInt(d.buy ? d.amountOut : d.amountIn), d.decimals)} {d.symbol}<br /><span className="soft small">{new Date(d.at).toLocaleString()}{d.byVaultKey ? ', with the vault key' : ''}</span></td><td className="n">{okb(BigInt(d.buy ? d.amountIn : d.amountOut))}<br /><Tx hash={d.hash}><span className="small">Transaction</span></Tx></td></tr>)}</tbody></table>}
      </section>
      <section className="card"><h2>Details</h2><dl><dt>Vault</dt><dd><Addr a={saved.vault} /></dd><dt>Trading key</dt><dd>{off ? 'off' : <Addr a={trader.key} />}</dd><dt>Its OKB for network fees</dt><dd>{gas.data === undefined ? '…' : amount(gas.data)}</dd></dl>
        {gas.data !== undefined && gas.data < LOW_GAS * 4n && <><p className="note warn">The trading key is running out of OKB for network fees.</p>{address ? <button className="plain" disabled={!!task.busy} onClick={() => void send(mine, TRADER_GAS)}>Send it {okb(TRADER_GAS)} from your wallet</button> : <Connect why="Connect a wallet to top it up." />}</>}
      </section>
    </main>
  );
}
