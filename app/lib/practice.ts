// A practice vault that exists only inside one free eth_call: the real contracts, live X Layer state and the real
// ML-DSA verifier. Nothing is deployed. Every attack starts from the same freshly opened vault.
import { concat, decodeErrorResult, encodeAbiParameters, encodeFunctionData, erc20Abi, getAddress, getContractAddress, maxUint256, pad, parseAbi, parseEther, zeroAddress, zeroHash, type Address, type Hex } from 'viem';
import { V2_FACTORY, V3_FACTORY, V4_MANAGER, WOKB, chainNow, client } from './chain';
import { factoryAbi, vaultAbi } from './generated';
import { rehearsalAbi, rehearsalCode } from './generated-rehearsal';
import { Action, actionDigest, encodeSwap, encodeTrader, encodeWithdraw, linkDigest, openKey, type ActionId, type VaultKey } from './keys';

const STAGE = getAddress(pad('0x4d6f6174', { size: 20, dir: 'right' }));
const made = (nonce: bigint, from: Address = STAGE) => getContractAddress({ from, nonce });
const [OWNER, THIEF, , FACTORY] = [made(1n), made(2n), made(3n), made(4n)];
export const PRACTICE_VAULT = getContractAddress({ opcode: 'CREATE2', from: FACTORY, salt: pad(OWNER, { size: 32 }),
  bytecode: concat(['0x3d602d80600a3d3981f3363d3d373d3d3d363d73', made(1n, FACTORY), '0x5af43d82803e903d91602b57fd5bf3']) });
export const DEPOSIT = parseEther('1'), PER_TRADE = parseEther('0.05'), DAILY = parseEther('0.2');
const MULTICALL: Address = '0xcA11bde05977b3631167028862bE2a173976CA11';
const USDC: Address = '0xB6CEceAB302E2E4948951eE7843FC24E92933061';

const random = () => openKey(crypto.getRandomValues(new Uint8Array(32)));
export type Cast = { owner: VaultKey; thief: VaultKey };
export const cast = (): Cast => ({ owner: random(), thief: random() });

export type AttackId = 'withdraw' | 'forge' | 'limits' | 'backup' | 'callback' | 'big' | 'drain' | 'trade' | 'owner';
type Call = { actor: number; to: Address; value: bigint; data: Hex; patchToken: Address; patchAt: bigint };

export type Outcome = { ok: boolean; error: string | null; left: bigint; bought: bigint; trades: number };

export async function attempt(id: AttackId, { owner, thief }: Cast): Promise<Outcome> {
  const now = await chainNow();
  const deadline = now + 600n;
  const trader = { key: THIEF, expiry: now + 86_400n, perTrade: PER_TRADE, dailyLimit: DAILY };
  const call = (actor: number, to: Address, data: Hex, value = 0n): Call => ({ actor, to, value, data, patchToken: zeroAddress, patchAt: 0n });
  const opening = call(0, FACTORY, encodeFunctionData({ abi: factoryAbi, functionName: 'open',
    args: [owner.publicKey, owner.sign(linkDigest(FACTORY, OWNER, owner.hash, zeroHash, trader, deadline)), zeroHash, trader, 0n, deadline] }), DEPOSIT);
  const signed = (action: ActionId, data: Hex, signer: VaultKey, shown = signer) => call(1, PRACTICE_VAULT, encodeFunctionData({ abi: vaultAbi, functionName: 'execute',
    args: [action, data, deadline, shown.publicKey, signer.sign(actionDigest(PRACTICE_VAULT, 0n, deadline, action, data))] }));
  const swap = (amountIn: bigint) => ({ venue: 1, buy: true, token: USDC, amountIn, minOut: 1n, deadline, route: encodeAbiParameters([{ type: 'uint24' }], [100]) });
  const trade = (n: bigint) => call(1, PRACTICE_VAULT, encodeFunctionData({ abi: vaultAbi, functionName: 'trade', args: [swap(n)] }));
  const loot = encodeWithdraw(zeroAddress, THIEF, maxUint256);

  const moves: Record<AttackId, () => Call[]> = {
    withdraw: () => [signed(Action.Withdraw, loot, thief)],
    forge: () => [signed(Action.Withdraw, loot, thief, owner)],
    limits: () => [signed(Action.SetTrader, encodeTrader({ ...trader, perTrade: DEPOSIT, dailyLimit: DEPOSIT }), thief, owner)],
    backup: () => [call(1, PRACTICE_VAULT, encodeFunctionData({ abi: vaultAbi, functionName: 'startRecovery', args: [deadline, thief.publicKey, thief.sign(zeroHash)] }))],
    callback: () => [call(1, PRACTICE_VAULT, encodeFunctionData({ abi: vaultAbi, functionName: 'uniswapV3SwapCallback', args: [DEPOSIT, 0n, encodeAbiParameters([{ type: 'address' }, { type: 'uint256' }], [WOKB, DEPOSIT])] }))],
    big: () => [trade(PER_TRADE + 1n)],
    drain: () => [trade(PER_TRADE), trade(PER_TRADE), trade(PER_TRADE), trade(PER_TRADE), trade(PER_TRADE)],
    trade: () => [trade(parseEther('0.02'))],
    owner: () => [signed(Action.Withdraw, encodeWithdraw(zeroAddress, OWNER, maxUint256), owner)],
  };
  const tries = moves[id]();
  const look = (token: Address) => call(0, token, encodeFunctionData({ abi: erc20Abi, functionName: 'balanceOf', args: [PRACTICE_VAULT] }));
  const native = call(0, MULTICALL, encodeFunctionData({ abi: parseAbi(['function getEthBalance(address) view returns (uint256)']), functionName: 'getEthBalance', args: [PRACTICE_VAULT] }));
  const calls = [opening, ...tries, native, look(WOKB), look(USDC)];
  const { result } = await client.simulateContract({
    address: STAGE, abi: rehearsalAbi, functionName: 'run', gas: 45_000_000n,
    args: [{ wokb: WOKB, v2: V2_FACTORY, v3: V3_FACTORY, v4: V4_MANAGER, feeTo: '0x000000000000000000000000000000000000fee0', feeBps: 25n, actors: 3n, wallet: OWNER, vault: PRACTICE_VAULT }, calls],
    stateOverride: [{ address: STAGE, code: rehearsalCode, nonce: 1, balance: parseEther('2') }],
  });
  if (!result[0].ok) throw new Error('The practice vault did not open.');
  const results = result.slice(1, 1 + tries.length), last = results[results.length - 1];
  const traded = results.filter((r) => r.ok).length;
  const [okb, wrapped, bought] = result.slice(-3).map((r) => BigInt(r.ret));
  const isTrade = id === 'big' || id === 'drain' || id === 'trade';
  let error: string | null = null;
  if (!last.ok) try { error = decodeErrorResult({ abi: vaultAbi, data: last.ret }).errorName; } catch { error = 'reverted'; }
  return { ok: last.ok, error, left: okb + wrapped, bought, trades: isTrade ? traded : 0 };
}
