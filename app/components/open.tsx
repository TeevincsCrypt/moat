'use client';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { zeroAddress, zeroHash } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { useAccount } from 'wagmi';
import { TRADER_GAS, sendFromWallet } from '@/lib/actions';
import { FACTORY, chainNow, client } from '@/lib/chain';
import { Plain } from '@/lib/errors';
import { okb, parse } from '@/lib/format';
import { factoryAbi } from '@/lib/generated';
import { linkDigest, lock, openKey, seedOf } from '@/lib/keys';
import { load, save } from '@/lib/store';
import { useReady, useSaved, useTask, useWallet } from '@/lib/use';
import { NotLaunched } from './frame';
import { Connect, NewPassword, NewPhrase, Problem, useStay } from './ui';

export function OpenScreen() {
  const { address } = useAccount();
  const wallet = useWallet();
  const router = useRouter();
  const ready = useReady();
  const saved = useSaved();
  const [phrase, setPhrase] = useState<string | null>(null);
  const [password, setPassword] = useState<string | null>(null);
  const [deposit, setDeposit] = useState('0.1'), [perTrade, setPerTrade] = useState('0.05'), [daily, setDaily] = useState('0.2');
  const { busy, error, run } = useTask();
  useStay(!!phrase);
  const existing = useQuery({ queryKey: ['vaultOf', address], enabled: !!address && !!FACTORY, queryFn: () => client.readContract({ address: FACTORY!, abi: factoryAbi, functionName: 'vaultOf', args: [address!] }) });
  const balance = useQuery({ queryKey: ['balance', address], enabled: !!address, queryFn: () => client.getBalance({ address: address! }) });

  const d = parse(deposit), p = parse(perTrade), l = parse(daily);
  const problem = d === null || p === null || l === null ? 'Enter amounts as plain numbers, like 0.1.'
    : p === 0n || l === 0n ? 'Limits must be above zero.'
    : p > l ? 'One trade can’t be larger than the daily limit.'
    : balance.data !== undefined && d + TRADER_GAS >= balance.data ? `This wallet holds ${okb(balance.data)}. Deposit less, and leave a little for the network fee.` : null;

  const open = () => run('open', async () => {
    if (!FACTORY || !address || !phrase || !password || d === null || p === null || l === null) return;
    const seed = seedOf(phrase);
    const box = await lock(seed, password);
    const key = openKey(seed);
    const before = load();
    try {
      const now = await chainNow();
      const tradingKey = generatePrivateKey();
      const trader = { key: privateKeyToAccount(tradingKey).address, expiry: now + 30n * 86_400n, perTrade: p, dailyLimit: l };
      const deadline = now + 1800n; // time to look at the wallet's pop-up
      const args = [key.publicKey, key.sign(linkDigest(FACTORY, address, key.hash, zeroHash, trader, deadline)), zeroHash, trader, TRADER_GAS, deadline] as const;
      const vault = await client.readContract({ address: FACTORY, abi: factoryAbi, functionName: 'predict', args: [address] });
      // Saved before sending, so closing the page at the wrong moment loses nothing.
      save({ wallet: address, vault, tradingKey, box, history: [] });
      await sendFromWallet(wallet, { address: FACTORY, abi: factoryAbi, functionName: 'open', args, value: d + TRADER_GAS });
      router.push('/vault/');
    } catch (e) {
      const opened = await client.readContract({ address: FACTORY, abi: factoryAbi, functionName: 'vaultOf', args: [address] }).catch(() => null);
      if (opened === zeroAddress) save(before);
      if (opened && opened !== zeroAddress) { router.push('/vault/'); return; }
      throw opened === null ? new Plain('Lost contact with X Layer. Check your wallet’s history before you try again.') : e;
    } finally { key.wipe(); }
  });

  if (ready && saved && !busy) return <main><h1>You have a vault here</h1><p>This device already holds a vault. Each wallet can open one.</p><Link className="button" href="/vault/">Go to your vault</Link></main>;
  const step = !address ? 1 : !phrase ? 2 : !password ? 3 : 4;
  return (
    <main>
      <div><p className="soft">Step {step} of 4</p><h1>{['Connect your wallet', 'Save your vault key', 'Lock it on this device', 'Limits and first deposit'][step - 1]}</h1></div>
      <NotLaunched />
      {FACTORY && step === 1 && <><Connect why="This wallet opens the vault and can freeze trading later. It can’t withdraw." /><p className="note">Use a wallet you trust. If someone else may have its key, create a fresh wallet first.</p><p>Already have a vault? <Link href="/restore/">Restore it here</Link>.</p></>}
      {FACTORY && step > 1 && (existing.data && existing.data !== zeroAddress
        ? <><p>This wallet already has a vault. Bring it back with your 24 words.</p><p className="note">Lost the words? Look in the browser where you opened it: with your password, Safety can give you new ones. Each wallet address can open only one vault, for good, so a new vault needs another address.</p><Link className="button" href="/restore/">Restore your vault</Link></>
        : step === 2 ? <NewPhrase what="your vault key, the only key that can withdraw" onDone={setPhrase} />
        : step === 3 ? <NewPassword onDone={setPassword} button="Continue" />
        : (
          <form className="stack" onSubmit={(e) => { e.preventDefault(); void open(); }}>
            <label>First deposit, in OKB<span className="hint">{balance.data !== undefined ? `This wallet holds ${okb(balance.data)}.` : ' '}</span><input className="big" inputMode="decimal" value={deposit} onChange={(e) => setDeposit(e.target.value)} /></label>
            <label>Daily limit, in OKB<span className="hint">The most a stolen trading key could put at risk in one day.</span><input inputMode="decimal" value={daily} onChange={(e) => setDaily(e.target.value)} /></label>
            <label>Limit for one trade, in OKB<input inputMode="decimal" value={perTrade} onChange={(e) => setPerTrade(e.target.value)} /></label>
            <p className="soft small">{okb(TRADER_GAS)} on top goes to your trading key for network fees, enough for a few hundred trades. The trading key works for 30 days, then you renew it.</p>
            {problem && <p className="note">{problem}</p>}
            <Problem text={error} />
            <button disabled={!!busy || !!problem}>{busy ? 'Confirm in your wallet…' : 'Open the vault'}</button>
          </form>
        ))}
    </main>
  );
}
