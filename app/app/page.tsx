import Link from 'next/link';

function Drawing() {
  const t = { fontFamily: 'inherit', fontSize: 15, fontWeight: 600 };
  return (
    <svg className="moat" viewBox="0 0 440 400" role="img" aria-label="A vault surrounded by water. The trading key crosses to the market and back. Only the vault key opens the way out.">
      <rect x="70" y="50" width="300" height="300" rx="22" fill="none" stroke="#17707b" strokeWidth="54" />
      <rect x="84" y="64" width="272" height="272" rx="14" fill="none" stroke="#2a8b95" strokeWidth="2" />
      <rect x="57" y="37" width="326" height="326" rx="30" fill="none" stroke="#2a8b95" strokeWidth="2" />
      <rect x="128" y="108" width="184" height="184" rx="4" fill="#e9eeec" />
      <text x="220" y="196" textAnchor="middle" fill="#0c2427" style={{ ...t, fontSize: 24, fontWeight: 700 }}>Your OKB</text>
      <text x="220" y="220" textAnchor="middle" fill="#4c6467" style={{ ...t, fontWeight: 500 }}>and tokens</text>
      <g className="boat"><rect x="322" y="150" width="112" height="34" rx="6" fill="#f0aa3c" /><text x="378" y="172" textAnchor="middle" fill="#2b1a00" style={t}>Trading key</text></g>
      <rect x="164" y="328" width="112" height="60" fill="#0a363d" /><rect x="170" y="334" width="100" height="40" rx="6" fill="none" stroke="#a9d3d3" strokeWidth="2" />
      <text x="220" y="359" textAnchor="middle" fill="#fff" style={t}>Vault key</text>
    </svg>
  );
}

export default function Home() {
  return (
    <>
      <section className="hero"><div>
        <div className="stack" style={{ gap: 22 }}>
          <h1>Trade fast with one key. Withdraw only with another.</h1>
          <p>Moat is your own trading vault on X Layer. If your trading key leaks, the thief can’t withdraw. Only your vault key can, and it is built to resist quantum computers.</p>
          <div className="chips"><Link className="button fastb" href="/steal/">Try to steal it</Link><Link className="button plain" href="/open/">Open a vault</Link></div>
        </div>
        <Drawing />
      </div></section>
      <main className="wide landing">
        <section className="stack" style={{ gap: 22 }}>
          <h2>Two keys, two jobs</h2>
          <div className="two">
            <div className="card fast"><h3>Trading key</h3><p>Lives in your browser, so buying and selling needs no wallet pop-up.</p>
              <ul className="tick"><li>Swaps OKB for tokens and back</li><li>Stops at your per-trade and daily limits</li><li>Has no way to withdraw or send your money anywhere</li></ul></div>
            <div className="card key"><h3>Vault key</h3><p>A post-quantum key (ML-DSA-65). X Layer itself checks every signature.</p>
              <ul className="tick"><li>Withdraws, with your password</li><li>Changes limits and replaces keys</li><li>Approves trades above your limits</li></ul></div>
          </div>
          <p>The wallet you open the vault with can freeze trading in an emergency. It can’t withdraw.</p>
        </section>
        <section className="stack" style={{ gap: 22 }}>
          <h2>Open one in a few minutes</h2>
          <ol className="steps">
            <li><h3>Write down 24 words</h3><p className="soft">They are your vault key. They never leave your device.</p></li>
            <li><h3>Choose your limits</h3><p className="soft">How much one trade, and one day, may put at risk.</p></li>
            <li><h3>Send one transaction</h3><p className="soft">It opens the vault, makes your first deposit and switches trading on.</p></li>
          </ol>
        </section>
        <section className="two">
          <div className="stack"><h2>What Moat does not promise</h2><p>A stolen trading key can still make bad trades on purpose. Your daily limit caps that loss, measured by what you paid.</p></div>
          <ul className="tick"><li>Profit you haven’t taken yet is not covered by the limit.</li><li>Two daily limits can fall close together, just before and after a new day starts.</li><li>The trading key, X Layer and the tokens are not quantum-safe. The permission to withdraw is.</li><li>If you lose your 24 words and have no backup key, nobody can recover the vault.</li><li>The contracts are tested but not audited.</li></ul>
        </section>
        <section className="stack"><h2>Costs</h2><p>0.25% of each trade, taken in OKB by the contract. Opening, depositing and withdrawing cost only X Layer’s network fee, usually well under a cent.</p>
          <div className="chips"><Link className="button" href="/open/">Open a vault</Link><Link className="button plain" href="/restore/">Restore a vault</Link></div></section>
      </main>
    </>
  );
}
