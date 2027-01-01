'use client';
import { useQuery } from '@tanstack/react-query';
import { DEMO_VAULT, client } from '@/lib/chain';
import { amount } from '@/lib/format';

/** What the public vault holds now, read from X Layer. Nothing is shown in its place if it can't be read. */
export function Proof() {
  const { data } = useQuery({ queryKey: ['proof'], enabled: !!DEMO_VAULT, queryFn: () => client.getBalance({ address: DEMO_VAULT! }) });
  return data === undefined ? <><b>1 key</b>can withdraw, and it isn’t the one you trade with</> : <><b>{amount(data)} OKB</b>in our public vault right now. Real money, and you may try to take it.</>;
}
