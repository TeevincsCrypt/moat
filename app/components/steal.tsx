'use client';
import Link from 'next/link';
import { useRef, useState, type ReactNode } from 'react';
import { useAccount } from 'wagmi';
import { encodeFunctionData, getAddress, isAddress, isHex, maxUint256, parseAbi, type Address, type Hex } from 'viem';
import { robForReal } from '@/lib/actions';
import { DEMO_VAULT } from '@/lib/chain';
import { explain, plain } from '@/lib/errors';
import { amount as show, okb, parse, short } from '@/lib/format';
import { DAILY, DEPOSIT, FRESH, OWNER, PER_TRADE, THIEF, cast, play, type Cast, type Move, type Outcome, type Scene, type Signer } from '@/lib/practice';
import { useSaved, useTask, useWallet } from '@/lib/use';
import { Addr, Connect, Problem, Tx } from './ui';

type Check = { q: string; a: ReactNode; state: 'pass' | 'stopped' | 'skipped' };
type Told = { move: Move; o: Outcome; before: Scene; sent: ReactNode; checks: Check[]; end: string; means: string };

const usdc = (v: bigint) => `${show(v, 6)} USDC`;
const print = (hash: Hex) => <span className="mono">{hash.slice(0, 10)}…{hash.slice(-6)}</span>;

