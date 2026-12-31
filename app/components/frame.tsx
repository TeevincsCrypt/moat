'use client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import { http } from 'viem';
import { WagmiProvider, createConfig, injected } from 'wagmi';
import { FACTORY, IS_LOCAL, RPC, xlayer } from '@/lib/chain';
import { useSaved } from '@/lib/use';

const wagmi = createConfig({ chains: [xlayer], connectors: [injected()], transports: { [xlayer.id]: http(RPC) }, ssr: true });

const mine = [['/trade/', 'Trade'], ['/vault/', 'Vault'], ['/withdraw/', 'Withdraw'], ['/safety/', 'Safety']];
const visitor = [['/trade/', 'Trade'], ['/steal/', 'Try to steal it'], ['/stats/', 'Stats'], ['/open/', 'Open a vault']];

function Links({ list }: { list: string[][] }) {
  const path = usePathname();
  return list.map(([href, name]) => <Link key={href} href={href} aria-current={path === href ? 'page' : undefined}>{name}</Link>);
}

function Shell({ children }: { children: ReactNode }) {
  const saved = useSaved();
  const list = saved ? mine : visitor;
  return (
    <>
      <header className="bar">
        <Link href="/" className="logo">
          <svg width="30" height="30" viewBox="0 0 28 28" aria-hidden="true"><rect x="3" y="3" width="22" height="22" rx="6" fill="none" stroke="var(--sea)" strokeWidth="4" /><rect x="10" y="10" width="8" height="8" rx="2" fill="var(--amber)" /></svg>
          Moat
        </Link>
        <nav className={saved ? 'app' : ''}><Links list={saved ? list : list.slice(0, 3)} /></nav>
        {!saved && <Link href="/open/" className="button">Open a vault</Link>}
      </header>
      {IS_LOCAL && <div className="note warn" style={{ borderRadius: 0, textAlign: 'center' }}>Local copy of X Layer. This is play money.</div>}
      {children}
      {saved && <nav className="tabs app" aria-label="Your vault"><Links list={list} /></nav>}
      <footer>
        <p>Moat is not audited. Only put in what you can afford to lose. <Link href="/steal/">Try to steal it</Link> · <Link href="/stats/">Stats</Link> · <Link href="/open/">Open a vault</Link> · <Link href="/restore/">Restore a vault</Link> · <a href="https://github.com/teevincscrypt/moat">Source code</a></p>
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
