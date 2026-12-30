// Runs a full vault life against live X Layer mainnet inside one eth_call. Nothing is deployed and nothing is spent.
// Real pools, real tokens, real ML-DSA-65 signatures from OKX's SDK, checked by X Layer's own verifier.
//   node tools/rehearse.mjs [token ...]     without tokens, uses the list below
import { readFileSync } from 'node:fs';
import {
  concat, decodeErrorResult, decodeFunctionResult, encodeAbiParameters, encodeFunctionData,
  formatEther, getContractAddress, getAddress, hexToBytes, keccak256, maxUint256, numberToHex, pad, parseAbi, parseEther, toHex, zeroAddress, zeroHash,
} from 'viem';
import { generate, sign, toHex as pqHex } from 'xlayer-pqc/ml-dsa';
import { A, client, poolsOf, xlayer } from './xlayer.mjs';

const TOKENS = JSON.parse(readFileSync(new URL('./tokens.json', import.meta.url)));
const artifact = (f, c) => JSON.parse(readFileSync(new URL(`../out/${f}.sol/${c}.json`, import.meta.url)));
const vaultArt = artifact('Vault', 'Vault'), factoryArt = artifact('VaultFactory', 'VaultFactory'), rehearsal = artifact('Rehearsal', 'Rehearsal');
const erc20 = parseAbi(['function balanceOf(address) view returns (uint256)']);
const Action = { Withdraw: 0, SetTrader: 1, RotateKey: 2, SetBackup: 3, Trade: 4 };

// ---- who is who. Addresses follow from the rehearsal contract's own address and nonce.
const STAGE = getAddress(pad('0x4d6f6174', { size: 20, dir: 'right' }));
const FEE_TO = getAddress(pad('0xfee0', { size: 20 }));
const SAFE = getAddress(pad('0x5afe01', { size: 20 }));
const at = (nonce, from = STAGE) => getContractAddress({ from, nonce: BigInt(nonce) });
const [WALLET, HOT, THIEF, FACTORY] = [at(1), at(2), at(3), at(4)];
const actorOf = { [WALLET]: 0, [HOT]: 1, [THIEF]: 2 };
const implementation = at(1, FACTORY);
const VAULT = getContractAddress({
  opcode: 'CREATE2', from: FACTORY, salt: pad(WALLET, { size: 32 }),
  bytecode: concat(['0x3d602d80600a3d3981f3363d3d373d3d3d363d73', implementation, '0x5af43d82803e903d91602b57fd5bf3']),
});

// ---- real post-quantum keys, made fresh for every run
const key = () => { const k = generate(); return { ...k, pk: pqHex(k.publicKey), hash: keccak256(pqHex(k.publicKey)) }; };
const [vaultKey, backupKey, newKey, thiefKey] = [key(), key(), key(), key()];
const sig = (k, digest) => pqHex(sign(k.secretKey, hexToBytes(digest)));
const hashOf = (types, values) => keccak256(encodeAbiParameters(types.map((type) => ({ type })), values));
const typehash = (s) => keccak256(toHex(s));
const CHAIN = BigInt(xlayer.id);

const block = await client.getBlock();
const deadline = block.timestamp + 600n;
const trader = { key: HOT, expiry: block.timestamp + 86400n, perTrade: parseEther('0.05'), dailyLimit: parseEther('0.32') };
const TRADER = [{ type: 'tuple', components: [{ type: 'address', name: 'key' }, { type: 'uint64', name: 'expiry' }, { type: 'uint128', name: 'perTrade' }, { type: 'uint128', name: 'dailyLimit' }] }];
const SWAP = [vaultArt.abi.find((x) => x.name === 'trade').inputs[0]];

const linkDigest = hashOf(['bytes32', 'uint256', 'address', 'address', 'bytes32', 'bytes32', 'bytes32', 'uint256'], [
  typehash('VaultLink(uint256 chainId,address factory,address wallet,bytes32 keyHash,bytes32 backupKeyHash,bytes32 traderHash,uint256 deadline)'),
  CHAIN, FACTORY, WALLET, vaultKey.hash, backupKey.hash, keccak256(encodeAbiParameters(TRADER, [trader])), deadline]);
const actionDigest = (action, data, nonce) => hashOf(['bytes32', 'uint256', 'address', 'uint256', 'uint256', 'uint8', 'bytes32'], [
  typehash('VaultAction(uint256 chainId,address vault,uint256 nonce,uint256 deadline,uint8 action,bytes32 dataHash)'),
  CHAIN, VAULT, nonce, deadline, action, keccak256(data)]);
const proofDigest = (hash, nonce) => hashOf(['bytes32', 'uint256', 'address', 'uint256', 'bytes32'], [
  typehash('VaultKeyProof(uint256 chainId,address vault,uint256 nonce,bytes32 newKeyHash)'), CHAIN, VAULT, nonce, hash]);
