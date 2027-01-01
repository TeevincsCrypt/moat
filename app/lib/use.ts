'use client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useState, useSyncExternalStore } from 'react';
import { createWalletClient, custom, erc20Abi, getAddress, type Address, type EIP1193Provider } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { useConfig } from 'wagmi';
import { getAccount } from 'wagmi/actions';
import type { GetWallet } from './actions';
import { WOKB, client, xlayer } from './chain';
import { explain } from './errors';
import { vaultAbi, factoryAbi } from './generated';
import { readToken } from './pools';
import { load, subscribe, type Saved } from './store';

export const useSaved = (): Saved | null => useSyncExternalStore(subscribe, load, () => null);
/** False while the page is still the prerendered one, which knows nothing about this browser. */
export const useReady = () => useSyncExternalStore(() => () => {}, () => true, () => false);

/**
 * Reaches the wallet when it is needed. wagmi's own hook has it ready only some time after the page shows it as
 * connected, so a quick tap or a slow wallet would be told to connect again.
 */
export function useWallet(): GetWallet {
  const config = useConfig();
  return useCallback(async () => {
    for (let i = 0; i < 50 && ['reconnecting', 'connecting'].includes(getAccount(config).status); i++) await new Promise((r) => setTimeout(r, 100));
    const { address, connector } = getAccount(config);
    if (!address || !connector?.getProvider) return undefined;
    return createWalletClient({ account: address, chain: xlayer, transport: custom((await connector.getProvider()) as EIP1193Provider, { retryCount: 0 }) });
  }, [config]);
}

export async function readVault(vault: Address) {
  const get = <N extends 'trader' | 'keyHash' | 'backupKeyHash' | 'recoveryReadyAt' | 'remainingToday' | 'windowStart' | 'tokenCount' | 'factory' | 'owner'>(functionName: N) =>
    client.readContract({ address: vault, abi: vaultAbi, functionName });
  const [trader, keyHash, backupKeyHash, recoveryReadyAt, remaining, windowStart, tokenCount, factory, owner, native, wrapped] = await Promise.all([
    get('trader'), get('keyHash'), get('backupKeyHash'), get('recoveryReadyAt'), get('remainingToday'), get('windowStart'), get('tokenCount'), get('factory'), get('owner'),
    client.getBalance({ address: vault }), client.readContract({ address: WOKB, abi: erc20Abi, functionName: 'balanceOf', args: [vault] }),
  ]);
  const [key, expiry, perTrade, dailyLimit] = trader as readonly [Address, bigint, bigint, bigint];
  const implementation = await client.readContract({ address: factory as Address, abi: factoryAbi, functionName: 'implementation' });
  return {
    trader: { key, expiry, perTrade, dailyLimit }, keyHash, backupKeyHash, recoveryReadyAt, remaining, windowStart, owner,
    tokenCount: Number(tokenCount), implementation, okb: native + wrapped,
  };
}
export type VaultState = Awaited<ReturnType<typeof readVault>>;

export const useVault = (vault?: Address) =>
  useQuery({ queryKey: ['vault', vault], enabled: !!vault, refetchInterval: 15_000, queryFn: () => readVault(vault!) });

export const useGas = (saved: Saved | null) =>
  useQuery({ queryKey: ['gas', saved?.tradingKey.slice(0, 12)], enabled: !!saved, refetchInterval: 20_000, queryFn: () => client.getBalance({ address: privateKeyToAccount(saved!.tradingKey).address }) });

/** Tokens in the vault: the newest fifty it ever bought, and those moved in on this device. */
export const useHoldings = (vault?: Address, count?: number) =>
  useQuery({
    queryKey: ['holdings', vault, count, load()?.brought?.join()], enabled: !!vault && count !== undefined, refetchInterval: 20_000,
    queryFn: async () => {
      const from = Math.max(0, count! - 50);
      const bought = await Promise.all(Array.from({ length: count! - from }, (_, i) =>
        client.readContract({ address: vault!, abi: vaultAbi, functionName: 'tokens', args: [BigInt(from + i)] })));
      const brought = (load()?.vault === vault && load()?.brought) || [];
      const addresses = [...new Set([...brought.map((a) => getAddress(a)).reverse(), ...bought.map((a) => getAddress(a))])];
      const all = await Promise.all(addresses.map(async (address) => {
        try {
          const [token, balance, position] = await Promise.all([
            readToken(address), client.readContract({ address, abi: erc20Abi, functionName: 'balanceOf', args: [vault!] }),
            client.readContract({ address: vault!, abi: vaultAbi, functionName: 'positions', args: [address] })]);
          return { ...token, balance, cost: position.cost + position.todayCost, tracked: position.bought + position.today };
        } catch { return null; }
      }));
      return all.filter((t) => t !== null && t.balance > 0n).reverse() as (NonNullable<(typeof all)[number]>)[];
    },
  });

/** Runs one thing at a time and turns whatever goes wrong into a sentence. */
export function useTask() {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const queries = useQueryClient();
  const run = useCallback(async (name: string, job: () => Promise<void>) => {
    setBusy(name); setError(null);
    try { await job(); } catch (e) { if (process.env.NODE_ENV !== 'production') console.warn(e); setError(explain(e)); } finally { setBusy(null); void queries.invalidateQueries(); }
  }, [queries]);
  return { busy, error, run, setError };
}
