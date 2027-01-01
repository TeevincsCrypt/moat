// Runs against X Layer mainnet with free calls. To show an accepted approval, one call pretends that our test vault
// has a throwaway key. Nothing on X Layer changes, and X Layer's own verifier checks the signature.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createPublicClient, hexToBytes, http, keccak256, parseAbi, toHex } from 'viem';
import { keygenFromSeed, sign } from 'xlayer-pqc/ml-dsa';
import { MOAT, appDigest, digestOf, isApproved, keyOf } from '../dist/index.js';

const client = createPublicClient({ transport: http('https://rpc.xlayer.tech', { retryCount: 5, retryDelay: 800 }) });
const wallet = '0x1041942AF3baA55FaD9DF679cbCE1D0944C716c1', app = '0x000000000000000000000000000000000000a11c';

test('a wallet with a vault has a key, and one without has none', async () => {
  assert.match(await keyOf(client, wallet), /^0x[0-9a-f]{64}$/);
  assert.equal(await keyOf(client, '0x000000000000000000000000000000000000dEaD'), null);
});
test('what gets signed is the same as in the contract', async () => {
  const digest = digestOf('Sign in to Example, code 7Q2X');
  const onchain = await client.readContract({ address: MOAT, abi: parseAbi(['function appDigest(address,address,bytes32) view returns (bytes32)']), functionName: 'appDigest', args: [wallet, app, digest] });
  assert.equal(appDigest(wallet, app, digest), onchain);
});
test('a made-up approval is refused', async () => {
  assert.equal(await isApproved(client, { wallet, app, message: 'hello' }, { publicKey: toHex(new Uint8Array(1952).fill(7)), signature: toHex(new Uint8Array(3309).fill(7)) }), false);
});
test('X Layer accepts a real approval, once per app, message and wallet', async () => {
  const { publicKey, secretKey } = keygenFromSeed(crypto.getRandomValues(new Uint8Array(32))), pk = toHex(publicKey), message = `Sign in to Example, code ${crypto.randomUUID()}`;
  const signature = toHex(sign(secretKey, hexToBytes(appDigest(wallet, app, digestOf(message)))));
  const vault = await client.readContract({ address: MOAT, abi: parseAbi(['function vaultOf(address) view returns (address)']), functionName: 'vaultOf', args: [wallet] });
  // The vault keeps its key's hash in storage slot 1.
  const pretend = { readContract: (args) => client.readContract({ ...args, stateOverride: [{ address: vault, stateDiff: [{ slot: toHex(1, { size: 32 }), value: keccak256(pk) }] }] }) };
  const proof = { publicKey: pk, signature }, stranger = '0x000000000000000000000000000000000000beef';
  const ask = (change, from = pretend) => isApproved(from, { wallet, app, message, ...change }, proof);
  assert.equal(await ask({}), true);
  assert.equal(await ask({ app: stranger }), false, 'another app');
  assert.equal(await ask({ message: 'something else' }), false, 'another message');
  assert.equal(await ask({ wallet: stranger }), false, 'another wallet');
  assert.equal(await ask({}, client), false, 'the real key on X Layer is a different one');
});
