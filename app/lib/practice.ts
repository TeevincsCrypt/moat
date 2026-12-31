// A practice vault that exists only inside one free eth_call: the real contracts, live X Layer state and the real
// ML-DSA verifier. Nothing is deployed. Earlier moves that worked are played again before each new one, so the vault
// seems to remember them.
import { concat, decodeErrorResult, encodeAbiParameters, encodeFunctionData, erc20Abi, getAddress, getContractAddress, maxUint256, pad, parseAbi, parseEther, zeroAddress, zeroHash, type Address, type Hex } from 'viem';
import { V2_FACTORY, V3_FACTORY, V4_MANAGER, WOKB, chainNow, client } from './chain';
import { factoryAbi, vaultAbi } from './generated';
import { rehearsalAbi, rehearsalCode } from './generated-rehearsal';
import { Action, actionDigest, encodeTrader, encodeWithdraw, linkDigest, openKey, recoveryDigest, type ActionId, type VaultKey } from './keys';

const STAGE = getAddress(pad('0x4d6f6174', { size: 20, dir: 'right' }));
const made = (nonce: bigint, from: Address = STAGE) => getContractAddress({ from, nonce });
export const [OWNER, THIEF, , FACTORY] = [made(1n), made(2n), made(3n), made(4n)];
export const PRACTICE_VAULT = getContractAddress({ opcode: 'CREATE2', from: FACTORY, salt: pad(OWNER, { size: 32 }),
  bytecode: concat(['0x3d602d80600a3d3981f3363d3d373d3d3d363d73', made(1n, FACTORY), '0x5af43d82803e903d91602b57fd5bf3']) });
export const DEPOSIT = parseEther('1'), PER_TRADE = parseEther('0.05'), DAILY = parseEther('0.2');
const MULTICALL: Address = '0xcA11bde05977b3631167028862bE2a173976CA11';
const USDC: Address = '0xB6CEceAB302E2E4948951eE7843FC24E92933061';

const random = () => openKey(crypto.getRandomValues(new Uint8Array(32)));
export type Cast = { owner: VaultKey; thief: VaultKey };
export const cast = (): Cast => ({ owner: random(), thief: random() });

/** Whose signature comes with a request that needs the vault key. */
export type Signer = 'none' | 'own' | 'forged' | 'owner';
export type Move =
  | { kind: 'wallet' }
  | { kind: 'withdraw'; to: Address; amount: bigint; by: Signer }
  | { kind: 'limits'; perTrade: bigint; daily: bigint; by: Signer }
  | { kind: 'buy'; amount: bigint }
  | { kind: 'sell' } | { kind: 'backup' } | { kind: 'pool' } | { kind: 'freeze' }
  | { kind: 'raw'; data: Hex };
type Call = { actor: number; to: Address; value: bigint; data: Hex; patchToken: Address; patchAt: bigint };

/** Where everything is. `today` is what the trading key may still spend. */
export type Scene = { vault: bigint; usdc: bigint; pocket: bigint; today: bigint };
export type Outcome = Scene & { ok: boolean; error: string | null };
export const FRESH: Scene = { vault: DEPOSIT, usdc: 0n, pocket: 0n, today: DAILY };

