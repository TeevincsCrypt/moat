// Compares every message the app signs with what the contracts expect, and checks real signatures over them.
// The local copy accepts any signature, so the browser walkthrough alone would miss a mistake here.
// Needs `npm run local:chain` and `npm run local:setup`.
import { readFileSync } from 'node:fs';
import { createTestClient, createWalletClient, decodeAbiParameters, getAddress, hexToBytes, http, publicActions, zeroHash } from 'viem';
import { verify } from 'xlayer-pqc/ml-dsa';
import * as app from '../app/lib/keys.ts';
import { xlayer } from './xlayer.mjs';

const art = (n) => JSON.parse(readFileSync(new URL(`../out/${n}.sol/${n}.json`, import.meta.url))).abi;
const factory = getAddress(readFileSync(new URL('../app/.env.development.local', import.meta.url), 'utf8').match(/FACTORY=(\S+)/)[1]);
const transport = http('http://127.0.0.1:8545');
const chain = createTestClient({ chain: xlayer, mode: 'anvil', transport }).extend(publicActions);
const account = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8';
await chain.setCode({ address: account, bytecode: '0x' });
const snapshot = await chain.snapshot();
let bad = 0;
const same = (name, a, b) => { if (a !== b) bad++; console.log(`${a === b ? '✓' : '✗'} ${name}`); };
const good = (key, digest, sig) => verify(hexToBytes(key.publicKey), hexToBytes(digest), hexToBytes(sig));
try {
  const phrase = app.newPhrase(), key = app.openKey(app.seedOf(phrase)), next = app.openKey(app.seedOf(app.newPhrase()));
  same('the same words give the same key', app.openKey(app.seedOf(`  ${phrase.toUpperCase()} `)).hash, key.hash);
  const box = await app.lock(app.seedOf(phrase), 'a password');
  same('the locked key opens with its password', app.openKey(await app.unlock(box, 'a password')).hash, key.hash);
  same('and not with another', await app.unlock(box, 'a passwore').then(() => 'opened', (e) => e.constructor.name), 'WrongPassword');
  const deadline = (await chain.getBlock()).timestamp + 600n;
  const trader = { key: account, expiry: deadline, perTrade: 5n, dailyLimit: 9n };
  const read = (address, abi, functionName, args = []) => chain.readContract({ address, abi, functionName, args });
  const link = app.linkDigest(factory, account, key.hash, next.hash, trader, deadline);
  same('opening a vault', link, await read(factory, art('VaultFactory'), 'linkDigest', [account, key.hash, next.hash, trader, deadline]));
  same('  with a real signature', good(key, link, key.sign(link)), true);
  const wallet = createWalletClient({ account, chain: xlayer, transport });
  await wallet.writeContract({ address: factory, abi: art('VaultFactory'), functionName: 'open', args: [key.publicKey, key.sign(link), zeroHash, trader, 0n, deadline], value: 10n, gas: 1_000_000n });
  const vault = await read(factory, art('VaultFactory'), 'vaultOf', [account]), abi = art('Vault');
  const nonce = await read(vault, abi, 'nonce');
  const swap = { venue: 2, buy: false, token: account, amountIn: 7n, minOut: 3n, deadline, route: '0x1234' };
  for (const [name, action, data] of [['withdrawing', 0, app.encodeWithdraw(account, vault, 5n)], ['setting limits', 1, app.encodeTrader(trader)], ['a vault key trade', 4, app.encodeSwap(swap)]])
    same(name, app.actionDigest(vault, nonce, deadline, action, data), await read(vault, abi, 'actionDigest', [action, data, deadline]));
  const [pk, proof] = decodeAbiParameters([{ type: 'bytes' }, { type: 'bytes' }], app.encodeRotation(vault, nonce, next));
  same('replacing the vault key', pk === next.publicKey && good(next, await read(vault, abi, 'keyProofDigest', [next.hash]), proof), true);
  same('starting a recovery', app.recoveryDigest(vault, 0n, deadline), await read(vault, abi, 'recoveryDigest', [deadline]));
} finally { await chain.revert({ id: snapshot }); }
process.exit(bad ? 1 : 0);
