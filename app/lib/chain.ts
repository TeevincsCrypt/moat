import { createPublicClient, defineChain, getAddress, http, type Address } from 'viem';

export const RPC = process.env.NEXT_PUBLIC_RPC || 'https://rpc.xlayer.tech';
/** Charts and token lists only. It never sees a key or a vault. */
export const MARKET = 'https://api.geckoterminal.com';
export const FACTORY = process.env.NEXT_PUBLIC_FACTORY ? getAddress(process.env.NEXT_PUBLIC_FACTORY) : null;
export const IS_LOCAL = process.env.NEXT_PUBLIC_LOCAL === '1';
export const TEAM_VAULTS = (process.env.NEXT_PUBLIC_TEAM_VAULTS ?? '').split(',').filter(Boolean).map((a) => a.trim().toLowerCase());

/** A real vault that anyone may try to rob from /steal/. Set only with its owner's agreement. */
export const DEMO_VAULT = process.env.NEXT_PUBLIC_DEMO_VAULT ? getAddress(process.env.NEXT_PUBLIC_DEMO_VAULT) : null;

export const xlayer = defineChain({
  id: 196,
  name: 'X Layer',
  nativeCurrency: { name: 'OKB', symbol: 'OKB', decimals: 18 },
  rpcUrls: { default: { http: [RPC] } },
  blockExplorers: { default: { name: 'OKLink', url: 'https://www.oklink.com/x-layer' } },
  contracts: { multicall3: { address: '0xcA11bde05977b3631167028862bE2a173976CA11' } },
});

export const client = createPublicClient({
  chain: xlayer,
  batch: { multicall: { wait: 30 } },
  transport: http(RPC, { retryCount: 4, retryDelay: 600, timeout: 30_000 }),
});

export const WOKB: Address = '0xe538905cf8410324e03A5A23C1c177a474D59b2b';
export const V2_FACTORY: Address = '0xDf38F24fE153761634Be942F9d859f3DBA857E95';
export const V3_FACTORY: Address = '0x4B2ab38DBF28D31D467aA8993f6c2585981D6804';
export const V4_MANAGER: Address = '0x360E68faCcca8cA495c1B759Fd9EEe466db9FB32';
export const V4_STATE: Address = '0x76fd297e2d437cd7f76d50f01afe6160f86e9990';

export const txUrl = (hash: string) => `https://www.oklink.com/x-layer/tx/${hash}`;
export const addressUrl = (a: string) => `https://www.oklink.com/x-layer/address/${a}`;

/** Deadlines follow the chain's clock, since a phone's can be wrong. */
export const chainNow = async () => (await client.getBlock()).timestamp;
