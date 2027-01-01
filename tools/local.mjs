// A private copy of X Layer for trying the app. Nothing here touches the real chain, and its OKB is play money.
// Needs `npm run local:chain` running in another terminal. Then: node tools/local.mjs
// Local chains lack X Layer's ML-DSA verifier, so a stand-in that accepts every well-formed signature takes its place.
// `npm run rehearse` is what tests the real one.
import { readFileSync, writeFileSync } from 'node:fs';
import { createTestClient, createWalletClient, encodeDeployData, http, parseEther, publicActions, walletActions } from 'viem';
import { A, xlayer } from './xlayer.mjs';

const RPC = process.env.LOCAL_RPC ?? 'http://127.0.0.1:8545';
const chain = createTestClient({ chain: xlayer, mode: 'anvil', transport: http(RPC, { timeout: 60_000 }) }).extend(publicActions).extend(walletActions);
// Anvil's public test account: worthless everywhere.
const [wallet] = await chain.getAddresses();
await chain.setCode({ address: '0x786c617965720000000000000000000000000100', bytecode: '0x6114ad361460005260206000f3' }); // calldata is 5293 bytes
await chain.setCode({ address: wallet, bytecode: '0x' });
await chain.setBalance({ address: wallet, value: parseEther('100') });
// The copy's clock starts at the block it was taken from. Two-day waits are compared with this computer's clock.
const now = BigInt(Math.floor(Date.now() / 1000));
if ((await chain.getBlock()).timestamp < now) await chain.setNextBlockTimestamp({ timestamp: now });
const { abi, bytecode } = JSON.parse(readFileSync(new URL('../out/VaultFactory.sol/VaultFactory.json', import.meta.url)));
const hash = await chain.sendTransaction({ account: wallet, data: encodeDeployData({ abi, bytecode: bytecode.object, args: [A.WOKB, A.V2, A.V3, A.V4, '0x000000000000000000000000000000000000fee0', 25n] }) });
const { contractAddress } = await chain.waitForTransactionReceipt({ hash });
writeFileSync(new URL('../app/.env.development.local', import.meta.url), `NEXT_PUBLIC_RPC=${RPC}\nNEXT_PUBLIC_FACTORY=${contractAddress}\nNEXT_PUBLIC_LOCAL=1\n`);
console.log(`factory ${contractAddress}\nwallet  ${wallet}`);