const recoveryDigest = (n) => hashOf(['bytes32', 'uint256', 'address', 'uint256', 'uint256'], [
  typehash('VaultRecovery(uint256 chainId,address vault,uint256 recoveryNonce,uint256 deadline)'), CHAIN, VAULT, n, deadline]);
const appDigest = (app, digest) => hashOf(['bytes32', 'uint256', 'address', 'address', 'address', 'bytes32'], [
  typehash('VaultAppLogin(uint256 chainId,address factory,address wallet,address app,bytes32 digest)'), CHAIN, FACTORY, WALLET, app, digest]);

// ---- the script. `want` is true, or the name of the error that must stop the call.
const steps = [];
const vaultCall = (functionName, args) => encodeFunctionData({ abi: vaultArt.abi, functionName, args });
const step = (name, from, to, data, want = true, { call, ...extra } = {}) =>
  steps.push({ name, want, call: { actor: actorOf[from], to, value: 0n, data, patchToken: zeroAddress, patchAt: 0n, ...call }, ...extra });
const swap = (token, pool, buy, amountIn) => ({ venue: pool.venue, buy, token, amountIn, minOut: 1n, deadline, route: pool.route });
const withdrawData = (token, to, amount) => encodeAbiParameters([{ type: 'address' }, { type: 'address' }, { type: 'uint256' }], [token, to, amount]);
let nonce = 0n;
/** Something signed. `signer`, `sent` and `n` differ from the honest values only in the attacks. */
const act = (name, action, data, { want = true, signer = vaultKey, shown = signer, sent = data, n = nonce, from = THIEF } = {}) => {
  step(name, from, VAULT, vaultCall('execute', [action, sent, deadline, shown.pk, sig(signer, actionDigest(action, data, n))]), want);
  if (want === true) nonce++;
};
const balance = (token, who, name) => step(name, WALLET, token, encodeFunctionData({ abi: erc20, functionName: 'balanceOf', args: [who] }), true, { read: name });

step('Open a vault: link the key, deposit 1 OKB, 0.002 OKB for trading fees', WALLET, FACTORY, encodeFunctionData({ abi: factoryArt.abi, functionName: 'open',
  args: [vaultKey.pk, sig(vaultKey, linkDigest), backupKey.hash, trader, parseEther('0.002'), deadline] }), true, { call: { value: parseEther('1.002') } });

const only = process.argv.slice(2);
const wanted = only.length ? only.map((address) => ({ address })) : TOKENS;
const pools = await Promise.all(wanted.map(async (t) => [t, await poolsOf(t.address)]));
let bought = 0n;
for (const [t, found] of pools) {
  const pool = found.find((p) => !t.venue || p.name.startsWith(t.venue)) ?? null;
  if (!pool) { console.log(`skipped ${t.address}: no OKB pool`); continue; }
  const label = `${t.symbol ?? t.address.slice(0, 10)} on ${pool.name}`;
  const amount = parseEther('0.02');
  step(`Buy ${label} with 0.02 OKB`, HOT, VAULT, vaultCall('trade', [swap(t.address, pool, true, amount)]), true, { trade: true });
  // `amountIn` is the 4th word of the struct, after the selector and the offset word.
  step(`Sell all ${label}`, HOT, VAULT, vaultCall('trade', [swap(t.address, pool, false, 0n)]), true, { trade: true, call: { patchToken: t.address, patchAt: 4n + 32n + 96n } });
  bought += amount;
  pool.token = t.address;
}
const [first] = pools.map(([, f]) => f.find((p) => p.token)).filter(Boolean);
if (!first) throw new Error('No tradable token. Run tools/find-tokens.mjs and pass one.');
const buy = (amount) => swap(first.token, first, true, amount);

step('Thief trades above the per-trade limit', HOT, VAULT, vaultCall('trade', [buy(trader.perTrade + 1n)]), 'OverTradeLimit');
for (; bought + trader.perTrade <= trader.dailyLimit; bought += trader.perTrade)
  step('Thief trades 0.05 OKB', HOT, VAULT, vaultCall('trade', [buy(trader.perTrade)]));
step('Thief trades past the daily limit', HOT, VAULT, vaultCall('trade', [buy(trader.dailyLimit - bought + 1n)]), 'OverDailyLimit');
step('A stranger tries to trade', THIEF, VAULT, vaultCall('trade', [buy(1n)]), 'NotAllowed');

const steal = withdrawData(zeroAddress, THIEF, parseEther('0.1'));
const honest = withdrawData(zeroAddress, SAFE, parseEther('0.1'));
act('Thief withdraws with their own post-quantum key', Action.Withdraw, steal, { want: 'BadKey', signer: thiefKey, from: HOT });
act('Thief withdraws showing the real public key', Action.Withdraw, steal, { want: 'BadSignature', signer: thiefKey, shown: vaultKey, from: HOT });
act('Thief redirects a real withdrawal', Action.Withdraw, honest, { want: 'BadSignature', sent: steal, from: HOT });
act('Withdraw 0.1 OKB with the vault key', Action.Withdraw, honest);
act('Thief replays that withdrawal', Action.Withdraw, honest, { want: 'BadSignature', n: 0n, from: HOT });
act('Trade 0.1 OKB, above the limits, with the vault key', Action.Trade, encodeAbiParameters(SWAP, [buy(parseEther('0.1'))]));