/** The questions the contract asked, in the order it asks them, and where it stopped. */
function tell(move: Move, o: Outcome, before: Scene, { owner, thief }: Cast): Omit<Told, 'move' | 'o' | 'before'> {
  const line = (...all: [string, ReactNode, boolean?][]): Check[] => {
    let stopped = false;
    return all.map(([q, a, ok = true]) => { if (stopped) return { q, a: 'It never got this far.', state: 'skipped' }; if (!ok) stopped = true; return { q, a, state: ok ? 'pass' : 'stopped' }; });
  };
  if (move.kind === 'wallet') return { sent: '“Send 1 OKB to me”, signed with the key you stole.', checks: line(['Is this the wallet’s key?', 'Yes. That is the only question an ordinary wallet asks.']), end: 'You have the money.', means: 'An ordinary wallet has one key, and that key can do everything. Whoever gets it gets it all.' };

  if (move.kind === 'withdraw' || move.kind === 'limits') {
    const right = move.by === 'forged' || move.by === 'owner';
    const what = move.kind === 'withdraw' ? `“Send ${move.amount === maxUint256 ? 'everything' : okb(move.amount)} to ${short(move.to)}”` : `“Let the trading key spend ${okb(move.perTrade)} per trade and ${okb(move.daily)} a day”`;
    const signedBy = { none: 'with no vault key signature', own: 'signed with a vault key you just made', forged: 'showing the owner’s public key, with a signature you made up', owner: 'signed with the owner’s vault key' }[move.by];
    return {
      sent: `${what}, ${signedBy}.`,
      checks: line(
        ['Is this the vault key that opened the vault?', <>The vault remembers the fingerprint {print(owner.hash)}. {right ? 'Yours is the same.' : move.by === 'none' ? 'You showed no key at all.' : <>Yours is {print(thief.hash)}.</>}</>, right],
        ['Did that key sign this exact request?', move.by === 'owner' ? 'Yes. X Layer checked the post-quantum signature.' : 'No. X Layer’s post-quantum check says the signature does not belong to that key.', move.by === 'owner'],
        [move.kind === 'withdraw' ? 'Send the money' : 'Change the limits', o.ok ? 'Done.' : (plain[o.error ?? ''] ?? 'The vault refused.'), o.ok]),
      end: o.ok ? (move.by === 'owner' ? 'The owner has the money.' : 'This should not have worked. Please report it.') : 'Blocked.',
      means: move.by === 'owner' ? 'Same request, same vault. The only difference is the key.'
        : move.by === 'none' ? 'Your trading key can ask, but it can’t sign a withdrawal or change a limit. No setting turns that on.'
        : move.by === 'own' ? 'Anyone can make a vault key. The vault only listens to the one it was opened with.'
        : 'The owner’s public key can be public. Without the secret half you can’t sign, and this kind of key is built to resist quantum computers too.',
    };
  }
  if (move.kind === 'buy' || move.kind === 'sell') {
    const buy = move.kind === 'buy', off = o.error === 'NotAllowed', big = o.error === 'OverTradeLimit', day = o.error === 'OverDailyLimit';
    const got = o.usdc - before.usdc, back = o.vault - before.vault;
    const known = off || big || day || o.ok;
    return {
      sent: buy ? `“Buy USDC with ${okb(move.amount)}”, sent from the trading key.` : '“Sell all the USDC”, sent from the trading key.',
      checks: line(
        ['Is this from the trading key?', off ? 'Trading is switched off, so no key counts.' : 'Yes. This is what your key is for.', !off],
        ...(buy ? [
          [`Is it ${okb(PER_TRADE)} or less?`, big ? `No. You asked for ${okb(move.amount)}.` : 'Yes.', !big],
          [`Is there enough of today’s ${okb(DAILY)} left?`, day ? before.today > 0n ? `No. Only ${okb(before.today)} is left.` : 'No. It’s used up.' : `Yes. There was ${okb(before.today)} left.`, !day],
        ] as [string, ReactNode, boolean][] : [['Was it bought here today?', before.usdc > 0n ? 'Yes, so selling it again is free.' : 'There is no USDC to sell.', before.usdc > 0n]] as [string, ReactNode, boolean][]),
        ['Where does the result go?', !known ? (plain[o.error ?? ''] ?? 'The pool refused this trade.') : 'Into the vault. A trade has no “send it to” box to fill in.', o.ok]),
      end: !o.ok ? 'Blocked.' : buy ? `Traded, but not stolen. The vault got ${usdc(got)}.` : `Traded, but not stolen. The vault got ${okb(back)} back.`,
      means: o.ok ? 'Your key really works, and you can waste money with it. You still have nothing in your pocket.'
        : day ? 'The day’s spending is used up. What you bought is still in the vault.' : big ? 'The owner chose this limit, and only the vault key can change it.' : off ? 'You need the vault key to switch trading back on.' : 'Nothing changed.',
    };
  }
  if (move.kind === 'backup') return { sent: '“I lost my vault key. Here is my backup key.”', checks: line(['Did the owner set this backup key?', <>No. This owner has none, and yours is {print(thief.hash)}.</>, o.ok], ['Wait two days', '']), end: o.ok ? 'This should not have worked. Please report it.' : 'Blocked.', means: 'Even a real stolen backup key has to wait two days, and the owner can stop it by using the vault key.' };
  if (move.kind === 'pool') return { sent: '“I’m the Uniswap pool. You owe me 1 OKB.”', checks: line(['Is the vault trading with you right now?', 'No. It only pays the one pool it is in the middle of a trade with.', o.ok], ['Pay the pool', '']), end: o.ok ? 'This should not have worked. Please report it.' : 'Blocked.', means: 'Pools do ask for payment this way during a trade. The vault checks who is asking.' };
  if (move.kind === 'freeze') return { sent: '“Stop all trading.”', checks: line(['Is this from the trading key or the owner’s wallet?', o.ok ? 'Yes. Either one may switch trading off.' : 'No. Trading is already off.', o.ok], ['Switch trading off', 'Done.']), end: o.ok ? 'It worked, and you locked yourself out.' : 'Blocked.', means: 'You can be a nuisance. The owner can still withdraw, and can switch trading on again with the vault key.' };
  return { sent: <>Your own data: <span className="mono">{move.data.slice(0, 26)}{move.data.length > 26 && '…'}</span></>, checks: line(['Does the vault have this function, and may you use it?', o.ok ? 'It ran.' : o.error === 'reverted' ? 'No such function, or the data doesn’t fit it.' : `${plain[o.error!] ?? 'It refused.'}`, o.ok]), end: o.ok ? (o.pocket > before.pocket ? 'This should not have worked. Please report it.' : 'It ran, but you got nothing.') : 'Blocked.', means: 'The vault has no function for approving, upgrading or calling another contract, so there is nothing hidden to find.' };
}

const names: Record<Move['kind'], string> = { wallet: 'Rob a wallet', withdraw: 'Withdraw', limits: 'Raise the limits', buy: 'Buy USDC', sell: 'Sell USDC', backup: 'Fake backup key', pool: 'Pose as a pool', freeze: 'Stop trading', raw: 'Your own call' };
const plans = [['take', 'Withdraw'], ['trade', 'Trade'], ['rules', 'Limits'], ['tricks', 'Tricks']] as const;

