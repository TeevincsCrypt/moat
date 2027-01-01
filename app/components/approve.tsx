'use client';
import { appDigest, digestOf } from 'moat-key';
import { useState } from 'react';
import { getAddress, isAddress } from 'viem';
import { withKey } from '@/lib/actions';
import { FACTORY, client } from '@/lib/chain';
import { Plain } from '@/lib/errors';
import { vaultAbi } from '@/lib/generated';
import { useTask } from '@/lib/use';
import { Addr, Copy, NeedVault, Password, Problem } from './ui';

/** The request in the address bar, or why it can't be shown safely. */
function request() {
  const q = new URLSearchParams(location.search), app = q.get('app') ?? '', message = q.get('message') ?? '';
  if (!isAddress(app, { strict: false })) return 'This link does not say which app is asking.';
  // Hidden or direction-changing characters could make the text read differently from what gets signed.
  if (!message.trim() || message.length > 1000 || /[^\P{C}\n]/u.test(message)) return 'The message in this link is empty, too long, or has hidden characters in it.';
  let origin: string | null = null;
  try { const u = new URL(q.get('origin') ?? ''); if (u.protocol === 'https:' || u.hostname === 'localhost') origin = u.origin; } catch { /* no site to answer: the approval can be copied */ }
  return { app: getAddress(app.toLowerCase()), message, origin };
}

export const ApproveScreen = () => <NeedVault>{(saved) => <Approve saved={saved} />}</NeedVault>;

function Approve({ saved }: { saved: Parameters<typeof withKey>[0] }) {
  const [asked] = useState(request), [answer, setAnswer] = useState<string | null>(null);
  const { busy, error, run } = useTask();
  if (typeof asked === 'string') return <main><h1>Nothing to approve</h1><p>{asked}</p></main>;
  const reply = asked.origin && window.opener ? asked.origin : null;
  const approve = (password: string) => run('approve', () => withKey(saved, password, async (key) => {
    if ((await client.readContract({ address: saved.vault, abi: vaultAbi, functionName: 'keyHash' })) !== key.hash) throw new Plain('This vault now has a different vault key. Restore it with the newest recovery phrase.');
    const approval = { wallet: saved.wallet, app: asked.app, message: asked.message, publicKey: key.publicKey, signature: key.sign(appDigest(saved.wallet, asked.app, digestOf(asked.message), FACTORY!)) };
    setAnswer(JSON.stringify(approval));
    if (reply) (window.opener as Window).postMessage({ type: 'moat:approval', ...approval }, reply);
  }));
  return (
    <main>
      <h1>{answer ? 'Approved' : 'Approve this?'}</h1>
      {!answer && <p>{reply ? <><b>{new URL(reply).host}</b> wants your vault key to approve this:</> : 'An app wants your vault key to approve this:'}</p>}
      <section className="card"><p style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{asked.message}</p>
        <dl><dt>For the app</dt><dd><Addr a={asked.app} /></dd><dt>As the wallet</dt><dd><Addr a={saved.wallet} /></dd></dl></section>
      {answer ? <><p className="note good">{reply ? `Sent to ${new URL(reply).host}. You can close this window.` : 'Copy it back to the app that asked.'}</p>{!reply && <Copy text={answer} label="Copy the approval" />}</>
        : <div className="card key"><p>This can’t withdraw or change anything in your vault. It does tell that app that you agreed, so only approve it if you asked for it yourself.</p><Password button="Approve" busy={!!busy} onDone={(p) => void approve(p)} /><Problem text={error} /></div>}
    </main>
  );
}
