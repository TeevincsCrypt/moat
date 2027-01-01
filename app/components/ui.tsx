'use client';
import Link from 'next/link';
import { useEffect, useState, type ReactNode } from 'react';
import { useAccount, useConnect, useDisconnect } from 'wagmi';
import { addressUrl, txUrl } from '@/lib/chain';
import { short } from '@/lib/format';
import { codeOf, isPhrase, newPhrase, openKey, seedOf } from '@/lib/keys';
import { useReady, useSaved } from '@/lib/use';
import type { Saved } from '@/lib/store';

export const Problem = ({ text }: { text: string | null }) => (text ? <p className="note bad" role="alert">{text}</p> : null);
export const Tx = ({ hash, children }: { hash: string; children?: ReactNode }) => <a href={txUrl(hash)} target="_blank" rel="noreferrer">{children ?? 'See the transaction'}</a>;
export const Addr = ({ a }: { a: string }) => <a className="mono" href={addressUrl(a)} target="_blank" rel="noreferrer">{short(a)}</a>;

export function Copy({ text, label }: { text: string; label: string }) {
  const [done, setDone] = useState(false);
  return <button type="button" className="plain chip" onClick={() => navigator.clipboard.writeText(text).then(() => { setDone(true); setTimeout(() => setDone(false), 1500); })}>{done ? 'Copied' : label}</button>;
}

/** The signature drawing: a keep, its water, and how much of today's limit is left. */
export function Gauge({ left, limit, children }: { left: number; limit: string; children: ReactNode }) {
  const share = Math.min(1, Math.max(0, left));
  return (
    <div className="gauge">
      <svg className="moat" viewBox="0 0 240 240" role="img" aria-label={`${Math.round(share * 100)}% of today’s limit is left`}>
        <rect x="14" y="14" width="212" height="212" rx="38" fill="none" stroke="var(--raised)" strokeWidth="20" />
        <rect className="water" x="14" y="14" width="212" height="212" rx="38" fill="none" stroke="var(--sea)" strokeWidth="20" pathLength={100} strokeDasharray="100 100" strokeDashoffset={100 * (1 - share)} />
        <foreignObject x="34" y="34" width="172" height="172">
          <div style={{ height: '100%', display: 'grid', alignContent: 'center', justifyItems: 'center', textAlign: 'center', gap: 2 }}>{children}<span className="small soft">of {limit} left today</span></div>
        </foreignObject>
      </svg>
    </div>
  );
}

export function Connect({ why }: { why: string }) {
  const { address } = useAccount();
  const { connectors, connect, error, isPending } = useConnect();
  const { disconnect } = useDisconnect();
  const ready = useReady();
  if (address) return <div className="row"><span>Connected: <Addr a={address} /></span><button className="link" onClick={() => disconnect()}>Disconnect</button></div>;
  // Wallets that announce themselves replace the generic entry.
  const named = connectors.filter((c) => c.id !== 'injected');
  const generic = ready && 'ethereum' in window ? connectors.filter((c) => c.id === 'injected') : [];
  const list = !ready ? [] : named.length ? named : generic;
  return (
    <div className="stack">
      <p>{why}</p>
      {list.map((c) => <button key={c.uid} disabled={isPending} onClick={() => connect({ connector: c })}>{named.length ? `Connect ${c.name}` : 'Connect wallet'}</button>)}
      {ready && !list.length && <p className="note">No wallet found. On a phone, open this page in the browser inside OKX Wallet or MetaMask. On a computer, install either one and reload.</p>}
      {error && <p className="note bad" role="alert">{/reject|denied/i.test(error.message) ? 'You cancelled this in your wallet.' : 'The wallet did not connect. Try again.'}</p>}
    </div>
  );
}

/** Asks before the page is closed or reloaded, while words on it have not been put to use. */
export function useStay(on: boolean) {
  useEffect(() => {
    if (!on) return;
    const ask = (e: BeforeUnloadEvent) => e.preventDefault();
    addEventListener('beforeunload', ask);
    return () => removeEventListener('beforeunload', ask);
  }, [on]);
}

