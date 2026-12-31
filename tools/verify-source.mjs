// Publishes the contract source to Sourcify, which compiles it and compares it with X Layer. No key needed.
// Usage: npm run build && node tools/verify-source.mjs <factory>
import { readFileSync } from 'node:fs';
import { client } from './xlayer.mjs';
const art = (n) => JSON.parse(readFileSync(new URL(`../out/${n}.sol/${n}.json`, import.meta.url)));
const factory = process.argv[2], api = 'https://sourcify.dev/server/v2';
const vault = await client.readContract({ address: factory, abi: art('VaultFactory').abi, functionName: 'implementation' });
let bad = 0;
for (const [name, address] of [['VaultFactory', factory], ['Vault', vault]]) {
  const m = art(name).metadata, { compilationTarget, ...settings } = m.settings;
  const [[path]] = Object.entries(compilationTarget);
  const sources = Object.fromEntries(Object.keys(m.sources).map((f) => [f, { content: readFileSync(new URL(`../${f}`, import.meta.url), 'utf8') }]));
  const body = { stdJsonInput: { language: m.language, sources, settings: { ...settings, outputSelection: { '*': { '*': ['abi', 'metadata', 'evm.bytecode', 'evm.deployedBytecode'] } } } }, compilerVersion: m.compiler.version, contractIdentifier: `${path}:${name}` };
  const r = await fetch(`${api}/verify/196/${address}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const job = await r.json(); let state = job;
  for (let i = 0; job.verificationId && i < 25 && !state.isJobCompleted; i++) { await new Promise((ok) => setTimeout(ok, 2000)); state = await (await fetch(`${api}/verify/${job.verificationId}`)).json(); }
  const now = await (await fetch(`${api}/contract/196/${address}`)).json();
  if (!now.match) bad++;
  console.log(name, address, 'match:', now.match ?? 'none', '| creation:', now.creationMatch, '| runtime:', now.runtimeMatch, now.match ? '' : JSON.stringify(state).slice(0, 500));
}
process.exit(bad ? 1 : 0);
