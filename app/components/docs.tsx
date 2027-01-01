'use client';
import { isApproved, keyOf, requestApproval } from 'moat-key';
import Link from 'next/link';
import { useState } from 'react';
import { getAddress, isAddress, type Address } from 'viem';
import { DEMO_VAULT, FACTORY, IS_LOCAL, client } from '@/lib/chain';
import { Plain } from '@/lib/errors';
import { vaultAbi } from '@/lib/generated';
import { useSaved, useTask } from '@/lib/use';
import { Addr, Problem } from './ui';

// Stand-ins for two other apps. Any address will do: it only names who the approval is for.
const APP: Address = '0x000000000000000000000000000000000000a11c', OTHER: Address = '0x000000000000000000000000000000000000beef';

const web = `import { createPublicClient, http } from 'viem';
import { isApproved, keyOf, requestApproval } from 'moat-key';

const client = createPublicClient({
  transport: http('https://rpc.xlayer.tech'),
});
const app = '0xYourAppAddress'; // your contract, or an address you control

// 1. Does this wallet have a post-quantum key?
const key = await keyOf(client, wallet); // a hash, or null

// 2. Ask its owner. Call this from a click: it opens Moat.
const message = \`Change my payout address. Code \${crypto.randomUUID()}\`;
const proof = await requestApproval({ app, message });

// 3. Have X Layer check the signature.
const ok = await isApproved(client, { wallet, app, message }, proof);`;
const solidity = `interface IMoat {
    function keyOf(address wallet) external view returns (bytes32);
    function isAuthorized(
        address wallet, address app, bytes32 digest,
        bytes calldata pk, bytes calldata sig
    ) external view returns (bool);
}

require(
    MOAT.isAuthorized(wallet, address(this), digest, pk, sig),
    "not approved"
);`;
const Code = ({ text }: { text: string }) => <pre className="code" tabIndex={0}><code>{text}</code></pre>;

export function DocsScreen() {
  return (
    <main style={{ maxWidth: 760 }}>
      <div className="stack"><h1>Use Moat keys in your app</h1>
        <p>Every wallet with a vault is linked to one post-quantum key. Your app can ask that key to approve something important, like a new payout address. A stolen wallet key can’t fake the answer, and the approval can’t touch the vault.</p></div>
      <LookUp /><Ask />
      <section className="stack"><h2>In a web app</h2><Code text={web} /><p className="soft">The package is called <span className="mono">moat-key</span>. It isn’t on npm: take it from <a href="https://github.com/teevincscrypt/moat/tree/main/packages/moat-key">the source code</a>.</p></section>
      <section className="stack"><h2>In a contract</h2><Code text={solidity} />{FACTORY && <p>On X Layer, <span className="mono">MOAT</span> is <span className="mono">{FACTORY}</span>.</p>}</section>
      <section className="card"><h2>What your app must do itself</h2><ul style={{ paddingLeft: 20 }} className="stack">
        <li><b>Accept each approval once.</b> Moat doesn’t remember them. Put a one-time code and an expiry in the message, and check both.</li>
        <li><b>Check the message you expect</b>, not the one that comes back.</li>
        <li><b>Look the key up again when it matters.</b> The owner can replace it at any time.</li></ul>
        <p className="soft">Moat isn’t audited. The key and its signature are post-quantum. The rest of X Layer isn’t.</p></section>
    </main>
  );
}

function LookUp() {
  const [text, setText] = useState(''), [got, setGot] = useState<{ wallet: Address; key: string | null } | null>(null);
  const { busy, error, run } = useTask();
  const typed = text.trim(), ok = isAddress(typed, { strict: false });
  const find = (w: Address) => run('find', async () => { setGot(null); setGot({ wallet: w, key: await keyOf(client, w, FACTORY!) }); });
  if (!FACTORY) return null;
  return (
    <form className="card" onSubmit={(e) => { e.preventDefault(); void find(getAddress(typed.toLowerCase())); }}><h2>Look up a wallet’s key</h2>
      <label>Wallet address<input className="mono" autoComplete="off" spellCheck={false} placeholder="0x…" value={text} onChange={(e) => setText(e.target.value)} /></label>
      <div className="chips"><button disabled={!!busy || !ok}>{busy ? 'Reading X Layer…' : 'Look it up'}</button>
        {DEMO_VAULT && <button type="button" className="plain" disabled={!!busy} onClick={() => void client.readContract({ address: DEMO_VAULT!, abi: vaultAbi, functionName: 'owner' }).then((w) => { setText(w); return find(w); }).catch(() => {})}>Use our test wallet</button>}</div>
      <Problem text={error} />
      {got && <p className="note" role="status">{got.key ? <><span className="mono">keyOf</span> says this wallet trusts the key<br /><span className="mono">{got.key}</span></> : 'This wallet has no Moat key.'}</p>}
    </form>
  );
}

function Ask() {
  const saved = useSaved();
  const [got, setGot] = useState<{ message: string; here: boolean; there: boolean } | null>(null);
  const { busy, error, run } = useTask();
  const ask = () => run('ask', async () => {
    setGot(null);
    const message = `Test from the Moat docs page. Code ${crypto.randomUUID().slice(0, 8)}`, wallet = saved!.wallet;
    const proof = await requestApproval({ app: APP, message, site: location.origin }).catch((e: Error) => { throw new Plain(e.message); });
    const [here, there] = await Promise.all([APP, OTHER].map((app) => isApproved(client, { wallet, app, message }, proof, FACTORY!)));
    setGot({ message, here, there });
  });
  return (
    <section className="card key"><h2>Try an approval</h2>
      <p>This page plays the other app. It asks your vault key to approve a test message, then X Layer checks the signature. It’s free and sends no transaction.</p>
      {saved ? <button disabled={!!busy} onClick={() => void ask()}>{busy ? 'Waiting for your approval…' : 'Ask my vault key'}</button> : <p className="note">You need a vault on this device. <Link href="/open/">Open a vault</Link></p>}
      <Problem text={error} />
      {got && <div className="note" role="status"><p>“{got.message}”</p><dl style={{ marginTop: 10 }}><dt>Checked by the app it was for, <Addr a={APP} /></dt><dd className={got.here ? 'up' : 'down'}>{got.here ? 'Approved' : 'Refused'}</dd><dt>The same approval, shown to another app</dt><dd className={got.there ? 'up' : 'down'}>{got.there ? 'Approved' : 'Refused'}</dd></dl>{IS_LOCAL && <p className="soft small">This local copy accepts any signature. X Layer itself refuses the second one.</p>}</div>}
    </section>
  );
}
