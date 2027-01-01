// The picture on the landing page: a keep on an island, coins on the water, and stolen keys that bounce off.
// Everything is drawn from a few blocks seen from above at an angle. It stands still for people who ask for less motion.
type P = [number, number];
const at = (x: number, y: number, z = 0): P => [(x - y) * 0.866, (x + y) * 0.5 - z];
const line = (ps: P[]) => ps.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join('L');

/** A square with round corners, lying flat at height z. */
function square(half: number, r: number, z: number, cx = 0, cy = 0) {
  const ps: P[] = [];
  for (const [sx, sy, from] of [[1, 1, 0], [-1, 1, 90], [-1, -1, 180], [1, -1, 270]]) for (let a = 0; a <= 90; a += 10) {
    const t = ((from + a) * Math.PI) / 180;
    ps.push(at(cx + sx * (half - r) + r * Math.cos(t), cy + sy * (half - r) + r * Math.sin(t), z));
  }
  return ps;
}
const top = (...a: Parameters<typeof square>) => `M${line(square(...a))}Z`;
/** The two walls you can see, from the left edge round the front to the right edge. */
function walls(half: number, r: number, low: number, high: number, cx = 0, cy = 0) {
  const up = square(half, r, high, cx, cy), down = square(half, r, low, cx, cy), n = up.length;
  const right = up.reduce((b, p, i) => (p[0] > up[b][0] ? i : b), 0), left = up.reduce((b, p, i) => (p[0] < up[b][0] ? i : b), 0);
  const round: number[] = [];
  for (let i = right; ; i = (i + 1) % n) { round.push(i); if (i === left) break; }
  return `M${line(round.map((i) => up[i]))}L${line([...round].reverse().map((i) => down[i]))}Z`;
}
function Block({ half, r, low, high, side, lid, cx = 0, cy = 0 }: { half: number; r: number; low: number; high: number; side: string; lid: string; cx?: number; cy?: number }) {
  return <><path d={walls(half, r, low, high, cx, cy)} fill={side} /><path d={top(half, r, high, cx, cy)} fill={lid} /></>;
}
/** Left wall lit, right wall in shade, with the fold where the corner faces you. */
const Side = ({ id, w, x = 0, a, b }: { id: string; w: number; x?: number; a: string; b: string }) => <linearGradient id={id} gradientUnits="userSpaceOnUse" x1={x - w} x2={x + w} y1="0" y2="0"><stop offset="0" stopColor={a} /><stop offset=".44" stopColor={a} /><stop offset=".56" stopColor={b} /><stop offset="1" stopColor={b} /></linearGradient>;

const Coin = ({ c, d }: { c: string; d: string }) => <><ellipse cy="5" rx="14" ry="8" fill={d} /><rect x="-14" width="28" height="5" fill={d} /><ellipse rx="14" ry="8" fill={c} /><ellipse rx="8.5" ry="4.6" fill="none" stroke={d} strokeWidth="1.6" /></>;
const Cube = ({ s }: { s: number }) => <><path d={`M0 ${-s}L${s * 0.87} ${-s / 2}L0 0L${-s * 0.87} ${-s / 2}Z`} fill="#fff" /><path d={`M${-s * 0.87} ${-s / 2}L0 0V${s}L${-s * 0.87} ${s / 2}Z`} fill="#c4eee2" /><path d={`M${s * 0.87} ${-s / 2}L0 0V${s}L${s * 0.87} ${s / 2}Z`} fill="#3cb9a3" /></>;
const Key = () => <g fill="none" stroke="#c63a29" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round"><circle cx="-13" r="8" /><path d="M-5 0H19M19 0V8M11 0V6" /></g>;
const coins = [['#ffcf82', '#d98d1f'], ['#fff', '#8fcfc0'], ['#7fe3cf', '#1c8b79'], ['#ffcf82', '#d98d1f'], ['#fff', '#8fcfc0']];
const Coins = ({ side }: { side: 'behind' | 'before' }) => coins.map(([c, d], i) => <g key={i} className={`coin ${side}`} style={{ '--i': i } as React.CSSProperties}><Coin c={c} d={d} /></g>);

