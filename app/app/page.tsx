import Link from 'next/link';
import { Proof } from '@/components/proof';

const Yes = () => <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8.5l3.2 3.2L13 5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></svg>;
const No = () => <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" /></svg>;
const Swap = () => <svg width="20" height="20" viewBox="0 0 16 16" aria-hidden="true"><path d="M2 5.5h11M10 2.5l3 3-3 3M14 10.5H3M6 7.5l-3 3 3 3" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>;
const Lock = () => <svg width="20" height="20" viewBox="0 0 16 16" aria-hidden="true"><rect x="3" y="7" width="10" height="7" rx="2" fill="currentColor" /><path d="M5.2 7V5a2.8 2.8 0 015.6 0v2" fill="none" stroke="currentColor" strokeWidth="1.5" /></svg>;
const Chevron = ({ back }: { back?: boolean }) => <svg width="18" height="18" viewBox="0 0 16 16" aria-hidden="true"><path d={back ? 'M10 3L5 8l5 5' : 'M6 3l5 5-5 5'} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>;
const Go = ({ href, children }: { href: string; children: string }) => <Link className="go" href={href}>{children}<i><Chevron /></i></Link>;

// The phone and the bars show the practice vault from /steal/: its balance, its limits and what really happens there.
const tries = ['Withdraw it all', 'Forge a signature', 'Make a huge trade', 'Raise the limits'];

