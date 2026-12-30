// Lists tokens that traded against OKB on X Layer in the last few minutes, by venue.
// Usage: node tools/find-tokens.mjs [blocks]
import { parseAbi, parseAbiItem, zeroAddress } from 'viem';
import { A, V4_SETTINGS, client, v4Id, v4Key } from './xlayer.mjs';

const blocks = Number(process.argv[2] ?? 300);
const head = await client.getBlockNumber();
const V2 = parseAbiItem('event Swap(address indexed sender,uint256 a,uint256 b,uint256 c,uint256 d,address indexed to)');
const V3 = parseAbiItem('event Swap(address indexed sender,address indexed to,int256 a,int256 b,uint160 p,uint128 l,int24 t)');
const V4 = parseAbiItem('event Swap(bytes32 indexed id,address indexed sender,int128 a,int128 b,uint160 p,uint128 l,int24 t,uint24 fee)');
const T = parseAbiItem('event Transfer(address indexed from,address indexed to,uint256 value)');
const ranges = Array.from({ length: Math.ceil(blocks / 100) }, (_, i) => [head - BigInt(i * 100 + 99), head - BigInt(i * 100)]);
const logs = async (event, address) => (await Promise.all(ranges.map(([fromBlock, toBlock]) =>
  client.getLogs({ event, address, fromBlock, toBlock })))).flat();
const count = (list) => Object.entries(list.reduce((m, k) => ((m[k] = (m[k] ?? 0) + 1), m), {})).sort((a, b) => b[1] - a[1]);

const [s2, s3, s4, moves] = await Promise.all([
  logs(V2), logs(V3), logs(V4, A.V4), logs(T, undefined).catch((e) => (console.error('transfers:', e.shortMessage), []))]);
console.log(`blocks ${head - BigInt(blocks)}..${head}: swaps v2 ${s2.length}, v3 ${s3.length}, v4 ${s4.length}`);

const abi = parseAbi(['function token0() view returns (address)', 'function token1() view returns (address)', 'function factory() view returns (address)', 'function symbol() view returns (string)']);
const read = (address, functionName) => client.readContract({ address, abi, functionName }).catch(() => null);
const symbol = async (t) => JSON.stringify(String(await read(t, 'symbol')).slice(0, 16)); // written by strangers

for (const [name, list, factory] of [['v2', s2, A.V2], ['v3', s3, A.V3]]) {
  const rows = await Promise.all(count(list.map((l) => l.address)).slice(0, 25).map(async ([pool, n]) => {
    const [a, b, f] = await Promise.all([read(pool, 'token0'), read(pool, 'token1'), read(pool, 'factory')]);
    if (f?.toLowerCase() !== factory.toLowerCase() || ![a, b].some((x) => x === A.WOKB)) return null;
    const token = a === A.WOKB ? b : a;
    return `  ${token} ${n} swaps ${await symbol(token)}`;
  }));
  console.log(name + '\n' + (rows.filter(Boolean).slice(0, 6).join('\n') || '  none'));
}
const ids = new Map(count(s4.map((l) => l.args.id)));
for (const s of V4_SETTINGS) {
  const hits = [...new Set(moves.map((l) => l.address))].filter((t) => t !== zeroAddress)
    .map((t) => [t, ids.get(v4Id(v4Key(t, s)))]).filter(([, n]) => n).sort((a, b) => b[1] - a[1]).slice(0, 5);
  console.log(`v4 hook ${s.hooks}\n` + ((await Promise.all(hits.map(async ([t, n]) => `  ${t} ${n} swaps ${await symbol(t)}`))).join('\n') || '  none'));
}
