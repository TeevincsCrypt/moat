// Shared facts about X Layer mainnet, and pool discovery.
import { createPublicClient, defineChain, encodeAbiParameters, http, keccak256, parseAbi, zeroAddress } from 'viem';

export const xlayer = defineChain({
  id: 196,
  name: 'X Layer',
  nativeCurrency: { name: 'OKB', symbol: 'OKB', decimals: 18 },
  rpcUrls: { default: { http: ['https://rpc.xlayer.tech'] } },
  blockExplorers: { default: { name: 'OKLink', url: 'https://www.oklink.com/x-layer' } },
});

export const A = {
  WOKB: '0xe538905cf8410324e03A5A23C1c177a474D59b2b',
  USDC: '0xB6CEceAB302E2E4948951eE7843FC24E92933061',
  V2: '0xDf38F24fE153761634Be942F9d859f3DBA857E95',
  V3: '0x4B2ab38DBF28D31D467aA8993f6c2585981D6804',
  V4: '0x360E68faCcca8cA495c1B759Fd9EEe466db9FB32',
  STATE_VIEW: '0x76fd297e2d437cd7f76d50f01afe6160f86e9990',
};

export const V3_FEES = [100, 500, 3000, 10000];
/** Launchpad pool settings seen most often on X Layer, all paired with native OKB. */
export const V4_SETTINGS = [
  { fee: 8388608, tickSpacing: 60, hooks: '0x5c7ca4B70600b6fb62A403a0F5eb46b0FED2C0c0' },
  { fee: 0, tickSpacing: 10, hooks: '0xe6962A9523Ae386C231B195892F0C6CD478AE8Ec' },
  { fee: 10000, tickSpacing: 200, hooks: zeroAddress },
  { fee: 0, tickSpacing: 60, hooks: '0x2238CccecD49846b429c0d40f46E0880f62068cc' },
  { fee: 0, tickSpacing: 60, hooks: '0x7ba61F14f57a0c9ec587801A9Bd474f3c57668Cc' },
  { fee: 0, tickSpacing: 60, hooks: '0xbA0Bc2212D7859145ce1cab5AFB381A7AeCC68cC' },
  { fee: 500, tickSpacing: 200, hooks: zeroAddress },
];

// The public RPC limits how often it can be asked: one request at a time, with a pause, and patience when told to wait.
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
let queue = Promise.resolve();
const politely = (url, init) => (queue = queue.catch(() => {}).then(async () => {
  for (let i = 0; ; i++) {
    const res = await fetch(url, init);
    const text = await res.text();
    await pause(120);
    if (i === 5 || !(res.status === 429 || text.includes('over rate limit'))) return new Response(text, { status: res.status, headers: { 'content-type': 'application/json' } });
    await pause(1000 * (i + 1));
  }
}));

export const client = createPublicClient({
  chain: xlayer,
  transport: http(undefined, { batch: { batchSize: 5 }, retryCount: 1, timeout: 60_000, fetchFn: politely }),
});

export const KEY = [{ type: 'tuple', components: [
  { name: 'currency0', type: 'address' }, { name: 'currency1', type: 'address' }, { name: 'fee', type: 'uint24' },
  { name: 'tickSpacing', type: 'int24' }, { name: 'hooks', type: 'address' }] }];

export const v4Key = (token, s) => ({ currency0: zeroAddress, currency1: token, ...s });
export const v4Id = (key) => keccak256(encodeAbiParameters(KEY, [key]));

const abi = parseAbi([
  'function getPair(address,address) view returns (address)',
  'function getPool(address,address,uint24) view returns (address)',
  'function getSlot0(bytes32) view returns (uint160 price, int24 tick, uint24 protocolFee, uint24 lpFee)',
]);
const read = (address, functionName, args) => client.readContract({ address, abi, functionName, args });

/** Every pool a token has against OKB, in the form that Vault.trade takes. */
export async function poolsOf(token) {
  const [pair, v3, v4] = await Promise.all([
    read(A.V2, 'getPair', [token, A.WOKB]),
    Promise.all(V3_FEES.map((f) => read(A.V3, 'getPool', [token, A.WOKB, f]))),
    Promise.all(V4_SETTINGS.map((s) => read(A.STATE_VIEW, 'getSlot0', [v4Id(v4Key(token, s))]))),
  ]);
  const found = [];
  if (pair !== zeroAddress) found.push({ venue: 0, name: 'v2', route: '0x', pool: pair });
  v3.forEach((p, i) => p !== zeroAddress && found.push({
    venue: 1, name: `v3 ${V3_FEES[i] / 1e4}%`, pool: p, route: encodeAbiParameters([{ type: 'uint24' }], [V3_FEES[i]]) }));
  v4.forEach(([price], i) => price > 0n && found.push({
    venue: 2, name: `v4 hook ${V4_SETTINGS[i].hooks.slice(0, 6)}`, route: encodeAbiParameters(KEY, [v4Key(token, V4_SETTINGS[i])]) }));
  return found;
}
