'use client';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { getAddress, isAddress, parseEther, zeroAddress } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { useAccount } from 'wagmi';
import { TRADER_GAS, act, sendFromWallet } from '@/lib/actions';
import { FACTORY, chainNow, client } from '@/lib/chain';
import { Plain } from '@/lib/errors';
import { factoryAbi, vaultAbi } from '@/lib/generated';
import { Action, codeOf, encodeTrader, encodeWithdraw, lock, openKey, recoveryDigest, seedOf } from '@/lib/keys';
import { save } from '@/lib/store';
import { readVault, useSaved, useTask, useVault, useWallet } from '@/lib/use';
import { NotLaunched } from './frame';
import { Connect, EnterPhrase, NewPassword, Problem } from './ui';

export function RestoreScreen() {
  const saved = useSaved();
  const { address } = useAccount();
  const wallet = useWallet();
  const router = useRouter();
  const [typed, setTyped] = useState(''), [phrase, setPhrase] = useState<string | null>(null), [backup, setBackup] = useState(false);
  const [other, setOther] = useState<string | null>(null);
  const { busy, error, run } = useTask();
  const who = isAddress(typed.trim(), { strict: false }) ? getAddress(typed.trim().toLowerCase()) : typed.trim() ? null : address;
  const vaultOf = useQuery({ queryKey: ['vaultOf', who], enabled: !!who && !!FACTORY, queryFn: () => client.readContract({ address: FACTORY!, abi: factoryAbi, functionName: 'vaultOf', args: [who!] }) });
  const vault = vaultOf.data && vaultOf.data !== zeroAddress ? vaultOf.data : undefined;
  const { data: state } = useVault(vault);

  const check = (p: string) => run('check', async () => {
    setOther(null);
    const key = openKey(seedOf(p)); const { hash } = key; key.wipe();
    const now = await readVault(vault!);
    if (hash === now.keyHash) { setBackup(false); setPhrase(p); } else if (hash === now.backupKeyHash) { setBackup(true); setPhrase(p); } else { setOther(codeOf(hash)); throw new Plain('Those words do not belong to this vault.'); }
  });

  const finishHere = (password: string) => run('restore', async () => {
    if (!vault || !who || !state) return;
    const box = await lock(seedOf(phrase!), password);
    const key = openKey(seedOf(phrase!));
    try {
      const tradingKey = generatePrivateKey();
      const trader = { key: privateKeyToAccount(tradingKey).address, expiry: (await chainNow()) + 30n * 86_400n, perTrade: state.trader.perTrade || parseEther('0.05'), dailyLimit: state.trader.dailyLimit || parseEther('0.2') };
      await act(vault, key, Action.SetTrader, encodeTrader(trader), { wallet });
      save({ wallet: who, vault, tradingKey, box, history: [] });
      if (state.okb > TRADER_GAS) await act(vault, key, Action.Withdraw, encodeWithdraw(zeroAddress, trader.key, TRADER_GAS), { wallet });
      router.push('/vault/');
    } finally { key.wipe(); }
  });

  const start = () => run('start', async () => {
    const key = openKey(seedOf(phrase!));
    try {
      const deadline = (await chainNow()) + 600n;
      const n = await client.readContract({ address: vault!, abi: vaultAbi, functionName: 'recoveryNonce' });
      await sendFromWallet(wallet, { address: vault!, abi: vaultAbi, functionName: 'startRecovery', args: [deadline, key.publicKey, key.sign(recoveryDigest(vault!, n, deadline))] });
    } finally { key.wipe(); }
  });
  const take = () => run('take', async () => { await sendFromWallet(wallet, { address: vault!, abi: vaultAbi, functionName: 'finishRecovery' }); setBackup(false); });

  if (saved && !busy) return <main><h1>You have a vault here</h1><p>Remove it from this device under Safety before you restore another.</p><Link className="button" href="/vault/">Go to your vault</Link></main>;
  const wait = Number(state?.recoveryReadyAt ?? 0n) * 1000;
  return (
    <main>
      <h1>Restore a vault</h1>
      <NotLaunched />
      {FACTORY && <>
        <Connect why="Any wallet can pay the network fee. The wallet that opened the vault is easiest." />
        {address && !phrase && <>
          <label>Wallet that opened the vault<span className="hint">Leave empty if it is the connected one.</span><input className="mono" placeholder={address} value={typed} onChange={(e) => setTyped(e.target.value)} /></label>
          {who && vaultOf.data === zeroAddress && <p className="note">That wallet has no vault. <Link href="/open/">Open one</Link>.</p>}
          {vault && state && <p>You need the words for the vault key with the code <b className="mono">{codeOf(state.keyHash)}</b>.</p>}
          {vault && <EnterPhrase label="Your 24 words, or your backup key’s" busy={!!busy} onDone={(p) => void check(p)} />}
        </>}
        {phrase && !backup && <><p>The words match. This device gets a new trading key with the same limits, so any older one stops working. Your wallet will ask you to confirm twice.</p><NewPassword button="Restore on this device" busy={!!busy} onDone={(p) => void finishHere(p)} /></>}
        {phrase && backup && state && <div className="card"><h2>Recover with your backup key</h2>
          {!wait ? <><p>This starts a two-day wait. After it, these words become the vault key. If the old vault key is used in between, the recovery stops.</p><button disabled={!!busy} onClick={() => void start()}>{busy ? 'Working…' : 'Start the two-day wait'}</button></>
            : Date.now() < wait ? <p>The wait ends {new Date(wait).toLocaleString()}. Come back then with the same words. You can close this page.</p>
            : <><p>The wait is over. Finish to make these words the vault key.</p><button disabled={!!busy} onClick={() => void take()}>{busy ? 'Working…' : 'Finish the recovery'}</button></>}</div>}
        <Problem text={error} />
        {other && !busy && state && !phrase && <section className="card"><h2>Why this happens</h2>
          <p>Your words are valid, but they make the key <b className="mono">{other}</b>. This vault’s key is <b className="mono">{codeOf(state.keyHash)}</b>.</p>
          <ul style={{ paddingLeft: 20 }} className="stack">
            <li><b>They may be from an earlier try.</b> Moat makes new words each time the page is opened again. Only the last set counts.</li>
            <li><b>They may be your wallet’s recovery phrase.</b> That can’t open a vault. Don’t type it into websites.</li>
            <li><b>The vault key may have been replaced</b> under Safety. Use the newest words.</li></ul>
          <p>No other words? Open Moat in the browser where you opened the vault. If it’s still there, your password is enough: go to Safety, then “Replace the vault key”.</p></section>}
      </>}
    </main>
  );
}
