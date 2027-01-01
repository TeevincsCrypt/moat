// Prices, charts and recent trades, for looking at only. They come from GeckoTerminal's public service. Nothing here
// decides what a trade pays: that is always a fresh quote from X Layer itself.
import { getAddress, zeroAddress, type Address, type Hex } from 'viem';
import { MARKET, WOKB } from './chain';
import { Plain } from './errors';

export type Market = {
  token: Address; symbol: string;
  pool: Hex; dex: string; createdAt: number;
  price: number | null; liquidity: number; volume: number;
  /** Not known when the pool lists this token second. */
  fdv: number | null; change: { m5: number; h1: number; h6: number; h24: number } | null;
  buys: number; sells: number;
};
export type Candle = { time: number; open: number; high: number; low: number; close: number; volume: number };
export type Print = { hash: Hex; at: number; buy: boolean; usd: number; amount: number; price: number; who: Address };

/** New pools of this launchpad turn away vaults, so its tokens are not listed. */
export const CLOSED_HOOKS = ['0xb217f1301665414191b3daa4758ea02d7cb9c8c0'];

type Raw = {
  attributes: { address: Hex; name: string; pool_created_at: string; base_token_price_usd: string; quote_token_price_usd: string; token_price_usd?: string; fdv_usd: string | null; reserve_in_usd: string | null;
    price_change_percentage: Record<string, string>; volume_usd: Record<string, string>; transactions: Record<string, { buys: number; sells: number }> };
  relationships: Record<'base_token' | 'quote_token' | 'dex', { data: { id: string } }>;
};
type Listing = { data: Raw[]; included?: { id: string; attributes: { symbol?: string } }[] };

// The service allows a few dozen requests a minute, so several parts of a page asking the same thing share one answer.
const recent = new Map<string, { at: number; answer: Promise<unknown> }>();
function get<T>(path: string): Promise<T> {
  const had = recent.get(path);
  if (had && Date.now() - had.at < 15_000) return had.answer as Promise<T>;
  const answer = ask<T>(path);
  recent.set(path, { at: Date.now(), answer });
  answer.catch(() => recent.delete(path));
  return answer;
}
async function ask<T>(path: string): Promise<T> {
  const r = await fetch(`${MARKET}/api/v2/networks/x-layer/${path}`, { headers: { accept: 'application/json' }, referrerPolicy: 'no-referrer', credentials: 'omit', signal: AbortSignal.timeout(10_000) }).catch(() => { throw new Plain('The chart service can’t be reached. Trading still works.'); });
  if (r.status === 429) throw new Plain('The chart service is busy. Trading still works.');
  if (!r.ok) throw new Plain('No market data for this token yet. Trading may still work.');
  return r.json() as Promise<T>;
}

const okbs = [zeroAddress, WOKB.toLowerCase()];
const num = (x: string | null | undefined) => (x === null || x === undefined || !Number.isFinite(Number(x)) ? null : Number(x));
const clean = (s: string) => s.replace(/[\p{C}\s]+/gu, ' ').trim().slice(0, 16) || '?';

