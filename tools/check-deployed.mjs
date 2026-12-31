// Compares a deployed VaultFactory, and its Vault code, with a fresh build. Usage: node tools/check-deployed.mjs <factory>
import { readFileSync } from 'node:fs';
import { formatEther, getAddress } from 'viem';
import { A, client } from './xlayer.mjs';
const factory = getAddress(process.argv[2]);
const art = (n) => JSON.parse(readFileSync(new URL(`../out/${n}.sol/${n}.json`, import.meta.url)));
const [F, V] = [art('VaultFactory'), art('Vault')];
/** Is this the built code, apart from the settings written into it at launch? */
const sameCode = (code, a) => {
  if (!code) return false; let x = code.slice(2), y = a.deployedBytecode.object.slice(2);
  for (const spots of Object.values(a.deployedBytecode.immutableReferences)) for (const { start, length } of spots) { const cut = (s) => s.slice(0, start * 2) + '0'.repeat(length * 2) + s.slice((start + length) * 2); x = cut(x); y = cut(y); }
  return x === y;
};
let ok = true; const want = (name, yes) => { if (!yes) ok = false; console.log(yes ? '✓' : '✗', name); };
want('factory code matches the build', sameCode(await client.getCode({ address: factory }), F));
const vault = await client.readContract({ address: factory, abi: F.abi, functionName: 'implementation' });
want('vault code matches the build', sameCode(await client.getCode({ address: vault }), V));
const get = (functionName) => client.readContract({ address: vault, abi: V.abi, functionName });
want('vault belongs to this factory', (await get('factory')) === factory);
for (const [f, a] of [['wokb', A.WOKB], ['v2', A.V2], ['v3', A.V3], ['v4', A.V4]]) want(`${f} is right`, (await get(f)).toLowerCase() === a.toLowerCase());
want('trade fee is 0.25%', (await get('feeBps')) === 25n);
const feeTo = await get('feeTo'), code = await client.getCode({ address: feeTo });
console.log(`vault code ${vault}\nfees go to ${feeTo}${code ? ` (has code: ${code.slice(0, 60)})` : ' (ordinary wallet)'}, holding ${formatEther(await client.getBalance({ address: feeTo }))} OKB, ${await client.getTransactionCount({ address: feeTo })} transactions sent`);
console.log(`vaults opened: ${await client.readContract({ address: factory, abi: F.abi, functionName: 'vaultCount' })}`);
process.exit(ok ? 0 : 1);
