import type { Address, Hex } from 'viem';
import { FACTORY } from './chain';
import type { Box } from './keys';

export type Done = { hash: Hex; at: number; buy: boolean; token: Address; symbol: string; decimals: number; amountIn: string; amountOut: string; byVaultKey: boolean };
export type Saved = {
  wallet: Address;
  vault: Address;
  /** Kept readable so that trades need no pop-up. It cannot withdraw. */
  tradingKey: Hex;
  /** The vault key's seed, encrypted with the person's password. */
  box: Box;
  history: Done[];
  /** Tokens moved in from a wallet. The vault keeps no list of those itself. */
  brought?: Address[];
};

const NAME = `moat:${FACTORY ?? 'none'}`;
const listeners = new Set<() => void>();
let cached: { raw: string | null; value: Saved | null } = { raw: null, value: null };

export function load(): Saved | null {
  const raw = localStorage.getItem(NAME);
  if (raw !== cached.raw) cached = { raw, value: raw ? JSON.parse(raw) : null };
  return cached.value;
}
export function save(value: Saved | null) {
  if (value) localStorage.setItem(NAME, JSON.stringify(value));
  else localStorage.removeItem(NAME);
  listeners.forEach((f) => f());
}
export const bring = (token: Address) => patch({ brought: [token, ...(load()?.brought ?? []).filter((t) => t !== token)].slice(0, 60) });
export const patch = (p: Partial<Saved>) => { const s = load(); if (s) save({ ...s, ...p }); };
export function subscribe(f: () => void) {
  listeners.add(f);
  addEventListener('storage', f);
  return () => { listeners.delete(f); removeEventListener('storage', f); };
}