export function Scene() {
  return (
    <svg className="scene" viewBox="-300 -265 600 445" role="img" aria-label="A keep standing on an island in a moat. Coins drift on the water around it. Stolen keys fly at it and bounce off.">
      <defs>
        <Side id="gs" w={214} a="#c9efe5" b="#a3dccf" /><Side id="is" w={96} a="#d8f5ee" b="#a9ddd1" /><Side id="ks" w={62} a="#148571" b="#084f45" />
        {[[0, -30], [-52, 0], [52, 0], [0, 30]].map(([x], i) => <Side key={i} id={`c${i}`} w={17} x={x} a="#1b9580" b="#0a5b4f" />)}
        <linearGradient id="wa" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#36c6ae" /><stop offset="1" stopColor="#12806e" /></linearGradient>
        <radialGradient id="gl"><stop offset="0" stopColor="#fff" stopOpacity=".95" /><stop offset="1" stopColor="#fff" stopOpacity="0" /></radialGradient>
        <clipPath id="ditch"><path d={top(104, 30, 0)} /></clipPath>
      </defs>
      <ellipse cy="62" rx="216" ry="104" fill="#0a6b5d" opacity=".16" />
      <Block half={130} r={38} low={-30} high={0} side="url(#gs)" lid="#f6fffc" />
      <path d={top(104, 30, 0)} fill="#07493f" />
      <g clipPath="url(#ditch)"><path d={top(104, 30, -15)} fill="url(#wa)" />
        {[97, 88, 76].map((h, i) => <path key={h} className="wave" d={top(h, 26, -15)} fill="none" stroke="#d9fff6" strokeOpacity={0.55 - i * 0.12} strokeWidth="2" strokeLinecap="round" pathLength={100} strokeDasharray={i % 2 ? '6 14 11 19' : '9 16'} style={{ animationDuration: `${16 + i * 7}s` }} />)}</g>
      <Coins side="behind" />
      <Block half={60} r={18} low={-15} high={7} side="url(#is)" lid="#fff" />
      <Block half={37} r={4} low={7} high={92} side="url(#ks)" lid="#0c6658" />
      <path d={top(27, 3, 92)} fill="#053a32" />
      <ellipse className="glow" cy="-92" rx="44" ry="25" fill="url(#gl)" />
      {[[-30, -30], [-30, 30], [30, -30], [30, 30]].map(([x, y], i) => <Block key={i} half={9} r={2} low={92} high={107} cx={x} cy={y} side={`url(#c${i})`} lid="#2bb39b" />)}
      <g transform="matrix(.866 .5 0 1 -32 -39)" fill="#ffcf82"><circle cy="-4" r="7.5" /><path d="M-3.4 0H3.4L6 19H-6Z" /></g>
      <image className="bob" href="/logo.svg" x="-43" y="-222" width="86" height="66" />
      <Coins side="before" />
      {[[-128, -66, 0], [132, -52, 1], [-112, 44, 2]].map(([x, y, i]) => <g key={i} transform={`translate(${x} ${y})`}>
        <ellipse className="hit" rx="34" ry="34" fill="none" stroke="#fff" strokeWidth="3" style={{ animationDelay: `${i * 2.6}s` }} />
        <g transform={i === 1 ? 'scale(-1 1)' : undefined}><g className="thief" style={{ animationDelay: `${i * 2.6}s` }}><Key /></g></g>
        <g className="no" style={{ animationDelay: `${i * 2.6}s` }}><rect x="-34" y="-46" width="68" height="25" rx="12.5" fill="#fff" /><text y="-28.6" textAnchor="middle" fontSize="13" fontWeight="650" fill="#bb3325">Blocked</text></g>
      </g>)}
      {[[-236, -176, 13], [232, -196, 10], [238, 84, 13], [-262, 92, 9]].map(([x, y, s], i) => <g key={i} transform={`translate(${x} ${y})`}><g className="bob" style={{ animationDelay: `${-i * 1.3}s`, animationDuration: `${5 + i}s` }}><Cube s={s} /></g></g>)}
      {[[-176, -224], [172, -138], [206, 142]].map(([x, y], i) => <path key={i} className="star" style={{ animationDelay: `${i * 1.1}s` }} d={`M${x} ${y - 11}v7M${x} ${y + 4}v7M${x - 11} ${y}h7M${x + 4} ${y}h7`} stroke="#0a6b5d" strokeWidth="2.4" />)}
    </svg>
  );
}
