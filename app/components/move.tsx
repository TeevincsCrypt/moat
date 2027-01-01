'use client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { formatUnits, getAddress, isAddress, zeroHash, type Address } from 'viem';
import { useAccount } from 'wagmi';
import { WOKB } from '@/lib/chain';
import { Plain, explain } from '@/lib/errors';
import { amount, parse, percent } from '@/lib/format';
import { codeOf } from '@/lib/keys';
import { labelOf } from '@/lib/known';
import { bagOf, dryRun, findBags, moveIn, type Bag } from '@/lib/move';
import { bring, type Saved } from '@/lib/store';
import { useTask, useVault, useWallet } from '@/lib/use';
import { Badge, Mark } from './trade';
import { Connect, NeedVault, Problem, Tx } from './ui';

export const MoveScreen = () => <NeedVault>{(s) => <Move saved={s} />}</NeedVault>;

function Move({ saved }: { saved: Saved }) {
  const { address } = useAccount();
  return (
    <main>
      <div className="stack"><h1>Move tokens in</h1><p>Bring tokens from your wallet into your vault. After that, only your vault key can take them out.</p></div>
      <Connect why="Connect the wallet that holds the tokens. It can be any wallet of yours." />
      {address && <Bags key={address} saved={saved} from={address} />}
    </main>
  );
}

function Bags({ saved, from }: { saved: Saved; from: Address }) {
  const { data: state } = useVault(saved.vault);
  const wallet = useWallet(), cache = useQueryClient();
  const [extra, setExtra] = useState<Bag[]>([]), [typed, setTyped] = useState(''), [pick, setPick] = useState<Address | null>(null), [text, setText] = useState('');
  const [sure, setSure] = useState(false), [done, setDone] = useState<{ said: string; hash: string } | null>(null);
  const { busy, error, run, setError } = useTask();
  const found = useQuery({ queryKey: ['bags', from], staleTime: 30_000, queryFn: () => findBags(from) });
  const bags = [...extra, ...(found.data?.bags ?? []).filter((b) => !extra.some((x) => x.address === b.address))].filter((b) => b.balance > 0n);
  const bag = bags.find((b) => b.address === pick), value = bag ? parse(text, bag.decimals) : null;
  const enough = !!bag && !!value && value <= bag.balance;
  const test = useQuery({ queryKey: ['dry', from, pick, value?.toString()], enabled: enough && !busy, retry: 1, staleTime: 20_000, queryFn: () => dryRun(pick!, from, saved.vault, value!) });
  const cut = test.data && value ? 1 - Number(test.data.got) / Number(value) : 0;
  const stuck = test.data && test.data.got > 0n && test.data.back === 0n, refused = test.data?.got === 0n;

  const choose = (b: Bag) => { setPick(b.address); setText(formatUnits(b.balance, b.decimals)); setSure(false); setDone(null); setError(null); };
  const add = () => run('add', async () => {
    const a = getAddress(typed.trim().toLowerCase());
    if (a === getAddress(WOKB)) throw new Plain('That is wrapped OKB. Unwrap it first, then deposit it as OKB from the Vault page.');
    const b = await bagOf(a, from);
    if (!b.balance) throw new Plain(`This wallet holds no ${b.symbol}.`);
    setExtra((all) => [b, ...all.filter((x) => x.address !== a)]); setTyped(''); choose(b);
  });
  const go = () => run('move', async () => {
    const { hash, got } = await moveIn(wallet, bag!.address, saved.vault, value!);
    bring(bag!.address);
    setDone({ hash, said: `${amount(got, bag!.decimals)} ${bag!.symbol} is in your vault.` });
    setPick(null); setExtra((all) => all.filter((x) => x.address !== bag!.address));
    void cache.invalidateQueries({ queryKey: ['bags', from] });
  });

  return (
    <>
      <section className="card"><h2>In this wallet</h2>
        {found.isPending ? <p className="soft">Looking for tokens…</p> : found.error ? <p className="soft">{explain(found.error)}</p> : !bags.length && <p>{found.data?.looked ? `None of the ${found.data.looked} tokens that trade most on X Layer.` : 'The token list can’t be reached.'} Add yours by its address.</p>}
        {!!bags.length && <div className="stack" style={{ gap: 8 }}>{bags.map((b) => <button key={b.address} className="bag" aria-pressed={pick === b.address} disabled={busy === 'move'} onClick={() => choose(b)}><Mark token={b.address} symbol={b.symbol} /><span><b>{b.symbol}</b><Badge label={labelOf(b.address, b.symbol)} /></span><span>{amount(b.balance, b.decimals)}</span></button>)}</div>}
        <form className="stack" onSubmit={(e) => { e.preventDefault(); add(); }}><label>Add a token by address<span className="hint">There’s no full list of a wallet’s tokens, so we look for the busiest ones.</span><input className="mono" autoComplete="off" spellCheck={false} placeholder="0x…" value={typed} onChange={(e) => setTyped(e.target.value)} /></label><button className="plain" disabled={!!busy || !isAddress(typed.trim(), { strict: false })}>{busy === 'add' ? 'Reading X Layer…' : 'Find it'}</button></form>
        {!bag && <Problem text={error} />}
      </section>
      {bag && <section className="card key"><h2>Move {bag.symbol}</h2>
        <label>Amount, in {bag.symbol}<input className="big" inputMode="decimal" value={text} onChange={(e) => setText(e.target.value)} /></label>
        <div className="row"><span className="soft small">Wallet holds {amount(bag.balance, bag.decimals)}</span><button type="button" className="plain chip" onClick={() => setText(formatUnits(bag.balance, bag.decimals))}>All</button></div>
        {!!value && value > bag.balance && <p className="note">That is more than this wallet holds.</p>}
        {enough && (test.isPending ? <p className="soft" role="status">Trying it out first: in, and out again…</p>
          : test.error ? <p className="note bad">{explain(test.error)} We can’t test this token now, so it can’t be moved.</p>
          : refused ? <p className="note bad">This token refuses to go to your vault.</p>
          : stuck ? <p className="note bad"><b>Don’t move this one.</b> In our test it got into the vault but couldn’t get out again.</p>
          : <p className="note good">Tested: it goes in and comes out again.{cut > 0.0005 && ` The token keeps ${percent(cut)} each time it moves.`}</p>)}
        <p className="soft">In the vault, your trading key can’t sell it. Selling or withdrawing it needs your vault key. The token itself stays as it is, and its makers keep any power over it that they have now.</p>
        <label className="check"><input type="checkbox" checked={sure} onChange={(e) => setSure(e.target.checked)} /><span>I have the 24 words{state && <> with the code <b className="mono">{codeOf(state.keyHash)}</b></>} on paper. Without them, I could lose these tokens for good.</span></label>
        {state?.backupKeyHash === zeroHash && <p className="note warn">This vault has no backup key. <Link href="/safety/#backup">Add one first</Link>.</p>}
        <Problem text={error} />
        <button disabled={!!busy || !enough || !sure || !test.data || stuck || refused} onClick={() => go()}>{busy === 'move' ? 'Confirm in your wallet…' : `Move ${bag.symbol} into the vault`}</button></section>}
      {done && <p className="note good" role="status">{done.said} <Tx hash={done.hash} /> · <Link href="/vault/">See your vault</Link></p>}
      <p className="soft">For OKB, use Deposit on the <Link href="/vault/">Vault</Link> page.</p>
    </>
  );
}
