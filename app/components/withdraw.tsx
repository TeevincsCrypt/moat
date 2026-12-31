'use client';
import { useState } from 'react';
import { formatUnits, getAddress, isAddress, maxUint256, zeroAddress } from 'viem';
import { useAccount } from 'wagmi';
import { act, withKey } from '@/lib/actions';
import { amount, parse } from '@/lib/format';
import { Action, encodeWithdraw } from '@/lib/keys';
import type { Saved } from '@/lib/store';
import { useGas, useHoldings, useTask, useVault, useWallet } from '@/lib/use';
import { LOW_GAS } from '@/lib/actions';
import { Connect, NeedVault, Password, Problem, Tx } from './ui';

export const WithdrawScreen = () => <NeedVault>{(s) => <Withdraw saved={s} />}</NeedVault>;

function Withdraw({ saved }: { saved: Saved }) {
  const { data: state } = useVault(saved.vault);
  const holdings = useHoldings(saved.vault, state?.tokenCount);
  const gas = useGas(saved);
  const wallet = useWallet(), { address } = useAccount();
  const [what, setWhat] = useState<string>(zeroAddress), [text, setText] = useState(''), [all, setAll] = useState(false), [to, setTo] = useState<string>(saved.wallet);
  const [done, setDone] = useState<{ hash: string; said: string } | null>(null);
  const { busy, error, run } = useTask();
  const token = holdings.data?.find((h) => h.address === what);
  const have = what === zeroAddress ? state?.okb : token?.balance;
  const decimals = token?.decimals ?? 18, symbol = token?.symbol ?? 'OKB';
  const value = parse(text, decimals);
  const target = isAddress(to.trim(), { strict: false }) ? getAddress(to.trim().toLowerCase()) : null;
  const self = target?.toLowerCase() === saved.vault.toLowerCase() || target === zeroAddress;
  const ok = !!have && !!value && value <= have && !!target && !self;
  const go = (password: string) => run('withdraw', async () => {
    setDone(null);
    // "All" is signed as "everything", so a trade landing just before cannot get in its way.
    const data = encodeWithdraw(getAddress(what), target!, all ? maxUint256 : value!);
    const receipt = await withKey(saved, password, (k) => act(saved.vault, k, Action.Withdraw, data, { tradingKey: saved.tradingKey, wallet }));
    setDone({ hash: receipt.transactionHash, said: `Sent ${all ? 'all your' : amount(value!, decimals)} ${symbol}.` });
    setText(''); setAll(false);
  });
  return (
    <main>
      <h1>Withdraw</h1>
      <div className="card key">
        {!!holdings.data?.length && <label>What<select value={what} onChange={(e) => { setWhat(e.target.value); setText(''); setAll(false); }}><option value={zeroAddress}>OKB</option>{holdings.data.map((h) => <option key={h.address} value={h.address}>{h.symbol}</option>)}</select></label>}
        <label>Amount, in {symbol}<input className="big" inputMode="decimal" placeholder="0" value={text} onChange={(e) => { setText(e.target.value); setAll(false); }} /></label>
        <div className="row"><span className="soft small">{have === undefined ? 'Reading X Layer…' : `Vault holds ${amount(have, decimals)} ${symbol}`}</span><button className="plain chip" disabled={!have} onClick={() => { setText(formatUnits(have!, decimals)); setAll(true); }}>All</button></div>
        {!!value && have !== undefined && value > have && <p className="note">That is more than the vault holds.</p>}
        <label>To<span className="hint">{target?.toLowerCase() === saved.wallet.toLowerCase() ? 'The wallet that opened this vault.' : 'Check this address. A withdrawal can’t be undone.'}</span><input className="mono" autoComplete="off" spellCheck={false} value={to} onChange={(e) => setTo(e.target.value)} /></label>
        {!target ? <p className="note">That is not a complete address.</p> : self && <p className="note">Choose an address outside the vault.</p>}
        {gas.data !== undefined && gas.data <= LOW_GAS && !address && <Connect why="Your trading key is out of OKB for network fees. Connect a wallet to pay for this withdrawal." />}
        <Problem text={error} />
        <Password button={`Withdraw ${symbol}`} busy={!!busy} disabled={!ok} onDone={(p) => void go(p)} />
      </div>
      {done && <p className="note good" role="status">{done.said} <Tx hash={done.hash} /></p>}
      <p className="soft">Your password unlocks the vault key on this device. It signs this one withdrawal, and X Layer checks the signature.</p>
    </main>
  );
}
