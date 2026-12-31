import Link from 'next/link';

const Yes = () => <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8.5l3.2 3.2L13 5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></svg>;
const No = () => <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" /></svg>;
const Swap = () => <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M2 5.5h11M10 2.5l3 3-3 3M14 10.5H3M6 7.5l-3 3 3 3" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>;
const Lock = () => <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><rect x="3" y="7" width="10" height="7" rx="2" fill="currentColor" /><path d="M5.2 7V5a2.8 2.8 0 015.6 0v2" fill="none" stroke="currentColor" strokeWidth="1.8" /></svg>;

// The phone and the bars show the practice vault from /steal/: its balance, its limits and what really happens there.
const tries = ['Withdraw it all', 'Forge a signature', 'Make a huge trade', 'Raise the limits', 'Fake a backup key'];

export default function Home() {
  return (
    <main className="landing">
      <section className="hero">
        <div className="copy">
          <span className="pill"><Lock />Post-quantum withdrawals on X Layer</span>
          <h1>Trade fast with one key. Withdraw only with another.</h1>
          <p>Moat is your own trading vault. If your trading key leaks, the thief can’t withdraw. Only your vault key can, and it is built to resist quantum computers.</p>
          <div className="chips"><Link className="button fastb" href="/steal/">Try to steal it</Link><Link className="button plain" href="/open/">Open a vault</Link></div>
          <ul className="ticks"><li><Yes />No pop-up for each trade</li><li><Yes />Your keys stay on your device</li></ul>
        </div>
        <div className="stage" role="img" aria-label="A practice vault holding 1 OKB. Five ways to steal from it are all blocked. The trading key can trade but never withdraw. The vault key can withdraw.">
          <div className="phone" aria-hidden="true">
            <div><span className="soft small">Practice vault</span><p className="total">1 OKB</p></div>
            <div className="limits"><div><b>0.05 OKB</b>most per trade</div><div><b>0.2 OKB</b>most per day</div></div>
            <ul className="tries">{tries.map((t, i) => <li key={t}>{t}<span className="blocked in" style={{ animationDelay: `${0.5 + i * 0.35}s` }}>Blocked</span></li>)}</ul>
          </div>
          <div className="float" aria-hidden="true">
            <div><span className="dot" style={{ background: 'var(--amber)' }}><Swap /></span><b>Trading key</b>Trades. Never withdraws.</div>
            <div><span className="dot" style={{ background: 'var(--sea)' }}><Lock /></span><b>Vault key</b>The only way out.</div>
          </div>
        </div>
      </section>

      <section className="facts" aria-label="Moat in numbers">
        <div><b>1 key</b>can withdraw, and it isn’t the one you trade with</div>
        <div><b>0</b>admin keys: we can’t pause or change your vault</div>
        <div><b>0.25%</b>fee on each trade, none to withdraw</div>
        <div><b>2 days</b>to stop a stolen backup key</div>
      </section>

      <section className="stack" style={{ gap: 40 }}>
        <div className="mid"><h2>Two keys, two jobs</h2><p className="soft">The key you use all day can’t empty the vault. The key that can stays locked until you need it.</p></div>
        <div className="three">
          <div>
            <div className="scene a" aria-hidden="true"><div className="slip"><div className="row"><span className="soft">Spend</span><b>0.02 OKB</b></div><div className="row"><span className="soft">Wallet pop-ups</span><b>None</b></div><div className="go" style={{ background: 'var(--amber)' }}>Buy USDC</div></div></div>
            <div className="words2"><h3>Trading key</h3><p className="soft">Lives in your browser, so buying and selling is quick.</p><ul className="yes"><li><Yes />Swaps OKB for tokens and back</li></ul><ul className="no"><li><No />Can’t withdraw or send your money</li><li><No />Can’t go past your limits</li></ul></div>
          </div>
          <div>
            <div className="scene s" aria-hidden="true"><div className="slip"><div className="row"><span className="soft">Withdraw</span><b>1 OKB</b></div><div className="row"><span className="soft">Password</span><b>••••••••••</b></div><div className="go" style={{ background: 'var(--sea)' }}>Checked by X Layer</div></div></div>
            <div className="words2"><h3>Vault key</h3><p className="soft">A post-quantum key (ML-DSA-65), locked with your password.</p><ul className="yes"><li><Yes />Withdraws your money</li><li><Yes />Changes limits and replaces keys</li><li><Yes />Approves trades above your limits</li></ul></div>
          </div>
          <div>
            <div className="scene b" aria-hidden="true">
              <svg width="176" height="176" viewBox="0 0 176 176"><rect x="12" y="12" width="152" height="152" rx="34" fill="#0a1c1f" stroke="#ffffff1c" strokeWidth="16" /><rect x="12" y="12" width="152" height="152" rx="34" fill="none" stroke="#7fe3cf" strokeWidth="16" strokeLinecap="round" pathLength={100} strokeDasharray="75 100" /><text x="88" y="90" textAnchor="middle" fill="#edf5f2" fontSize="32" fontWeight="600" letterSpacing="-1">0.15</text><text x="88" y="112" textAnchor="middle" fill="#9db7b6" fontSize="14">of 0.2 OKB left</text></svg>
            </div>
            <div className="words2"><h3>Daily limit</h3><p className="soft">You decide how much one day may put at risk.</p><ul className="yes"><li><Yes />Set by you, enforced by the contract</li><li><Yes />Selling what you bought today is free</li><li><Yes />Your wallet can freeze trading, not withdraw</li></ul></div>
          </div>
        </div>
      </section>

      <section className="split">
        <div className="say"><h2>Hand a thief the key. See what happens.</h2><p>Our practice vault gives you its trading key and lets you plan the theft yourself. Every move runs the real contract against live X Layer, as a free simulation.</p><Link className="button fastb" href="/steal/">Try to steal it</Link></div>
        <div className="board"><div role="img" aria-label="Draining the practice vault: four trades of 0.05 OKB go through, the fifth is blocked by the daily limit.">
          <div className="row"><h3>Drain it with many trades</h3><span className="blocked">Daily limit reached</span></div>
          <div className="bars" aria-hidden="true">{[1, 2, 3, 4].map((n) => <div key={n}><i />0.05</div>)}<div className="not"><i />Blocked</div></div>
          <p className="soft small">Practice vault, amounts in OKB. The tokens it bought stay in the vault.</p>
        </div></div>
      </section>

      <section className="split turn">
        <div className="say"><h2>Open one in a few minutes</h2><p>No account and no sign-up. You need a wallet with some OKB on X Layer, and a pen.</p><Link className="button" href="/open/">Open a vault</Link></div>
        <div className="board"><div><ol className="steps">
          <li><span>1</span><h3>Write down 24 words</h3><p className="soft">They are your vault key. They never leave your device.</p></li>
          <li><span>2</span><h3>Choose your limits</h3><p className="soft">How much one trade, and one day, may put at risk.</p></li>
          <li><span>3</span><h3>Send one transaction</h3><p className="soft">It opens the vault, makes your first deposit and switches trading on.</p></li>
        </ol></div></div>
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

      <section className="end mid">
        <h2>Keep the keys apart</h2>
        <p>0.25% of each trade, taken in OKB by the contract. Opening, depositing and withdrawing cost only X Layer’s network fee, usually well under a cent.</p>
        <div className="chips" style={{ justifyContent: 'center' }}><Link className="button" href="/open/">Open a vault</Link><Link className="button plain" href="/restore/">Restore a vault</Link></div>
      </section>
    </main>
  );
}
