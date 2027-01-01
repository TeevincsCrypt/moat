'use client';
import { useState, type ReactNode } from 'react';
import { encodeAbiParameters, formatEther, parseEther, zeroAddress, zeroHash } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { useAccount } from 'wagmi';
import { TRADER_GAS, act, canPay, sendFromTradingKey, sendFromWallet, withKey } from '@/lib/actions';
import { chainNow } from '@/lib/chain';
import { Plain } from '@/lib/errors';
import { okb, parse } from '@/lib/format';
import { vaultAbi } from '@/lib/generated';
import { Action, encodeRotation, encodeTrader, encodeWithdraw, lock, openKey, seedOf } from '@/lib/keys';
import { patch, save, type Saved } from '@/lib/store';
import { useTask, useVault, type VaultState, useWallet } from '@/lib/use';
import { Connect, NeedVault, NewPhrase, Password, Problem, useStay } from './ui';

export const SafetyScreen = () => <NeedVault>{(s) => <Safety saved={s} />}</NeedVault>;

type Panel = 'limits' | 'trader' | 'backup' | 'rotate' | 'forget' | null;

function Safety({ saved }: { saved: Saved }) {
  const { data: state } = useVault(saved.vault);
  const [open, setOpen] = useState<Panel>(() => (location.hash === '#backup' ? 'backup' : null)), [said, setSaid] = useState<string | null>(null);
  const { busy, error, run, setError } = useTask();
  const wallet = useWallet(), { address } = useAccount();
  if (!state) return <main><h1>Safety</h1><p className="soft">Reading X Layer…</p></main>;
  const mine = privateKeyToAccount(saved.tradingKey).address;
  const off = state.trader.key === zeroAddress, current = state.trader.key === mine;
  const show = (p: Panel) => { setOpen(open === p ? null : p); setSaid(null); setError(null); };
  const finish = (text: string) => { setSaid(text); setOpen(null); };

  const freeze = () => run('freeze', async () => {
    setSaid(null);
    const call = { address: saved.vault, functionName: 'freeze' as const };
    if (current && (await canPay(mine, 60_000n))) await sendFromTradingKey(saved.tradingKey, call);
    else if (address?.toLowerCase() === state.owner.toLowerCase()) await sendFromWallet(wallet, { ...call, abi: vaultAbi });
    else throw new Plain('Connect the wallet that opened this vault to freeze it.');
    finish('Trading is frozen. Withdrawals still work.');
  });

  const setTrader = (password: string, perTrade: bigint, dailyLimit: bigint, replace: boolean) => run('trader', async () => {
    const tradingKey = replace ? generatePrivateKey() : saved.tradingKey;
    const key = privateKeyToAccount(tradingKey).address;
    const trader = { key, expiry: (await chainNow()) + 30n * 86_400n, perTrade, dailyLimit };
    await withKey(saved, password, async (k) => {
      await act(saved.vault, k, Action.SetTrader, encodeTrader(trader), { tradingKey: saved.tradingKey, wallet });
      if (!replace) return;
      patch({ tradingKey });
      // The new key needs its own OKB for network fees. The vault pays, and the old key or the wallet carries the request.
      if (state.okb > TRADER_GAS) await act(saved.vault, k, Action.Withdraw, encodeWithdraw(zeroAddress, key, TRADER_GAS), { tradingKey: saved.tradingKey, wallet });
    });
    finish(replace ? 'New trading key is on. The old one no longer works.' : 'Limits changed, and the trading key is good for another 30 days.');
  });

  const setBackup = (password: string, hash: `0x${string}`) => run('backup', async () => {
    await withKey(saved, password, (k) => act(saved.vault, k, Action.SetBackup, encodeAbiParameters([{ type: 'bytes32' }], [hash]), { tradingKey: saved.tradingKey, wallet }));
    finish(hash === zeroHash ? 'Backup key removed.' : 'Backup key set. Keep its words somewhere apart from your main ones.');
  });

  const rotate = (password: string, phrase: string) => run('rotate', async () => {
    const box = await lock(seedOf(phrase), password);
    const next = openKey(seedOf(phrase));
    try { await withKey(saved, password, (k) => act(saved.vault, k, Action.RotateKey, (nonce) => encodeRotation(saved.vault, nonce, next), { tradingKey: saved.tradingKey, wallet })); } finally { next.wipe(); }
    patch({ box });
    finish('Your new vault key is active. The old 24 words no longer open this vault.');
  });

  const Item = ({ id, title, text, children }: { id: Panel; title: string; text: string; children: ReactNode }) => (
    <section className="card"><div className="row"><h3>{title}</h3><button className="plain chip" aria-expanded={open === id} onClick={() => show(id)}>{open === id ? 'Close' : 'Open'}</button></div><p className="soft">{text}</p>{open === id && <>{children}<Problem text={error} /></>}</section>
  );
  return (
    <main>
      <h1>Safety</h1>
      {said && <p className="note good" role="status">{said}</p>}
      {state.recoveryReadyAt !== 0n && <section className="card"><h2>A recovery is running</h2><p>The backup key can take over this vault from {new Date(Number(state.recoveryReadyAt) * 1000).toLocaleString()}. If you did not start it, stop it now. This also removes the backup key.</p><Password button="Stop it and remove the backup key" className="stop" busy={!!busy} onDone={(p) => void setBackup(p, zeroHash)} /><Problem text={error} /></section>}
      <section className="card">
        <h2>{off ? 'Trading is frozen' : 'Freeze trading'}</h2>
        <p>{off ? 'No key can trade. Turn trading back on by creating a new trading key below.' : 'Switches the trading key off at once. Use it if you think the key has leaked. Withdrawals keep working.'}</p>
        {!off && <button className="stop" disabled={!!busy} onClick={() => void freeze()}>{busy === 'freeze' ? 'Freezing…' : 'Freeze trading now'}</button>}
        {!off && !current && <Connect why="This device’s trading key is not the active one, so freezing needs the wallet that opened the vault." />}
        {open === null && <Problem text={error} />}
      </section>
      {current && Item({ id: 'limits', title: 'Limits and renewal', text: `Now ${okb(state.trader.perTrade)} per trade and ${okb(state.trader.dailyLimit)} a day, until ${new Date(Number(state.trader.expiry) * 1000).toLocaleDateString()}.`, children: <Limits state={state} busy={!!busy} button="Save and renew for 30 days" onDone={(p, a, b) => void setTrader(p, a, b, false)} /> })}
      {Item({ id: 'trader', title: off || !current ? 'Create a new trading key' : 'Replace the trading key', text: 'Makes a fresh key in this browser and switches off the old one. The vault gives it a little OKB for network fees.', children: <Limits state={state} busy={!!busy} button="Create new trading key" onDone={(p, a, b) => void setTrader(p, a, b, true)} /> })}
      {Item({ id: 'backup', title: state.backupKeyHash === zeroHash ? 'Add a backup key' : 'Replace the backup key', text: state.backupKeyHash === zeroHash ? 'A second set of 24 words that can take over after a two-day wait, if you lose the first. Recommended.' : 'A backup key is set. It can take over after a two-day wait unless you use your vault key.', children: <PhraseThenPassword what="your backup key" button="Set the backup key" busy={!!busy} onDone={(p, phrase) => { const k = openKey(seedOf(phrase)); const h = k.hash; k.wipe(); void setBackup(p, h); }} /> })}
      {Item({ id: 'rotate', title: 'Replace the vault key', text: 'Use this if someone may have seen your 24 words. You get new words, and the old ones stop working.', children: <PhraseThenPassword what="your new vault key. They start working once you finish this step" button="Switch to the new vault key" busy={!!busy} onDone={(p, phrase) => void rotate(p, phrase)} /> })}
      {Item({ id: 'forget', title: 'Remove from this device', text: 'Deletes the keys kept in this browser. The vault stays on X Layer, and your 24 words bring it back.', children: <Forget /> })}
    </main>
  );
}