/** Shows a new phrase, then checks that it was written down. */
export function NewPhrase({ what, onDone }: { what: string; onDone: (phrase: string) => void }) {
  const [phrase] = useState(newPhrase);
  const [code] = useState(() => { const key = openKey(seedOf(phrase)); key.wipe(); return codeOf(key.hash); });
  useStay(true);
  const [asked] = useState(() => { const all = new Set<number>(); while (all.size < 3) all.add(crypto.getRandomValues(new Uint8Array(1))[0] % 24); return [...all].sort((a, b) => a - b); });
  const [checking, setChecking] = useState(false);
  const [answers, setAnswers] = useState(['', '', '']);
  const [wrong, setWrong] = useState(false);
  const words = phrase.split(' ');
  if (!checking) return (
    <div className="stack">
      <p>These 24 words are {what}. Write them on paper, in order. Moat cannot see them or bring them back.</p>
      <ol className="words">{words.map((w, i) => <li key={i}>{w}</li>)}</ol>
      <p>Write this code next to them: <b className="mono">{code}</b>. It shows which vault the words belong to.</p>
      <p className="note"><b>Stay on this page until you finish.</b> If you reload or start again, you get new words and these ones won’t work. They are also not your wallet’s recovery phrase, so keep the two apart.</p>
      <p className="note warn">Anyone with these words can take everything in the vault. Never type them into another site or send them to anyone.</p>
      <button onClick={() => setChecking(true)}>I wrote them down</button>
    </div>
  );
  return (
    <form className="stack" onSubmit={(e) => { e.preventDefault(); if (asked.every((n, i) => answers[i].trim().toLowerCase() === words[n])) onDone(phrase); else setWrong(true); }}>
      <p>Check your paper and type these three words.</p>
      {asked.map((n, i) => <label key={n}>Word {n + 1}<input autoComplete="off" autoCapitalize="none" spellCheck={false} value={answers[i]} onChange={(e) => { setWrong(false); setAnswers(answers.map((a, j) => (j === i ? e.target.value : a))); }} /></label>)}
      {wrong && <Problem text="Those do not match. Check the numbers and spelling." />}
      <div className="chips"><button>Check words</button><button type="button" className="plain" onClick={() => setChecking(false)}>Show them again</button></div>
    </form>
  );
}

export function EnterPhrase({ label, onDone, button = 'Continue', busy }: { label: string; onDone: (p: string) => void; button?: string; busy?: boolean }) {
  const [text, setText] = useState('');
  const [bad, setBad] = useState(false);
  return (
    <form className="stack" onSubmit={(e) => { e.preventDefault(); if (isPhrase(text)) onDone(text); else setBad(true); }}>
      <label>{label}<textarea rows={4} autoComplete="off" autoCapitalize="none" spellCheck={false} value={text} onChange={(e) => { setText(e.target.value); setBad(false); }} /></label>
      {bad && <Problem text="That is not a valid 24-word phrase. Check the spelling and order." />}
      <button disabled={busy || !text}>{busy ? 'Working…' : button}</button>
    </form>
  );
}

export function NewPassword({ onDone, button, busy }: { onDone: (p: string) => void; button: string; busy?: boolean }) {
  const [a, setA] = useState(''), [b, setB] = useState('');
  return (
    <form className="stack" onSubmit={(e) => { e.preventDefault(); onDone(a); }}>
      <label>Password for this device<span className="hint">Locks the vault key in this browser. At least 10 characters.</span><input type="password" autoComplete="new-password" value={a} onChange={(e) => setA(e.target.value)} /></label>
      <label>Same password again<input type="password" autoComplete="new-password" value={b} onChange={(e) => setB(e.target.value)} /></label>
      {b && a !== b && <span className="soft">The two do not match yet.</span>}
      <button disabled={busy || a.length < 10 || a !== b}>{busy ? 'Working…' : button}</button>
    </form>
  );
}

export function Password({ onDone, button, busy, disabled, className }: { onDone: (p: string) => void; button: string; busy?: boolean; disabled?: boolean; className?: string }) {
  const [text, setText] = useState('');
  return (
    <form className="stack" onSubmit={(e) => { e.preventDefault(); onDone(text); setText(''); }}>
      <label>Password<span className="hint">Unlocks your vault key on this device.</span><input type="password" autoComplete="current-password" value={text} onChange={(e) => setText(e.target.value)} /></label>
      <button className={className} disabled={busy || disabled || !text}>{busy ? 'Working…' : button}</button>
    </form>
  );
}

/** For screens that need a vault on this device. */
export function NeedVault({ children }: { children: (saved: Saved) => ReactNode }) {
  const ready = useReady();
  const saved = useSaved();
  if (!ready) return <main aria-busy="true"><p className="soft">Loading…</p></main>;
  if (!saved) return (
    <main><h1>No vault on this device</h1><p>Open one, or bring back a vault you already have.</p><p className="note">Opened one before? Your keys are only in the browser you used then. A wallet app’s own browser counts as a separate one.</p>
      <div className="chips"><Link className="button" href="/open/">Open a vault</Link><Link className="button plain" href="/restore/">Restore a vault</Link></div></main>
  );
  return children(saved);
}
