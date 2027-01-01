'use client';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { getAddress, isAddress, type Address } from 'viem';
import { useAccount } from 'wagmi';
import { client } from '@/lib/chain';
import { explain } from '@/lib/errors';
import { firstKey, look } from '@/lib/exposed';
import { okb } from '@/lib/format';
import { findBags } from '@/lib/move';
import { useReady, useSaved } from '@/lib/use';
import { Addr, Problem, Tx } from './ui';

/** The address goes behind a # in the link. That part never leaves the browser. */
export function CheckBox({ start = '', onDone }: { start?: string; onDone?: (a: Address) => void }) {
  const router = useRouter(), { address } = useAccount();
  const [text, setText] = useState(start);
  const ok = isAddress(text.trim(), { strict: false });
  const go = (a: string) => { const who = getAddress(a.trim().toLowerCase()); setText(who); if (onDone) onDone(who); else router.push(`/check/#${who}`); };
  return (
    <form className="lookup" onSubmit={(e) => { e.preventDefault(); if (ok) go(text); }}>
      <input className="mono" aria-label="Wallet address" autoComplete="off" spellCheck={false} placeholder="0x… any X Layer address" value={text} onChange={(e) => setText(e.target.value)} />
      <div className="chips"><button disabled={!ok}>Check this wallet</button>{address && <button type="button" className="plain" onClick={() => go(address)}>Check mine</button>}</div>
    </form>
  );
}

export function CheckScreen() {
  const ready = useReady();
  const [who, setWho] = useState<Address | null>(null);
  useEffect(() => {
    const read = () => { const a = location.hash.slice(1); setWho(isAddress(a, { strict: false }) ? getAddress(a.toLowerCase()) : null); };
    read(); addEventListener('hashchange', read); return () => removeEventListener('hashchange', read);
  }, []);
  return (
    <main style={{ maxWidth: 720 }}>
      <div className="stack"><h1>Is your wallet’s key already public?</h1><p>A quantum computer big enough to break a wallet would need its public key first. Most wallets have already given theirs away. Look yours up, free and without connecting anything.</p></div>
      {ready && <CheckBox key={who ?? ''} start={who ?? ''} onDone={(a) => { history.replaceState(null, '', `#${a}`); setWho(a); }} />}
      {who ? <Answer key={who} who={who} /> : <section className="card"><h2>How a key gets out</h2><ol style={{ paddingLeft: 20 }} className="stack"><li>Your address is only a fingerprint of your public key. The key itself stays hidden at first.</li><li>The first time you send something, you sign it. Anyone can work out your public key from that signature.</li><li>It’s on the blockchain from then on. You can’t take it back.</li></ol></section>}
    </main>
  );
}

function Answer({ who }: { who: Address }) {
  const saved = useSaved();
  const [share, setShare] = useState(0);
  const v = useQuery({ queryKey: ['look', who], retry: 2, queryFn: () => look(who) });
  const exposed = v.data?.kind === 'exposed';
  const key = useQuery({ queryKey: ['firstKey', who], enabled: exposed, retry: 1, staleTime: Infinity, queryFn: () => firstKey(who, setShare) });
  const funds = useQuery({ queryKey: ['funds', who], enabled: exposed, staleTime: 60_000, queryFn: async () => { const [balance, found] = await Promise.all([client.getBalance({ address: who }), findBags(who)]); return { balance, tokens: found.bags.length }; } });
  if (v.error) return <Problem text={explain(v.error)} />;
  if (!v.data) return <p className="soft" role="status">Reading X Layer…</p>;

  if (v.data.kind === 'vault') return <section className="card key answer" role="status"><h2>This one is behind a moat</h2><p>It’s a Moat vault. Only a post-quantum key can withdraw from it. Its trading key is an ordinary one, and the daily limit caps what that key can put at risk.</p></section>;
  if (v.data.kind === 'contract') return <section className="card answer" role="status"><h2>That’s a contract</h2><p>It has no key of its own. What matters is who controls it. Try the address of a wallet.</p></section>;
  if (!exposed) return <section className="card answer" role="status"><h2>Not on X Layer yet</h2><p>This address has never sent anything here, so X Layer hasn’t seen its public key.</p><p>That isn’t a clean bill of health. If you used the same address on another chain, or signed a message on a website, the key may already be out. It also becomes public the first time you send something here.</p></section>;

  const post = `https://x.com/intent/post?${new URLSearchParams({ text: 'I looked up my X Layer wallet. Its public key is already on-chain for anyone to see, and that’s what a future quantum computer would need.\n\nCheck yours, free and without connecting a wallet:', url: 'https://moattrade.vercel.app/check/' })}`;
  return (
    <>
      <section className="stack answer" aria-live="polite">
        <h2>Yes. This key is public.</h2>
        {key.data ? <><p>Here it is. Your browser just worked it out from the first transaction this wallet sent, on {new Date(key.data.at).toLocaleDateString(undefined, { dateStyle: 'long' })}. Anyone can do the same.</p>
          <p className="pubkey" aria-label="The public key">{key.data.publicKey.slice(4).match(/.{8}/g)!.map((part, i) => <span key={i} style={{ '--i': i } as React.CSSProperties}>{part}</span>)}</p>
          <p className="soft"><Tx hash={key.data.hash}>See the transaction that gave it away</Tx></p></>
          : key.isPending ? <><p role="status">Looking for the transaction that gave it away…</p><div className="hunt" aria-hidden="true"><i style={{ width: `${Math.max(4, share * 100)}%` }} /></div></>
          : <p>This wallet’s transaction count on X Layer is {v.data.kind === 'exposed' ? v.data.sent : 0}, and each signature gives the key away. We couldn’t fetch the first one to show you right now.</p>}
      </section>
      <section className="card"><h2>What that means</h2>
        <p><b>Today, nothing.</b> No computer can turn a public key into a private key. A large enough quantum computer could, and nobody knows when one will exist.</p>
        <p>If that day comes, it could take whatever this key guards.{funds.data && (funds.data.balance > 0n || funds.data.tokens > 0) ? <> Right now that’s <b>{okb(funds.data.balance)}</b>{funds.data.tokens > 0 && <> and <b>{funds.data.tokens} token{funds.data.tokens > 1 ? 's' : ''}</b> we recognise</>}.</> : ''} You can’t hide the key again, but you can move your money away from it.</p></section>
      <section className="card key"><h2>Put it behind the moat</h2>
        <p>In a Moat vault, only a post-quantum key can withdraw. You can move in OKB and tokens you already hold.</p>
        <div className="chips">{saved ? <Link className="button" href="/move/">Move tokens in</Link> : <Link className="button" href="/open/">Open a vault</Link>}<a className="button plain" href={post} target="_blank" rel="noreferrer">Share on X</a></div>
        <p className="soft small">Only the permission to withdraw is post-quantum. The tokens and X Layer itself aren’t yet, and Moat isn’t audited. Sharing doesn’t include your address.</p></section>
      <p className="soft small">Checked for <Addr a={who} /> on X Layer. Your browser asks X Layer directly, and we don’t see or keep the address.</p>
    </>
  );
}
