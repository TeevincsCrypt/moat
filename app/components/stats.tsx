'use client';
import { useQuery } from '@tanstack/react-query';
import { FACTORY, TEAM_VAULTS, client } from '@/lib/chain';
import { amount } from '@/lib/format';
import { factoryAbi, vaultAbi } from '@/lib/generated';
import { NotLaunched } from './frame';
import { Addr, Problem } from './ui';

export function StatsScreen() {
  const stats = useQuery({
    queryKey: ['stats'], enabled: !!FACTORY, refetchInterval: 60_000,
    queryFn: async () => {
      const count = Number(await client.readContract({ address: FACTORY!, abi: factoryAbi, functionName: 'vaultCount' }));
      const all = [];
      for (let from = 0; from < count; from += 200) all.push(...await Promise.all(Array.from({ length: Math.min(200, count - from) }, async (_, i) => {
        const vault = await client.readContract({ address: FACTORY!, abi: factoryAbi, functionName: 'vaults', args: [BigInt(from + i)] });
        const [volume, , activeDays, trades] = await client.readContract({ address: vault, abi: vaultAbi, functionName: 'activity' });
        return { vault, volume, activeDays, trades, team: TEAM_VAULTS.includes(vault.toLowerCase()) };
      })));
      return all;
    },
  });
  const users = stats.data?.filter((v) => !v.team) ?? [], team = stats.data?.filter((v) => v.team) ?? [];
  const sum = (l: typeof users) => l.reduce((n, v) => n + v.volume, 0n), trades = (l: typeof users) => l.reduce((n, v) => n + v.trades, 0);
  return (
    <main className="wide">
      <h1>Stats</h1>
      <p>Counted by the vault contracts and read straight from X Layer by your browser. Our own test vaults are listed apart.</p>
      <NotLaunched />
      <Problem text={stats.error ? 'Could not read X Layer. This page keeps trying.' : null} />
      {FACTORY && !stats.data && !stats.error && <p className="soft">Reading X Layer…</p>}
      {stats.data && <>
        <div className="figures card"><div><b>{users.length}</b>vaults opened</div><div><b>{trades(users)}</b>trades</div><div><b>{amount(sum(users))}</b>OKB traded</div><div><b>{users.filter((v) => v.activeDays > 1).length}</b>traded on two days or more</div></div>
        {!!team.length && <p className="soft">Not counted above: {team.length} vault{team.length > 1 ? 's' : ''} run by the Moat team, with {trades(team)} trades and {amount(sum(team))} OKB traded.</p>}
        {!!stats.data.length && <div className="scroll"><table className="table"><thead><tr><th>Vault</th><th className="n">Trades</th><th className="n">OKB traded</th><th className="n">Active days</th></tr></thead><tbody>{[...stats.data].reverse().slice(0, 50).map((v) => <tr key={v.vault}><td><Addr a={v.vault} />{v.team && ' (team)'}</td><td className="n">{v.trades}</td><td className="n">{amount(v.volume)}</td><td className="n">{v.activeDays}</td></tr>)}</tbody></table></div>}
      </>}
      {FACTORY && <p className="soft">Factory contract: <Addr a={FACTORY} /></p>}
    </main>
  );
}