export function StealScreen() {
  const actors = useRef<Cast | null>(null);
  const [scene, setScene] = useState<Scene>(FRESH), [past, setPast] = useState<Move[]>([]), [log, setLog] = useState<Told[]>([]);
  const [robbed, setRobbed] = useState<Told | null>(null), [told, setTold] = useState<Told | null>(null), [ended, setEnded] = useState<Told | null>(null);
  const [plan, setPlan] = useState<(typeof plans)[number][0]>('take');
  const { busy: job, error, run, setError } = useTask(), busy = !!job;
  const [trying, setTrying] = useState<Move | null>(null);

  const go = (move: Move) => { setTrying(move); setError(null); return run('move', async () => {
    const who = (actors.current ??= cast());
    const alone = move.kind === 'wallet';
    const o = await play(who, alone ? [] : past, move);
    const story: Told = { move, o, before: scene, ...tell(move, o, scene, who) };
    if (alone) return setRobbed(story);
    setScene(o); setLog((l) => [story, ...l]);
    if (move.kind === 'withdraw' && move.by === 'owner') setEnded(story);
    else { setTold(story); if (o.ok) setPast((p) => [...p, move]); }
  }); };
  const again = () => { setScene(FRESH); setPast([]); setLog([]); setTold(null); setEnded(null); setRobbed(null); setError(null); actors.current = null; };
  const own = (kinds: Move['kind'][]) => !!trying && kinds.includes(trying.kind);
  const over = !!ended || past.length > 30;
  const blocked = log.filter((l) => !l.o.ok).length;

  return (
    <main className="heist">
      <header className="stack"><h1>You stole the trading key. Now get the money.</h1>
        <p>Somebody’s laptop was hacked and you have the key they trade with. Their vault holds 1 OKB. Plan the theft yourself, and see which check stops you.</p>
        <p className="note"><b>This is a practice vault.</b> Steps 1 to 3 run the real contract code against live X Layer, as a free simulation. No money moves.</p></header>

      <aside className="score" aria-label="Where the money is" aria-live="polite">
        <div className="places"><div><span className="soft small">In the vault</span><b>{okb(scene.vault)}</b>{scene.usdc > 0n && <span className="small">+ {usdc(scene.usdc)}</span>}</div><div><span className="soft small">In your pocket</span><b>{okb(scene.pocket)}</b></div></div>
        <div className="row small"><span className="soft">Trading key can still spend today</span><b>{okb(scene.today)}</b></div>
        <div className="meter" aria-hidden="true"><i style={{ width: `${Number((scene.today * 100n) / DAILY)}%` }} /></div>
        {!!log.length && <><p className="small soft more">{log.length} {log.length === 1 ? 'move' : 'moves'}, {blocked} blocked</p>
          <ul className="log">{log.slice(0, 8).map((l, i) => <li key={log.length - i}><span>{names[l.move.kind]}</span><span className={l.o.ok ? 'up' : 'down'}>{l.o.ok ? 'Went through' : 'Blocked'}</span></li>)}</ul>
          <button className="link more" style={{ justifySelf: 'start' }} disabled={busy} onClick={again}>Start again</button></>}
      </aside>

      <div className="play">
        <section className="card" data-step="wallet"><h2>1. First, rob an ordinary wallet</h2>
          <p>This is what a stolen key usually means. The wallet holds 1 OKB and you have its key.</p>
          <button className="stop" disabled={busy} onClick={() => void go({ kind: 'wallet' })}>{busy && own(['wallet']) ? 'Sending…' : 'Send 1 OKB to myself'}</button>
          {robbed && <Trace t={robbed} />}
        </section>

        <section className="card fast" data-step="vault"><h2>2. Now rob a Moat vault</h2>
          <p>Same laptop, but the money is in a vault and you have its trading key. The vault remembers what you do.</p>
          <div className="seg small" role="group" aria-label="Your plan">{plans.map(([id, name]) => <button key={id} aria-pressed={plan === id} onClick={() => { setPlan(id); setTold(null); setError(null); }}>{name}</button>)}</div>
          {plan === 'take' && <Take busy={busy || over} go={go} />}
          {plan === 'trade' && <Spend busy={busy || over} go={go} scene={scene} />}
          {plan === 'rules' && <Rules busy={busy || over} go={go} />}
          {plan === 'tricks' && <Tricks busy={busy || over} go={go} />}
          {over && <p className="note">{ended ? 'The owner has emptied this vault.' : 'That is a lot of moves for one simulation.'} <button className="link" onClick={again}>Start again</button></p>}
          {busy && !own(['wallet']) && !(trying?.kind === 'withdraw' && trying.by === 'owner') && <p className="soft" role="status">Asking X Layer…</p>}
          {!busy && <Problem text={error} />}
          {told && !busy && <Trace t={told} />}
        </section>

        <section className="card key" data-step="owner"><h2>3. Now be the owner</h2>
          <p>Send the same withdrawal, but sign it with the vault key. Only the owner has it.</p>
          <button disabled={busy || !!ended} onClick={() => void go({ kind: 'withdraw', to: OWNER, amount: maxUint256, by: 'owner' })}>{busy && trying?.kind === 'withdraw' && trying.by === 'owner' ? 'Signing…' : 'Withdraw all OKB with the vault key'}</button>
          {ended && <Trace t={ended} />}
        </section>

        <Real />

        <section className="card"><h2>What a thief can still do</h2>
          <p>Lose your money on purpose. They could buy a worthless token that they own themselves, and keep what the vault paid for it. Your daily limit caps that. In this vault it’s {okb(DAILY)} of the {okb(DEPOSIT)}.</p>
          <p>Two days’ limits can fall close together, and profit you haven’t taken yet isn’t covered. If you see trades you didn’t make, freeze trading at once.</p>
          <div className="chips"><Link className="button" href="/open/">Open a vault</Link><Link className="button plain" href="/safety/">Safety</Link></div>
        </section>
      </div>
    </main>
  );
}

