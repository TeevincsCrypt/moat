import { formatUnits, parseUnits } from 'viem';

/** Up to `digits` meaningful digits, never rounded up, so nobody sees more than they have. */
export function amount(value: bigint, decimals = 18, digits = 5): string {
  const [whole, part = ''] = formatUnits(value, decimals).split('.');
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  if (whole !== '0') {
    const p = part.slice(0, Math.max(0, digits - whole.length)).replace(/0+$/, '');
    return p ? `${grouped}.${p}` : grouped;
  }
  const lead = part.search(/[1-9]/);
  if (lead < 0) return '0';
  if (lead > 9) return 'under 0.000000001';
  return `0.${part.slice(0, lead + digits - 1).replace(/0+$/, '')}`;
}
/** Dollars for reading at a glance. Long runs of zeros after the point become a small count: $0.0₄2445. */
export function usd(x: number | null): string {
  if (x === null || !Number.isFinite(x)) return '–';
  if (x === 0) return '$0';
  for (const [size, name] of [[1e9, 'B'], [1e6, 'M'], [1e4, 'K']] as const) if (x >= size) return `$${(x / (name === 'K' ? 1e3 : size)).toFixed(x >= size * 100 && name !== 'K' ? 0 : 1)}${name}`;
  if (x >= 1) return `$${x.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const zeros = Math.max(0, -Math.floor(Math.log10(x)) - 1);
  if (zeros < 4) return `$${x.toFixed(zeros + 4)}`;
  return `$0.0${String(zeros).replace(/\d/g, (d) => '₀₁₂₃₄₅₆₇₈₉'[Number(d)])}${Math.round(x * 10 ** (zeros + 4))}`;
}
export const count = (x: number) => (x >= 1000 ? Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(x) : x >= 1 ? x.toFixed(2) : x.toPrecision(3));
export const move = (x: number) => `${x > 0 ? '+' : ''}${Math.abs(x) >= 1000 ? count(x) : x.toFixed(Math.abs(x) >= 100 ? 0 : 1)}%`;
export function ago(at: number, now = Date.now()): string {
  const s = Math.max(0, Math.floor((now - at) / 1000));
  return s < 60 ? `${s}s` : s < 3600 ? `${Math.floor(s / 60)}m` : s < 86_400 ? `${Math.floor(s / 3600)}h` : `${Math.floor(s / 86_400)}d`;
}
export const okb = (v: bigint) => `${amount(v)} OKB`;
export const percent = (x: number) => `${x < 0.0005 ? '0' : (x * 100).toFixed(x < 0.1 ? 1 : 0)}%`;
export const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
export function parse(text: string, decimals = 18): bigint | null {
  // "1,000" could mean one or a thousand, so it is refused rather than guessed.
  if (/^\d{1,3}(,\d{3})+$/.test(text.trim())) return null;
  const t = text.trim().replace(',', '.');
  if (!/^(\d+\.?\d*|\.\d+)$/.test(t)) return null;
  if ((t.split('.')[1] ?? '').length > decimals) return null;
  return parseUnits(t, decimals);
}
