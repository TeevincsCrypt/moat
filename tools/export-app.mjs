// Copies the contract interfaces, and the code used in free simulations, into the app. Run after `npm run build`.
import { readFileSync, writeFileSync } from 'node:fs';
const art = (n) => JSON.parse(readFileSync(new URL(`../out/${n}.sol/${n}.json`, import.meta.url)));
const head = '// Written by tools/export-app.mjs. Do not edit.\n';
const put = (f, s) => writeFileSync(new URL(`../app/lib/${f}`, import.meta.url), head + s);
const [v, f, p, r, t] = ['Vault', 'VaultFactory', 'Probe', 'Rehearsal', 'RoundTrip'].map(art);
put('generated.ts', `export const vaultAbi = ${JSON.stringify(v.abi)} as const;\nexport const factoryAbi = ${JSON.stringify(f.abi)} as const;\nexport const probeAbi = ${JSON.stringify([...p.abi.filter((x) => x.type === 'function'), ...v.abi.filter((x) => x.type === 'error')])} as const;\nexport const probeCode = '${p.deployedBytecode.object}' as const;\n`);
put('generated-rehearsal.ts', `export const rehearsalAbi = ${JSON.stringify(r.abi)} as const;\nexport const rehearsalCode = '${r.deployedBytecode.object}' as const;\n`);
put('generated-roundtrip.ts', `export const roundTripAbi = ${JSON.stringify(t.abi)} as const;\nexport const roundTripCode = '${t.deployedBytecode.object}' as const;\n`);
put('generated-launch.ts', `export const factoryCode = '${f.bytecode.object}' as const;\n`);
