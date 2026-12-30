import { BaseError, ContractFunctionRevertedError, UserRejectedRequestError } from 'viem';
import { WrongPassword } from './keys';

export const plain: Record<string, string> = {
  NotAllowed: 'This key is not allowed to do that.',
  AlreadyOpen: 'This vault is already open.',
  AlreadyLinked: 'This wallet already has a vault. Restore it instead.',
  BadSignature: 'X Layer rejected the vault key signature.',
  Expired: 'That took too long, or your trading key has expired. Try again, or renew the key under Safety.',
  OverTradeLimit: 'That is above your per-trade limit.',
  OverDailyLimit: 'That is above what is left of your daily limit.',
  NotBoughtHere: 'The trading key can only sell tokens this vault bought. Use your vault key for the rest.',
  BadSwap: 'The pool or token tried to take more than agreed, so the vault refused.',
  NoPool: 'There is no pool for this token and OKB.',
  TooLittleOut: 'The price moved too far. Get a fresh quote, or allow more slippage.',
  BadKey: 'That is not this vault’s key.',
  TooEarly: 'The two-day wait is not over yet.',
  AlreadyStarted: 'A recovery is already running.',
  SendFailed: 'The receiving address refused the OKB.',
  BadTraderGas: 'The OKB for network fees must be part of what you send.',
};

/** A message written for people, for errors we raise ourselves. */
export class Plain extends Error {}

export function errorName(e: unknown): string | null {
  if (!(e instanceof BaseError)) return null;
  const r = e.walk((x) => x instanceof ContractFunctionRevertedError);
  return r instanceof ContractFunctionRevertedError ? (r.data?.errorName ?? r.reason ?? 'reverted') : null;
}

export function explain(e: unknown): string {
  if (e instanceof Plain) return e.message;
  if (e instanceof WrongPassword) return 'That password is not right.';
  if (e instanceof BaseError && e.walk((x) => x instanceof UserRejectedRequestError)) return 'You cancelled this in your wallet.';
  const name = errorName(e);
  if (name) return plain[name] ?? 'The token or its pool refused this trade.';
  const text = e instanceof Error ? e.message : String(e);
  if (/insufficient funds|exceeds the balance/i.test(text)) return 'There is not enough OKB to pay the network fee.';
  if (/rate limit|429/i.test(text)) return 'X Layer is busy. Wait a few seconds and try again.';
  if (/fetch|timed? ?out|HTTP request/i.test(text)) return 'Could not reach X Layer. Check your connection and try again.';
  return 'Something went wrong, and nothing was sent. Try again.';
}