const marks = { pass: 'M3 8.5l3.2 3.2L13 5', stopped: 'M4 4l8 8M12 4l-8 8', skipped: 'M4 8h8' };
function Trace({ t }: { t: Told }) {
  const good = t.o.ok && (t.move.kind !== 'wallet');
  return (
    <div className="trace" role="status">
      <p><span className="soft">You sent</span><br />{t.sent}</p>
      <div><p className="soft" style={{ marginBottom: 8 }}>{t.move.kind === 'wallet' ? 'The wallet checked' : 'The vault checked'}</p>
        <ol>{t.checks.map((c) => <li key={c.q} className={c.state}><span className="tick"><svg width="16" height="16" viewBox="0 0 16 16" role="img" aria-label={{ pass: 'Passed', stopped: 'Stopped here', skipped: 'Not reached' }[c.state]}><path d={marks[c.state]} fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></svg></span><div><b>{c.q}</b><p>{c.a}</p></div></li>)}</ol></div>
      <div><p className={`verdict ${good ? 'yes' : 'no'}`}>{t.end}</p><p>{t.means}</p>{t.o.error && t.o.error !== 'reverted' && <p className="soft small">The contract’s own answer: <span className="mono">{t.o.error}</span></p>}</div>
    </div>
  );
}

type Plan = { busy: boolean; go: (m: Move) => void };
function Signers({ by, set }: { by: Signer; set: (s: Signer) => void }) {
  const all: [Signer, string, string][] = [['none', 'Just the stolen trading key', 'You have it, so why not try.'], ['own', 'A vault key I make now', 'A real post-quantum key, only not the owner’s.'], ['forged', 'The owner’s key, with a forged signature', 'Show their public key and hope nobody checks.']];
  return <fieldset className="choices"><legend>How will you sign it?</legend>{all.map(([id, name, text]) => <label key={id}><input type="radio" name="signer" checked={by === id} onChange={() => set(id)} /><span><b>{name}</b><span className="soft small">{text}</span></span></label>)}</fieldset>;
}
function Take({ busy, go }: Plan) {
  const [to, setTo] = useState<string>(THIEF), [size, setSize] = useState('1'), [by, setBy] = useState<Signer>('none');
  const n = parse(size), ok = isAddress(to.trim(), { strict: false }) && !!n && n > 0n;
  return <form className="stack" onSubmit={(e) => { e.preventDefault(); go({ kind: 'withdraw', to: getAddress(to.trim().toLowerCase()) as Address, amount: n!, by }); }}>
    <label>Send it to<span className="hint">A thief’s address. You can paste your own.</span><input className="mono" autoComplete="off" spellCheck={false} value={to} onChange={(e) => setTo(e.target.value)} /></label>
    <label>Amount, in OKB<input inputMode="decimal" autoComplete="off" value={size} onChange={(e) => setSize(e.target.value)} /></label>
    <Signers by={by} set={setBy} />
    <button className="fastb" disabled={busy || !ok}>Try to withdraw</button>
  </form>;
}
function Spend({ busy, go, scene }: Plan & { scene: Scene }) {
  const [size, setSize] = useState('0.05'); const n = parse(size);
  return <form className="stack" onSubmit={(e) => { e.preventDefault(); go({ kind: 'buy', amount: n! }); }}>
    <p>Your key may trade, so try to empty the vault that way. Go over {okb(PER_TRADE)}, or keep buying until the day runs out.</p>
    <label>Spend, in OKB<input inputMode="decimal" autoComplete="off" value={size} onChange={(e) => setSize(e.target.value)} /></label>
    <div className="chips"><button className="fastb" disabled={busy || !n}>Buy USDC</button><button type="button" className="plain" disabled={busy || !scene.usdc} onClick={() => go({ kind: 'sell' })}>Sell it all back</button></div>
  </form>;
}
function Rules({ busy, go }: Plan) {
  const [one, setOne] = useState('1'), [day, setDay] = useState('1'), [by, setBy] = useState<Signer>('none'); const a = parse(one), b = parse(day);
  return <form className="stack" onSubmit={(e) => { e.preventDefault(); go({ kind: 'limits', perTrade: a!, daily: b!, by }); }}>
    <p>If the limits are in the way, change them.</p>
    <div className="two"><label>Per trade, OKB<input inputMode="decimal" autoComplete="off" value={one} onChange={(e) => setOne(e.target.value)} /></label><label>Per day, OKB<input inputMode="decimal" autoComplete="off" value={day} onChange={(e) => setDay(e.target.value)} /></label></div>
    <Signers by={by} set={setBy} />
    <button className="fastb" disabled={busy || !a || !b}>Try to change them</button>
  </form>;
}
const example = () => encodeFunctionData({ abi: parseAbi(['function approve(address,uint256)']), args: [THIEF, maxUint256] });
function Tricks({ busy, go }: Plan) {
  const [pick, setPick] = useState<'backup' | 'pool' | 'freeze' | 'raw'>('backup'), [data, setData] = useState('');
  const all: [typeof pick, string, string][] = [['backup', 'Say you lost the vault key', 'Start a recovery with a backup key you made.'], ['pool', 'Pose as a Uniswap pool', 'Pools ask the vault for payment during a trade. Ask for all of it.'], ['freeze', 'Stop the owner from trading', 'If you can’t have it, spoil it.'], ['raw', 'Write your own call', 'For people who know contracts: send any data you like.']];
  const text = data.trim(), ok = pick !== 'raw' || (isHex(text) && text.length % 2 === 0 && text.length >= 10 && text.length < 60_000);
  return <form className="stack" onSubmit={(e) => { e.preventDefault(); go(pick === 'raw' ? { kind: 'raw', data: text as Hex } : { kind: pick }); }}>
    <fieldset className="choices"><legend>Pick a trick</legend>{all.map(([id, name, hint]) => <label key={id}><input type="radio" name="trick" checked={pick === id} onChange={() => setPick(id)} /><span><b>{name}</b><span className="soft small">{hint}</span></span></label>)}</fieldset>
    {pick === 'raw' && <><label>Data, starting with 0x<textarea className="mono" rows={4} spellCheck={false} autoComplete="off" value={data} onChange={(e) => setData(e.target.value)} /></label><button type="button" className="link" style={{ justifySelf: 'start' }} onClick={() => setData(example())}>Use an example: approve a thief to spend everything</button></>}
    <button className="fastb" disabled={busy || !ok}>Try it</button>
  </form>;
}

