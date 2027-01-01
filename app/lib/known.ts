import { getAddress, type Address } from 'viem';

/** Tokens whose address we matched with what the issuer publishes. Checked January 1, 2027. */
const KNOWN: { address: Address; symbol: string; issuer: string; source: string }[] = [
  { address: '0xB6CEceAB302E2E4948951eE7843FC24E92933061', symbol: 'USDC', issuer: 'Circle', source: 'https://developers.circle.com/stablecoins/usdc-contract-addresses' },
].map((k) => ({ ...k, address: getAddress(k.address.toLowerCase()) }));

const DAY = 86_400_000;
export type Label = { kind: 'verified'; issuer: string; source: string } | { kind: 'copy'; of: string; issuer: string } | { kind: 'new' } | null;

/** `firstPool` is when its oldest known pool opened. Names can be copied, so only the address counts. */
export function labelOf(token: Address, symbol: string, firstPool?: number): Label {
  const real = KNOWN.find((k) => k.address === getAddress(token));
  if (real) return { kind: 'verified', issuer: real.issuer, source: real.source };
  const same = KNOWN.find((k) => k.symbol === symbol.normalize('NFKC').replace(/[^\p{L}\p{N}]/gu, '').toUpperCase());
  if (same) return { kind: 'copy', of: same.symbol, issuer: same.issuer };
  return firstPool && Date.now() - firstPool < 2 * DAY ? { kind: 'new' } : null;
}
