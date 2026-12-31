import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { Frame } from '@/components/frame';
import { MARKET, RPC } from '@/lib/chain';
import './globals.css';

export const metadata: Metadata = {
  title: { default: 'Moat', template: '%s · Moat' },
  description: 'Trade fast with one key; withdraw only with another. A trading vault on X Layer with post-quantum withdrawals.',
};
export const viewport: Viewport = { themeColor: '#061315', width: 'device-width', initialScale: 1 };

// The page may only talk to its own site, X Layer and the chart service, so injected code has nowhere useful to send a key.
const csp = `default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self' ${new URL(RPC).origin} ${MARKET}; object-src 'none'; base-uri 'none'; form-action 'none'`;

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>{process.env.NODE_ENV === 'production' && <meta httpEquiv="Content-Security-Policy" content={csp} />}</head>
      <body><Frame>{children}</Frame></body>
    </html>
  );
}
