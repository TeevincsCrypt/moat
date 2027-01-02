'use client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { http } from 'viem';
import { WagmiProvider, createConfig, injected } from 'wagmi';
import { FACTORY, IS_LOCAL, RPC, xlayer } from '@/lib/chain';
import { useSaved } from '@/lib/use';

const wagmi = createConfig({ chains: [xlayer], connectors: [injected()], transports: { [xlayer.id]: http(RPC) }, ssr: true });

const mine = [['/trade/', 'Trade'], ['/vault/', 'Vault'], ['/withdraw/', 'Withdraw'], ['/safety/', 'Safety']];
const visitor = [['/trade/', 'Trade'], ['/steal/', 'Try to steal it'], ['/check/', 'Key check']];
const more = [['/stats/', 'Stats'], ['/docs/', 'For other apps'], ['https://github.com/teevincscrypt/moat', 'Source code']];

function Links({ list }: { list: string[][] }) {
  const path = usePathname();
  return list.map(([href, name]) => <Link key={href} href={href} aria-current={path === href ? 'page' : undefined}>{name}</Link>);
}

/** Everything in one list, for screens too narrow for a row of links. */
function Menu({ list }: { list: string[][] }) {
  const box = useRef<HTMLDetailsElement>(null), path = usePathname();
  useEffect(() => {
    const close = () => { if (box.current) box.current.open = false; };
    const away = (e: Event) => { if (!box.current?.contains(e.target as Node)) close(); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape' && box.current?.open) { close(); box.current.querySelector('summary')?.focus(); } };
    close(); document.addEventListener('pointerdown', away); document.addEventListener('keydown', key);
    return () => { document.removeEventListener('pointerdown', away); document.removeEventListener('keydown', key); };
  }, [path]);
  return <details className="menu" ref={box}><summary>Menu</summary><nav aria-label="Menu" onClick={(e) => { if ((e.target as Element).closest('a')) box.current!.open = false; }}><Links list={list} /></nav></details>;
}

function Shell({ children }: { children: ReactNode }) {
  const saved = useSaved();
  const list = [...(saved ? mine : visitor), ...more], asking = usePathname().startsWith('/approve'); // that page opens as a small window
  return (
    <>
      <header className="bar">
        <Link href="/" className="logo">
          <img src="/logo.svg" width="42" height="32" alt="" />
          Moat
        </Link>
        <nav className="wide"><Links list={list} /></nav>
        {!saved && <Link href="/open/" className="button">Open a vault</Link>}
        {!asking && <Menu list={saved ? [...list, ['/steal/', 'Try to steal it'], ['/check/', 'Key check']] : [...list, ['/open/', 'Open a vault']]} />}
      </header>
      {IS_LOCAL && <div className="note warn" style={{ borderRadius: 0, textAlign: 'center' }}>Local copy of X Layer. This is play money.</div>}
      {children}
      {saved && !asking && <nav className="tabs app" aria-label="Your vault"><Links list={mine} /></nav>}
      <footer>
        <p>Moat is not audited. Only put in what you can afford to lose. <Link href="/steal/">Try to steal it</Link> · <Link href="/check/">Check a wallet</Link> · <Link href="/stats/">Stats</Link> · <Link href="/open/">Open a vault</Link> · <Link href="/restore/">Restore a vault</Link> · <Link href="/docs/">For other apps</Link> · <a href="https://github.com/teevincscrypt/moat">Source code</a></p>
      </footer>
    </>
  );
}

export function Frame({ children }: { children: ReactNode }) {
  const [queries] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: 1, staleTime: 5_000 } } }));
  return <WagmiProvider config={wagmi}><QueryClientProvider client={queries}><Shell>{children}</Shell></QueryClientProvider></WagmiProvider>;
}

export function NotLaunched() {
  return FACTORY ? null : (
    <div className="note warn">Moat is not live on X Layer mainnet yet, so vaults cannot be opened. You can already <Link href="/steal/">try to steal from a practice vault</Link>.</div>
  );
}