export default function Home() {
  return (
    <main className="landing">
      <section className="hero">
        <div className="top">
          <h1>Trade fast with one key. Withdraw only <span style={{ whiteSpace: 'nowrap' }}><span className="dash" aria-hidden="true" />with another.</span></h1>
          <div className="aside">
            <svg width="38" height="38" viewBox="0 0 38 38" aria-hidden="true"><path d="M19 0v14M19 24v14M0 19h14M24 19h14" stroke="currentColor" strokeWidth="2.6" /></svg>
            <p>Moat is your own trading vault on X Layer. If your trading key leaks, the thief can’t withdraw. Only your vault key can, and it is built to resist quantum computers.</p>
          </div>
          <Go href="/steal/">Try to steal it</Go>
        </div>
        <div className="panel">
          <div className="stat"><span className="dots" aria-hidden="true"><i><Swap /></i><i><Lock /></i></span><p><Proof /></p></div>
          <div className="device" role="img" aria-label="A practice vault holding 1 OKB. Four ways to steal from it are all blocked. In front of it, a card for the vault key, the only key that can withdraw.">
            <div className="phone" aria-hidden="true">
              <div className="row head"><Chevron back /><span>Practice vault</span><Lock /></div>
              <div className="balance"><span>In the vault</span><b>1 OKB</b><div className="row"><span>Most per trade<br /><strong>0.05 OKB</strong></span><span>Most per day<br /><strong>0.2 OKB</strong></span></div></div>
              <ul className="tries">{tries.map((t, i) => <li key={t}>{t}<span className="blocked in" style={{ animationDelay: `${0.5 + i * 0.3}s` }}>Blocked</span></li>)}</ul>
            </div>
            <div className="plate" aria-hidden="true"><div className="row"><span>Vault key</span><Lock /></div><b>MOAT</b></div>
          </div>
          <p className="claim">The key you trade with can’t take the money out.</p>
        </div>
      </section>

      <section className="jobs">
        <h2>Two keys, two jobs</h2>
        <div className="job light">
          <Swap /><h3>Trading key</h3><p>Lives in your browser, so buying and selling is quick, with no wallet pop-ups.</p>
          <ul className="yes"><li><Yes />Swaps OKB for tokens and back</li></ul><ul className="no"><li><No />Can’t withdraw or send your money</li><li><No />Can’t go past your limits</li></ul>
        </div>
        <div className="job deep">
          <Lock /><h3>Vault key</h3><p>A post-quantum key (ML-DSA-65). You keep it as 24 words on paper.</p>
          <ul className="yes"><li><Yes />Withdraws your money</li><li><Yes />Changes limits and replaces keys</li><li><Yes />Approves trades above your limits</li></ul>
        </div>
        <div className="job pale wide">
          <div className="stack"><h3>And a daily limit between them</h3><p>You decide how much one day may put at risk, and the contract enforces it. Selling what you bought today is free. Your wallet can freeze trading, but never withdraw.</p></div>
          <svg width="176" height="176" viewBox="0 0 176 176" role="img" aria-label="An example: 0.15 of 0.2 OKB left today"><rect x="12" y="12" width="152" height="152" rx="34" fill="#fff" stroke="#cfe9e2" strokeWidth="16" /><rect x="12" y="12" width="152" height="152" rx="34" fill="none" stroke="var(--mid)" strokeWidth="16" strokeLinecap="round" pathLength={100} strokeDasharray="75 100" /><text x="88" y="90" textAnchor="middle" fill="var(--ink)" fontSize="32" fontWeight="600" letterSpacing="-1">0.15</text><text x="88" y="112" textAnchor="middle" fill="var(--soft)" fontSize="14">of 0.2 OKB left</text></svg>
        </div>
      </section>

      <section className="split">
        <div className="say"><h2>Hand a thief the key. See what happens.</h2><p>Our practice vault gives you its trading key and lets you plan the theft yourself. Every move runs the real contract against live X Layer, as a free simulation.</p><Go href="/steal/">Try to steal it</Go></div>
        <div className="board" role="img" aria-label="Draining the practice vault: four trades of 0.05 OKB go through, the fifth is blocked by the daily limit.">
          <div className="row"><h3>Drain it with many trades</h3><span className="blocked">Daily limit reached</span></div>
          <div className="bars" aria-hidden="true">{[1, 2, 3, 4].map((n) => <div key={n}><i />0.05</div>)}<div className="not"><i />Blocked</div></div>
          <p className="small">Practice vault, amounts in OKB. The tokens it bought stay in the vault.</p>
        </div>
      </section>

      <section className="stack" style={{ gap: 34 }}>
        <div className="split head2"><h2>Open one in a few minutes</h2><p className="soft">No account and no sign-up. You need a wallet with some OKB on X Layer, and a pen.</p></div>
        <ol className="steps">
          <li><span>1</span><h3>Write down 24 words</h3><p className="soft">They are your vault key. They never leave your device.</p></li>
          <li><span>2</span><h3>Choose your limits</h3><p className="soft">How much one trade, and one day, may put at risk.</p></li>
          <li><span>3</span><h3>Send one transaction</h3><p className="soft">It opens the vault, makes your first deposit and switches trading on.</p></li>
        </ol>
      </section>

      <section className="facts" aria-label="Moat in numbers">
        <div><b>0</b>admin keys: we can’t pause or change your vault</div>
        <div><b>0.25%</b>fee on each trade, none to withdraw</div>
        <div><b>2 days</b>to stop a stolen backup key</div>
      </section>

      <section className="honest">
        <div className="stack"><h2>What Moat does not promise</h2><p className="soft">A stolen trading key can still make bad trades on purpose. Your daily limit caps that loss, measured by what you paid.</p></div>
        <ul>
          <li>Profit you haven’t taken yet is not covered by the limit.</li>
          <li>Two daily limits can fall close together, just before and after a new day starts.</li>
          <li>The trading key, X Layer and the tokens are not quantum-safe. The permission to withdraw is.</li>
          <li>If you lose your 24 words and have no backup key, nobody can recover the vault.</li>
          <li>The contracts are tested but not audited.</li>
        </ul>
      </section>

      <section className="end">
        <h2>Keep the keys apart</h2>
        <div className="stack"><p>0.25% of each trade, taken in OKB by the contract. Opening, depositing and withdrawing cost only X Layer’s network fee, usually well under a cent.</p>
          <div className="chips"><Link className="button" href="/open/">Open a vault</Link><Link className="button plain" href="/restore/">Restore a vault</Link></div></div>
      </section>
    </main>
  );
}