/** Pools of one token and OKB on Uniswap, the only kind that a vault can use. */
function read(list: Listing, asked?: Address): Market[] {
  return list.data.flatMap((p) => {
    const a = p.attributes, dex = p.relationships.dex.data.id;
    const [base, quote] = [p.relationships.base_token, p.relationships.quote_token].map((t) => t.data.id.slice(-42).toLowerCase());
    const first = okbs.includes(quote), id = first ? base : quote;
    if (!dex.startsWith('uniswap-') || !(first || okbs.includes(base)) || okbs.includes(id)) return [];
    if (asked && id !== asked.toLowerCase()) return [];
    const known = first || !!asked; // asked by token, the figures are about that token whichever side it is on
    const c = a.price_change_percentage, t = a.transactions.h24;
    const names = a.name.replace(/ [\d.]+%$/, '').split(' / ');
    return [{
      token: getAddress(id), symbol: clean(list.included?.find((x) => x.id.toLowerCase().endsWith(id))?.attributes.symbol ?? names[first ? 0 : 1] ?? '?'),
      pool: a.address, dex: dex.includes('v4') ? 'v4' : dex.includes('v3') ? 'v3' : 'v2', createdAt: Date.parse(a.pool_created_at),
      price: num(asked && a.token_price_usd ? a.token_price_usd : first ? a.base_token_price_usd : a.quote_token_price_usd), liquidity: num(a.reserve_in_usd) ?? 0, volume: num(a.volume_usd.h24) ?? 0,
      fdv: known ? num(a.fdv_usd) : null, change: known ? { m5: num(c.m5) ?? 0, h1: num(c.h1) ?? 0, h6: num(c.h6) ?? 0, h24: num(c.h24) ?? 0 } : null,
      buys: (known && !first ? t?.sells : t?.buys) ?? 0, sells: (known && !first ? t?.buys : t?.sells) ?? 0,
    }];
  });
}

export async function listed(kind: 'trending' | 'new'): Promise<Market[]> {
  const all = read(await get<Listing>(`${kind}_pools?include=base_token,quote_token`)).filter((m) => m.liquidity >= 500);
  return all.filter((m, i) => all.findIndex((x) => x.token === m.token) === i);
}

/** Tokens worth looking for in a wallet: whatever trades most on X Layer now. Parts that fail are left out. */
export async function popular(): Promise<Address[]> {
  const parts = await Promise.allSettled(['trending_pools?include=base_token,quote_token', 'pools?page=1', 'pools?page=2', 'pools?page=3'].map((p) => get<Listing>(p)));
  const ids = parts.flatMap((p) => (p.status === 'fulfilled' ? p.value.data.flatMap((x) => [x.relationships.base_token, x.relationships.quote_token]) : [])).map((t) => t.data.id.slice(-42).toLowerCase());
  return [...new Set(ids)].filter((a) => /^0x[0-9a-f]{40}$/.test(a) && !okbs.includes(a)).map((a) => getAddress(a));
}

/** The deepest pool first. */
export const marketsOf = async (token: Address) => read(await get<Listing>(`tokens/${token.toLowerCase()}/pools?include=base_token,quote_token`), token).sort((a, b) => b.liquidity - a.liquidity);

export const FRAMES = { '1m': ['minute', 1, 60], '5m': ['minute', 5, 300], '15m': ['minute', 15, 900], '1h': ['hour', 1, 3600], '4h': ['hour', 4, 14_400], '1d': ['day', 1, 86_400] } as const;
export type Frame = keyof typeof FRAMES;

export async function candles(m: Market, frame: Frame): Promise<Candle[]> {
  const [unit, size] = FRAMES[frame];
  const { data } = await get<{ data: { attributes: { ohlcv_list: number[][] } } }>(`pools/${m.pool}/ohlcv/${unit}?aggregate=${size}&limit=300&currency=usd&token=${m.token.toLowerCase()}`);
  const rows = data.attributes.ohlcv_list.map(([time, open, high, low, close, volume]) => ({ time, open, high, low, close, volume })).sort((a, b) => a.time - b.time);
  return rows.filter((r, i) => i === 0 || r.time !== rows[i - 1].time);
}

export async function prints(m: Market): Promise<Print[]> {
  const { data } = await get<{ data: { attributes: Record<string, string> }[] }>(`pools/${m.pool}/trades`);
  return data.slice(0, 60).map(({ attributes: a }) => {
    const buy = a.to_token_address.toLowerCase() === m.token.toLowerCase();
    return { hash: a.tx_hash as Hex, at: Date.parse(a.block_timestamp), buy, usd: Number(a.volume_in_usd), amount: Number(buy ? a.to_token_amount : a.from_token_amount), price: Number(buy ? a.price_to_in_usd : a.price_from_in_usd), who: a.tx_from_address as Address };
  });
}
