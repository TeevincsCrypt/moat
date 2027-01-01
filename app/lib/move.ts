import { erc20Abi, getAddress, type Address } from 'viem';
import { sendFromWallet, type GetWallet } from './actions';
import { client } from './chain';
import { Plain, errorName } from './errors';
import { roundTripAbi, roundTripCode } from './generated-roundtrip';
import { popular } from './market';
import { readToken, type Token } from './pools';

export type Bag = Token & { balance: bigint };

const balanceOf = (token: Address, who: Address) => client.readContract({ address: token, abi: erc20Abi, functionName: 'balanceOf', args: [who] });
export async function bagOf(token: Address, who: Address): Promise<Bag> {
  const [info, balance] = await Promise.all([readToken(token), balanceOf(token, who)]).catch(() => { throw new Plain('That is not a token on X Layer.'); });
  return { ...info, balance };
}
/** Which of the tokens that trade most does this wallet hold? There is no full list of a wallet's tokens to read. */
export async function findBags(who: Address, also: Address[] = []): Promise<{ bags: Bag[]; looked: number }> {
  const all = [...new Set([...also, ...(await popular())].map((a) => getAddress(a)))];
  const held = (await Promise.all(all.map((a) => balanceOf(a, who).then((n) => (n > 0n ? a : null), () => null)))).filter((a) => a !== null);
  return { looked: all.length, bags: (await Promise.all(held.map((a) => bagOf(a, who).catch(() => null)))).filter((b) => b !== null) };
}

/**
 * Plays the move through inside one free call: in, and straight out again. Some tokens take a cut each time, and scam
 * tokens let you send but not the next holder. Those would be stuck in the vault for good.
 */
export async function dryRun(token: Address, wallet: Address, vault: Address, amount: bigint): Promise<{ got: bigint; back: bigint }> {
  try {
    const { result } = await client.simulateContract({
      address: wallet, abi: roundTripAbi, functionName: 'go', args: [token, vault, amount],
      stateOverride: [{ address: wallet, code: roundTripCode }, { address: vault, code: roundTripCode }],
    });
    return { got: result[0], back: result[1] };
  } catch (e) { if (errorName(e)) return { got: 0n, back: 0n }; throw e; }
}

/** Some tokens answer a transfer with nothing at all, so no answer is asked for. What arrived is counted instead. */
const transferAbi = [{ type: 'function', name: 'transfer', stateMutability: 'nonpayable', inputs: [{ name: 'to', type: 'address' }, { name: 'amount', type: 'uint256' }], outputs: [] }] as const;
export async function moveIn(get: GetWallet, token: Address, vault: Address, amount: bigint) {
  const before = await balanceOf(token, vault);
  const receipt = await sendFromWallet(get, { address: token, abi: transferAbi, functionName: 'transfer', args: [vault, amount] });
  const got = (await balanceOf(token, vault)) - before;
  if (got <= 0n) throw new Plain('The transaction went through, but nothing reached the vault. Look at it in your wallet’s history.');
  return { hash: receipt.transactionHash, got };
}