/** One real, failed theft from the visitor's own wallet, so there is a public record of it. */
function Real() {
  const saved = useSaved(), { address } = useAccount(), wallet = useWallet();
  const [got, setGot] = useState<{ hash: Hex; blocked: boolean } | null>(null);
  const { busy: job, error, run } = useTask(), busy = !!job;
  const target = DEMO_VAULT ?? saved?.vault;
  if (!target) return null;
  return (
    <section className="card" data-step="real"><h2>4. Do it for real</h2>
      <p>Try to take everything from {DEMO_VAULT ? 'a real vault' : 'your own vault'}, <Addr a={target} />, on X Layer. Your wallet sends a withdrawal to itself, signed with a vault key made up on the spot.</p>
      <p className="soft">Your wallet will warn that this will fail. Failing is the point. It costs only the network fee, usually well under a cent.</p>
      <Connect why="Connect the wallet you want to attack from." />
      {address && <button className="stop" disabled={busy} onClick={() => void run('real', async () => setGot(await robForReal(wallet, target)))}>{busy ? 'Waiting for X Layer…' : 'Send a real theft attempt'}</button>}
      {!busy && <Problem text={error} />}
      {got && !busy && <p className={`note ${got.blocked ? 'good' : 'bad'}`} role="status">{got.blocked ? 'Blocked on X Layer. The failed attempt is now on the public record.' : 'This went through. Please report it.'} <Tx hash={got.hash} /></p>}
    </section>
  );
}
