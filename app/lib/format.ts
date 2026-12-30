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