step('The opening wallet freezes trading', WALLET, VAULT, vaultCall('freeze'));
step('Trading key after the freeze', HOT, VAULT, vaultCall('trade', [buy(1000n)]), 'NotAllowed');
act('Trading back on, with new limits', Action.SetTrader, encodeAbiParameters(TRADER, [{ ...trader, dailyLimit: parseEther('0.5') }]));
step('Trading key works again', HOT, VAULT, vaultCall('trade', [buy(parseEther('0.01'))]));

const digest = typehash('log in to an example app');
const app = (functionName, args) => encodeFunctionData({ abi: factoryArt.abi, functionName, args });
const appSig = sig(vaultKey, appDigest(SAFE, digest));
step('Another app checks an approval', THIEF, FACTORY, app('isAuthorized', [WALLET, SAFE, digest, vaultKey.pk, appSig]), true, { equals: 1n });
step('The same approval shown to a different app', THIEF, FACTORY, app('isAuthorized', [WALLET, THIEF, digest, vaultKey.pk, appSig]), true, { equals: 0n });

const rotate = (k, prover) => encodeAbiParameters([{ type: 'bytes' }, { type: 'bytes' }], [k.pk, sig(prover, proofDigest(k.hash, nonce))]);
act('Replace the vault key without proof of the new one', Action.RotateKey, rotate(newKey, thiefKey), { want: 'BadSignature' });
act('Replace the vault key', Action.RotateKey, rotate(newKey, newKey));
act('Withdraw with the old vault key', Action.Withdraw, honest, { want: 'BadKey' });
const recover = vaultCall('startRecovery', [deadline, backupKey.pk, sig(backupKey, recoveryDigest(0n))]);
step('Backup key starts a recovery', THIEF, VAULT, recover);
step('Finish the recovery before two days are over', THIEF, VAULT, vaultCall('finishRecovery'), 'TooEarly');
act('Withdraw every token bought', Action.Withdraw, withdrawData(first.token, SAFE, maxUint256), { signer: newKey });
step('That stopped the recovery, and it cannot be replayed', THIEF, VAULT, recover, 'BadSignature');
act('Withdraw all remaining OKB with the new vault key', Action.Withdraw, withdrawData(zeroAddress, SAFE, maxUint256), { signer: newKey });
balance(A.WOKB, VAULT, 'OKB left in the vault');
balance(A.WOKB, FEE_TO, 'trade fees collected');
balance(first.token, VAULT, 'tokens left in the vault');

// ---- one eth_call
const data = encodeFunctionData({ abi: rehearsal.abi, functionName: 'run', args: [
  { wokb: A.WOKB, v2: A.V2, v3: A.V3, v4: A.V4, feeTo: FEE_TO, feeBps: 25n, actors: 3n, wallet: WALLET, vault: VAULT }, steps.map((s) => s.call)] });
const raw = await client.request({ method: 'eth_call', params: [{ to: STAGE, data, gas: numberToHex(45_000_000) }, numberToHex(block.number),
  { [STAGE]: { code: rehearsal.deployedBytecode.object, nonce: '0x1', balance: numberToHex(parseEther('2')) } }] });
const results = decodeFunctionResult({ abi: rehearsal.abi, functionName: 'run', data: raw });

const errorOf = (ret) => { try { return decodeErrorResult({ abi: [...vaultArt.abi, ...factoryArt.abi], data: ret }).errorName; } catch { return ret === '0x' ? 'no reason' : ret.slice(0, 74); } };
let bad = 0;
console.log(`X Layer mainnet, block ${block.number}. Simulated: nothing deployed, nothing spent.\n`);
results.forEach((r, i) => {
  const s = steps[i];
  const got = r.ok ? true : errorOf(r.ret);
  const num = r.ok && r.ret !== '0x' && r.ret.length === 66 ? BigInt(r.ret) : null;
  let fine = got === s.want && (s.equals === undefined || s.equals === num);
  if (s.read) { fine &&= s.read.startsWith('trade fees') ? num > 0n : num === 0n; }
  if (!fine) bad++;
  const note = s.read ? formatEther(num ?? 0n) : s.equals !== undefined ? (num === 1n ? 'yes' : 'no') : s.want !== true ? `stopped: ${got}` : r.ok ? (s.trade ? `ok, got ${s.name.startsWith('Sell') ? formatEther(num) + ' OKB' : num}` : 'ok') : `FAILED: ${got}`;
  console.log(`${fine ? '✓' : '✗'} ${s.name} → ${note}${s.read ? '' : `  (${r.gas} gas)`}`);
});
console.log(bad ? `\n${bad} of ${results.length} steps went wrong.` : `\nAll ${results.length} steps went as they should.`);
process.exit(bad ? 1 : 0);
