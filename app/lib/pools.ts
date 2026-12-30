import { encodeAbiParameters, erc20Abi, keccak256, maxUint256, parseAbi, parseEther, zeroAddress, type Address, type Hex } from 'viem';
import { V2_FACTORY, V3_FACTORY, V4_STATE, WOKB, client } from './chain';
import { errorName } from './errors';
import { probeAbi, probeCode, vaultAbi } from './generated';
import type { PoolKey, Swap } from './keys';

export type Pool = { venue: number; name: string; route: Hex };
export type Token = { address: Address; symbol: string; decimals: number };

const V3_FEES = [100, 500, 3000, 10000];
/** The pool settings that launchpads on X Layer use most, seen onchain on December 30, 2026. */
const V4_SETTINGS: { fee: number; tickSpacing: number; hooks: Address }[] = [
  { fee: 0, tickSpacing: 10, hooks: '0xe6962A9523Ae386C231B195892F0C6CD478AE8Ec' },
  { fee: 8388608, tickSpacing: 60, hooks: '0x5c7ca4B70600b6fb62A403a0F5eb46b0FED2C0c0' },
  { fee: 10000, tickSpacing: 200, hooks: zeroAddress },
  { fee: 0, tickSpacing: 60, hooks: '0x2238CccecD49846b429c0d40f46E0880f62068cc' },
  { fee: 0, tickSpacing: 60, hooks: '0x7ba61F14f57a0c9ec587801A9Bd474f3c57668Cc' },
  { fee: 0, tickSpacing: 60, hooks: '0xbA0Bc2212D7859145ce1cab5AFB381A7AeCC68cC' },
  { fee: 500, tickSpacing: 200, hooks: zeroAddress },
  { fee: 3000, tickSpacing: 60, hooks: zeroAddress },
];
const KEY = [{ type: 'tuple', components: [{ name: 'currency0', type: 'address' }, { name: 'currency1', type: 'address' }, { name: 'fee', type: 'uint24' }, { name: 'tickSpacing', type: 'int24' }, { name: 'hooks', type: 'address' }] }] as const;
const encodeKey = (k: PoolKey) => encodeAbiParameters(KEY, [k]);

const abi = parseAbi([
  'function getPair(address,address) view returns (address)',
  'function getPool(address,address,uint24) view returns (address)',
  'function getSlot0(bytes32) view returns (uint160 price, int24 tick, uint24 protocolFee, uint24 lpFee)',
]);

/** Every pool we know how to find for this token and OKB. */
export async function findPools(token: Address): Promise<Pool[]> {
  const keys = V4_SETTINGS.map((s): PoolKey => ({ currency0: zeroAddress, currency1: token, ...s }));
  const [pair, v3, v4] = await Promise.all([
    client.readContract({ address: V2_FACTORY, abi, functionName: 'getPair', args: [token, WOKB] }),
    Promise.all(V3_FEES.map((f) => client.readContract({ address: V3_FACTORY, abi, functionName: 'getPool', args: [token, WOKB, f] }))),
    Promise.all(keys.map((k) => client.readContract({ address: V4_STATE, abi, functionName: 'getSlot0', args: [keccak256(encodeKey(k))] }))),
  ]);
  const found: Pool[] = [];
  if (pair !== zeroAddress) found.push({ venue: 0, name: 'Uniswap v2', route: '0x' });
  v3.forEach((p, i) => { if (p !== zeroAddress) found.push({ venue: 1, name: `Uniswap v3, ${V3_FEES[i] / 10_000}%`, route: encodeAbiParameters([{ type: 'uint24' }], [V3_FEES[i]]) }); });
  v4.forEach(([price], i) => { if (price > 0n) found.push({ venue: 2, name: keys[i].hooks === zeroAddress ? 'Uniswap v4' : 'Uniswap v4, launchpad', route: encodeKey(keys[i]) }); });
  return found;
}

export async function readToken(address: Address): Promise<Token> {
  const c = { address, abi: erc20Abi } as const;
  const [symbol, decimals] = await Promise.all([
    client.readContract({ ...c, functionName: 'symbol' }).catch(() => '?'),
    client.readContract({ ...c, functionName: 'decimals' }),
  ]);
  // Anybody can name a token anything, so keep it short and free of control characters.
  return { address, symbol: symbol.replace(/[\p{C}\s]+/gu, ' ').trim().slice(0, 16) || '?', decimals };
}

export type Quote = {
  pool: Pool;
  out: bigint;
  /** For buys: the OKB that selling everything straight back would return. Zero when it cannot be sold. */
  back?: bigint;
  /** How much worse this price is than for a hundredth of the amount, from 0 to 1. */
  impact?: number;
};

const swapOf = (pool: Pool, buy: boolean, token: Address, amountIn: bigint): Swap =>
  ({ venue: pool.venue, buy, token, amountIn, minOut: 0n, deadline: maxUint256, route: pool.route });

// Both quotes run the vault's own code on current state, so the fee, transfer taxes and hooks are all in the number.
async function probeBuy(vault: Address, implementation: Address, pool: Pool, token: Address, amount: bigint) {
  const { result } = await client.simulateContract({
    address: vault, abi: probeAbi, functionName: 'probe', args: [implementation, swapOf(pool, true, token, amount)], account: vault,
    stateOverride: [{ address: vault, code: probeCode, balance: amount + parseEther('1') }],
  });
  return { out: result[0], back: result[1] };
}
async function probeSell(vault: Address, pool: Pool, token: Address, amount: bigint) {
  const { result } = await client.simulateContract({
    address: vault, abi: vaultAbi, functionName: 'tradeByVaultKey', args: [swapOf(pool, false, token, amount)], account: vault,
  });
  return { out: result };
}

/** The best price among `pools`, or null when none of them will trade. */
export async function quote(vault: Address, implementation: Address, pools: Pool[], buy: boolean, token: Address, amount: bigint, withImpact = true): Promise<Quote | null> {
  const ask = (p: Pool, a: bigint): Promise<{ out: bigint; back?: bigint }> => (buy ? probeBuy(vault, implementation, p, token, a) : probeSell(vault, p, token, a));
  const all = await Promise.all(pools.map(async (pool) => {
    try { return { pool, ...(await ask(pool, amount)) }; } catch (e) { if (errorName(e)) return null; throw e; }
  }));
  // A pool that will not let you sell again only wins when nothing else trades.
  const best = all.filter((q) => q !== null).sort((a, b) => {
    const stuck = Number(a.back === 0n) - Number(b.back === 0n);
    return stuck || (a.out < b.out ? 1 : -1);
  })[0] as Quote | undefined;
  if (!best) return null;
  const small = amount / 100n;
  if (withImpact && small > 0n) {
    try {
      const { out } = await ask(best.pool, small);
      if (out > 0n) best.impact = Math.max(0, 1 - Number((best.out * 1_000_000n * small) / (out * amount)) / 1_000_000);
    } catch { /* too small to price: leave it unknown */ }
  }
  return best;
}
