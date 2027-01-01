// The labels on tokens go by address, never by name. Asks Circle's own contract on X Layer which USDC is theirs.
import assert from 'node:assert/strict';
import { pad, parseAbi } from 'viem';
import { labelOf } from '../app/lib/known.ts';
import { client } from './xlayer.mjs';
const usdc = await client.readContract({ address: '0xfd78EE919681417d192449715b2594ab58f5D002', abi: parseAbi(['function getLocalToken(uint32,bytes32) view returns (address)']), functionName: 'getLocalToken', args: [0, pad('0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48')] });
const other = '0x000000000000000000000000000000000000beef', hour = 3_600_000, kind = (...a) => labelOf(...a)?.kind ?? null;
assert.equal(kind(usdc, 'USDC'), 'verified');
assert.equal(kind(usdc.toLowerCase(), 'USDC', Date.now()), 'verified');
for (const name of ['USDC', 'usdc', ' USDC ', '$USDC', 'ＵＳＤＣ', 'U.S.D.C']) assert.equal(kind(other, name), 'copy', name);
assert.equal(kind(other, 'CAT', Date.now() - hour), 'new');
assert.equal(kind(other, 'CAT', Date.now() - 49 * hour), null);
assert.equal(kind(other, 'CAT'), null);
console.log(`✓ labels go by address, and Circle's contract names ${usdc}`);
