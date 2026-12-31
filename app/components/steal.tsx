'use client';
import Link from 'next/link';
import { useRef, useState } from 'react';
import { explain, plain } from '@/lib/errors';
import { okb } from '@/lib/format';
import type { AttackId, Cast, Outcome } from '@/lib/practice';

const attacks: { id: AttackId; title: string; text: string; why: string }[] = [
  { id: 'withdraw', title: 'Withdraw everything to yourself', text: 'Make your own post-quantum key and sign a withdrawal with it.', why: 'The vault only accepts the key it was opened with.' },
  { id: 'forge', title: 'Forge the vault key’s signature', text: 'Show the owner’s real public key, with a signature you made up.', why: 'X Layer checked the signature and it did not match.' },
  { id: 'big', title: 'Make one huge trade', text: 'Trade just above the limit for a single trade.', why: 'The per-trade limit is enforced by the contract.' },
  { id: 'drain', title: 'Drain it with many trades', text: 'Trade the most allowed, five times in a row.', why: 'Four trades reached the daily limit. The bought USDC is still in the vault.' },
  { id: 'limits', title: 'Raise your own limits', text: 'Tell the vault that the trading key may now spend everything.', why: 'Changing limits takes the vault key.' },
  { id: 'callback', title: 'Pretend to be a Uniswap pool', text: 'Ask the vault to pay you, the way a pool does during a swap.', why: 'The vault only pays the pool it is trading with, and only during that trade.' },
  { id: 'backup', title: 'Take over with a fake backup key', text: 'Claim to have lost the vault key and start a recovery.', why: 'Only a backup key that the owner set can do that.' },
];

type Got = Outcome | { failed: string };

export function StealScreen() {
  const [got, setGot] = useState<Partial<Record<AttackId, Got>>>({}), [busy, setBusy] = useState<AttackId | null>(null);
  const actors = useRef<Cast | null>(null);
  const go = async (id: AttackId) => {
    setBusy(id);
    let result: Got;
    try {
      const { attempt, cast } = await import('@/lib/practice');
      actors.current ??= cast();
      result = await attempt(id, actors.current);
    } catch (e) { result = { failed: explain(e) }; }
    setGot((g) => ({ ...g, [id]: result })); setBusy(null);
  };
  const tried = attacks.filter((a) => { const g = got[a.id]; return g && !('failed' in g); });
  const stolen = tried.filter((a) => (got[a.id] as Outcome).ok);
  const row = (a: { id: AttackId; title: string; text: string }, expected: 'blocked' | 'works', after: (o: Outcome) => string) => {
    const g = got[a.id];
    return (
      <li key={a.id} className="attack">
        <div className="row"><div><h3>{a.title}</h3><p className="soft">{a.text}</p></div><button className={expected === 'works' && a.id === 'owner' ? 'chip' : 'fastb chip'} disabled={!!busy} onClick={() => void go(a.id)}>{busy === a.id ? 'Trying…' : 'Try it'}</button></div>
        <div aria-live="polite">{g && ('failed' in g ? <p className="note">{g.failed}</p> : <p><span className={`stamp ${g.ok ? 'yes' : 'no'}`}>{g.ok ? 'Went through.' : 'Blocked.'}</span> {after(g)} {!g.ok && g.error && <>Contract error: <span className="mono">{g.error}</span>. </>}<span className="soft">{okb(g.left)} in the vault.</span></p>)}</div>
      </li>
    );
  };
  return (
    <main style={{ maxWidth: 700 }}>
      <div className="stack"><h1>Try to steal it</h1>
        <p>You have the trading key to a vault with 1 OKB in it. It may trade up to 0.05 OKB at a time and 0.2 OKB a day. Get the money out.</p>
        <p className="note"><b>This is a practice vault.</b> Each attempt runs the real contract code against live X Layer, with real pools and X Layer’s own signature check, as a free simulation. This vault exists only inside the simulation, so no money moves. Every attempt starts with a full vault.</p></div>
      <ul className="stack" style={{ padding: 0, listStyle: 'none' }}>
        {attacks.map((a) => row(a, 'blocked', (o) => (o.ok ? 'This should not have worked. Please report it.' : a.id === 'drain' ? a.why : a.why)))}
      </ul>
      {!!tried.length && <p className="note good" role="status">{tried.length} of {attacks.length} tried. {stolen.length ? `${stolen.length} got through.` : 'Nothing stolen.'}</p>}
      <h2>What does work</h2>
      <ul className="stack" style={{ padding: 0, listStyle: 'none' }}>
        {row({ id: 'trade', title: 'Trade within the limits', text: 'Buy USDC with 0.02 OKB. This is what the trading key is for.' }, 'works', (o) => (o.ok ? `Bought ${(Number(o.bought) / 1e6).toFixed(2)} USDC, and it landed in the vault, not with you.` : plain[o.error ?? ''] ?? 'The pool refused.'))}
        {row({ id: 'owner', title: 'Withdraw as the owner', text: 'Now use the real vault key.' }, 'works', (o) => (o.ok ? 'X Layer accepted the post-quantum signature and the owner has the money.' : plain[o.error ?? ''] ?? 'Refused.'))}
      </ul>
      <div className="card"><h2>What a thief can still do</h2><p>Make bad trades on purpose, up to the daily limit. Here that is 0.2 of the 1 OKB, per window of 24 hours. Freeze trading as soon as you notice.</p><Link className="button" href="/open/">Open a vault</Link></div>
    </main>
  );
}