function Limits({ state, busy, button, onDone }: { state: VaultState; busy: boolean; button: string; onDone: (password: string, perTrade: bigint, daily: bigint) => void }) {
  const [per, setPer] = useState(formatEther(state.trader.perTrade || parseEther('0.05'))), [day, setDay] = useState(formatEther(state.trader.dailyLimit || parseEther('0.2')));
  const a = parse(per), b = parse(day);
  return <div className="stack"><label>Daily limit, in OKB<input inputMode="decimal" value={day} onChange={(e) => setDay(e.target.value)} /></label><label>Limit for one trade, in OKB<input inputMode="decimal" value={per} onChange={(e) => setPer(e.target.value)} /></label>
    {a !== null && b !== null && a > b && <p className="note">One trade can’t be larger than the daily limit.</p>}
    <Password button={button} busy={busy} disabled={!a || !b || a > b} onDone={(p) => onDone(p, a!, b!)} /></div>;
}

function PhraseThenPassword({ what, button, busy, onDone }: { what: string; button: string; busy: boolean; onDone: (password: string, phrase: string) => void }) {
  const [phrase, setPhrase] = useState<string | null>(null);
  useStay(!!phrase);
  return phrase ? <Password button={button} busy={busy} onDone={(p) => onDone(p, phrase)} /> : <NewPhrase what={what} onDone={setPhrase} />;
}

function Forget() {
  const [sure, setSure] = useState(false);
  return <div className="stack"><label className="check"><input type="checkbox" checked={sure} onChange={(e) => setSure(e.target.checked)} />I have my 24 words on paper. Without them the vault is lost for good.</label><button className="stop" disabled={!sure} onClick={() => save(null)}>Remove from this device</button></div>;
}
