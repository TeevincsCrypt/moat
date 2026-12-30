// A private copy of X Layer mainnet on this machine, at http://127.0.0.1:8545.
// Anvil does not understand the public RPC's "over rate limit" answer and gets stuck on it. So its questions pass
// through here: a few at a time, asked again when told to wait, and remembered, since a copy of one block never changes.
// Anvil also locks up when it mines while answering, so it gets one request at a time and is told when to mine.
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { concat, encodeAbiParameters, keccak256, numberToHex, size, slice } from 'viem';

const UPSTREAM = process.env.FORK_RPC ?? 'https://rpc.xlayer.tech', LANES = 4;
const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
async function ask(body) {
  for (let i = 0; ; i++) {
    try {
      const text = await (await fetch(UPSTREAM, { method: 'POST', headers: { 'content-type': 'application/json' }, body, signal: AbortSignal.timeout(20_000) })).text();
      const json = JSON.parse(text);
      if (!text.includes('over rate limit') || i > 8) return json;
    } catch (e) { if (i > 8) throw e; }
    await pause(400 * (i + 1));
  }
}
const block = process.env.FORK_BLOCK ?? String(BigInt((await ask(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_blockNumber', params: [] }))).result) - 5n);
mkdirSync(here('../cache'), { recursive: true });
const file = here(`../cache/fork-${block}.jsonl`);
const known = new Map(existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean).map(JSON.parse) : []);

let free = LANES; const waiting = [];
const enter = () => (free > 0 ? (free--, Promise.resolve()) : new Promise((r) => waiting.push(r)));
const leave = () => { const next = waiting.shift(); if (next) next(); else free++; };
const keep = (key, result) => { known.set(key, result); appendFileSync(file, JSON.stringify([key, result]) + '\n'); };

// A quote on a v3 pool with little liquidity walks its whole map of price levels, one slot at a time. Fetch the map
// in one go instead: for the length of one eth_call, the pool's code becomes a loop that returns the slots asked for.
const LOOP = '0x5f5b803611600b57365ff35b8035548152602001600156';
const asked = new Map();
const mapped = (type, value, slot) => keccak256(encodeAbiParameters([{ type }, { type: 'uint256' }], [value, slot]));
async function bulk(address, at, slots) {
  const values = [];
  for (let i = 0; i < slots.length; i += 1734) {
    const part = slots.slice(i, i + 1734);
    const { result } = await ask(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_call', params: [{ to: address, data: concat(part), gas: '0x1c9c380' }, at, { [address]: { code: LOOP } }] }));
    if (!result || size(result) !== part.length * 32) return null;
    part.forEach((slot, n) => {
      const value = slice(result, n * 32, n * 32 + 32), key = JSON.stringify(['eth_getStorageAt', [address, slot, at]]);
      values.push(BigInt(value)); if (!known.has(key)) keep(key, value);
    });
  }
  return values;
}
async function priceLevels(address, at) {
  const words = Array.from({ length: 6933 }, (_, i) => i - 3466);
  const { result } = await ask(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_call', params: [{ to: address, data: '0xd0c93a7c' }, at] })); // tickSpacing()
  if (!result || size(result) !== 32) return; // not a v3 pool
  const map = await bulk(address, at, words.map((w) => mapped('int16', w, 6n)));
  if (!map) return;
  const ticks = [];
  map.forEach((bits, i) => { for (let b = 0; bits; b++, bits >>= 1n) if (bits & 1n) ticks.push((words[i] * 256 + b) * Number(result)); });
  await bulk(address, at, ticks.flatMap((t) => { const slot = BigInt(mapped('int24', t, 5n)); return [0n, 1n, 2n, 3n].map((n) => numberToHex(slot + n, { size: 32 })); }));
}
const open = new Map();
async function answer({ id, method, params }) {
  const key = JSON.stringify([method, params]);
  if (method === 'eth_getStorageAt' && !known.has(key)) {
    const n = (asked.get(params[0]) ?? 0) + 1; asked.set(params[0], n);
    if (n === 25) await priceLevels(params[0], params[2]);
  }
  if (!known.has(key)) {
    if (!open.has(key)) open.set(key, (async () => {
      await enter();
      try {
        const r = await ask(JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }));
        if (r.error) return r;
        keep(key, r.result);
      } finally { leave(); open.delete(key); }
    })());
    const failed = await open.get(key);
    if (failed) return { jsonrpc: '2.0', id, error: failed.error };
  }
  return { jsonrpc: '2.0', id, result: known.get(key) };
}
createServer(async (q, r) => {
  let body = ''; for await (const c of q) body += c;
  const asked = JSON.parse(body);
  const out = await (Array.isArray(asked) ? Promise.all(asked.map(answer)) : answer(asked)).catch((e) => ({ jsonrpc: '2.0', id: null, error: { code: -1, message: e.message } }));
  r.writeHead(200, { 'content-type': 'application/json' }); r.end(JSON.stringify(out));
}).listen(8546, '127.0.0.1', () => {
  const arch = { x64: 'amd64' }[process.arch] ?? process.arch;
  const anvil = spawn(here(`../node_modules/@foundry-rs/anvil-${process.platform}-${arch}/bin/anvil`), ['--fork-url', 'http://127.0.0.1:8546', '--fork-block-number', block,
    '--chain-id', '196', '--hardfork', 'cancun', '--no-rate-limit', '--no-storage-caching', '--no-mining', '--port', '8547', '--silent'], { stdio: 'inherit' });
  let queue = Promise.resolve();
  const post = async (body) => (await fetch('http://127.0.0.1:8547', { method: 'POST', headers: { 'content-type': 'application/json' }, body })).text();
  const headers = { 'content-type': 'application/json', 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
  createServer(async (q, r) => {
    if (q.method === 'OPTIONS') { r.writeHead(204, headers); return r.end(); }
    let body = ''; for await (const c of q) body += c;
    queue = queue.then(async () => {
      const slow = setTimeout(() => console.log('slow:', body.slice(0, 3000)), 4000);
      try {
        // Anvil's fee advice is about 50 times too high. This is what X Layer itself answers.
        const { id, method } = JSON.parse(body), fee = { eth_maxPriorityFeePerGas: '0x1', eth_gasPrice: '0x1312d01' }[method];
        const text = fee ? JSON.stringify({ jsonrpc: '2.0', id, result: fee }) : await post(body);
        if (/"eth_send(Raw)?Transaction"/.test(body)) await post('{"jsonrpc":"2.0","id":1,"method":"evm_mine","params":[]}');
        r.writeHead(200, headers); r.end(text);
      } catch { r.writeHead(502, headers); r.end(); } finally { clearTimeout(slow); }
    });
  }).listen(8545, '127.0.0.1');
  console.log(`Copy of X Layer at block ${block}`);
  const stop = () => anvil.kill();
  process.on('SIGTERM', () => { stop(); process.exit(0); }); process.on('SIGINT', () => { stop(); process.exit(0); });
  anvil.on('exit', (c) => process.exit(c ?? 1));
});