export async function play({ owner, thief }: Cast, past: Move[], move: Move): Promise<Outcome> {
  const now = await chainNow();
  const deadline = now + 600n;
  const trader = { key: THIEF, expiry: now + 86_400n, perTrade: PER_TRADE, dailyLimit: DAILY };
  const call = (actor: number, to: Address, data: Hex, value = 0n): Call => ({ actor, to, value, data, patchToken: zeroAddress, patchAt: 0n });
  const opening = call(0, FACTORY, encodeFunctionData({ abi: factoryAbi, functionName: 'open',
    args: [owner.publicKey, owner.sign(linkDigest(FACTORY, OWNER, owner.hash, zeroHash, trader, deadline)), zeroHash, trader, 0n, deadline] }), DEPOSIT);
  const signed = (action: ActionId, data: Hex, by: Signer) => {
    const digest = actionDigest(PRACTICE_VAULT, 0n, deadline, action, data);
    const [shown, signature]: [Hex, Hex] = by === 'none' ? ['0x', '0x'] : [by === 'own' ? thief.publicKey : owner.publicKey, (by === 'owner' ? owner : thief).sign(digest)];
    return call(1, PRACTICE_VAULT, encodeFunctionData({ abi: vaultAbi, functionName: 'execute', args: [action, data, deadline, shown, signature] }));
  };
  const swap = (buy: boolean, amountIn: bigint) => call(1, PRACTICE_VAULT, encodeFunctionData({ abi: vaultAbi, functionName: 'trade',
    args: [{ venue: 1, buy, token: USDC, amountIn, minOut: 1n, deadline, route: encodeAbiParameters([{ type: 'uint24' }], [100]) }] }));
  const build = (m: Move): Call => {
    switch (m.kind) {
      case 'wallet': return call(0, THIEF, '0x', DEPOSIT);
      case 'withdraw': return signed(Action.Withdraw, encodeWithdraw(zeroAddress, m.to, m.amount), m.by);
      case 'limits': return signed(Action.SetTrader, encodeTrader({ ...trader, perTrade: m.perTrade, dailyLimit: m.daily }), m.by);
      case 'buy': return swap(true, m.amount);
      // Everything it holds: the amount is the fourth word after the selector and the offset.
      case 'sell': return { ...swap(false, 1n), patchToken: USDC, patchAt: 132n };
      case 'backup': return call(1, PRACTICE_VAULT, encodeFunctionData({ abi: vaultAbi, functionName: 'startRecovery', args: [deadline, thief.publicKey, thief.sign(recoveryDigest(PRACTICE_VAULT, 0n, deadline))] }));
      case 'pool': return call(1, PRACTICE_VAULT, encodeFunctionData({ abi: vaultAbi, functionName: 'uniswapV3SwapCallback', args: [DEPOSIT, 0n, encodeAbiParameters([{ type: 'address' }, { type: 'uint256' }], [WOKB, DEPOSIT])] }));
      case 'freeze': return call(1, PRACTICE_VAULT, encodeFunctionData({ abi: vaultAbi, functionName: 'freeze' }));
      case 'raw': return call(1, PRACTICE_VAULT, m.data);
    }
  };
  const tries = [...past, move].map(build);
  const held = (token: Address) => call(0, token, encodeFunctionData({ abi: erc20Abi, functionName: 'balanceOf', args: [PRACTICE_VAULT] }));
  const native = (who: Address) => call(0, MULTICALL, encodeFunctionData({ abi: parseAbi(['function getEthBalance(address) view returns (uint256)']), functionName: 'getEthBalance', args: [who] }));
  const look = [native(PRACTICE_VAULT), held(WOKB), held(USDC), native(THIEF), call(0, PRACTICE_VAULT, encodeFunctionData({ abi: vaultAbi, functionName: 'remainingToday' }))];
  const { result } = await client.simulateContract({
    address: STAGE, abi: rehearsalAbi, functionName: 'run', gas: 45_000_000n,
    args: [{ wokb: WOKB, v2: V2_FACTORY, v3: V3_FACTORY, v4: V4_MANAGER, feeTo: '0x000000000000000000000000000000000000fee0', feeBps: 25n, actors: 3n, wallet: OWNER, vault: PRACTICE_VAULT }, [opening, ...tries, ...look]],
    stateOverride: [{ address: STAGE, code: rehearsalCode, nonce: 1, balance: parseEther('2') }],
  });
  if (!result[0].ok) throw new Error('The practice vault did not open.');
  const last = result[tries.length];
  const [okb, wrapped, usdc, pocket, today] = result.slice(-look.length).map((r) => BigInt(r.ret));
  let error: string | null = null;
  if (!last.ok) try { error = decodeErrorResult({ abi: vaultAbi, data: last.ret }).errorName; } catch { error = 'reverted'; }
  return { ok: last.ok, error, vault: okb + wrapped, usdc, pocket, today };
}
