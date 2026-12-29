import type { ReactNode } from "react";
import { useLocation } from "wouter";

/**
 * The small drawing at the right of every page header. All scenes share one
 * palette, hill, sun and trees; what stands on the hill tells you which page it is.
 * Drawn on a 520 x 220 canvas with the ground at y = 220.
 */
const TEAL = "#2FB5AE";
const LEAF = "#2FCBC3";
const STEEL = "#7FA9CC";
const SKY = "#9CC1DE";
const MID = "#8DB5D6";
const NAVY = "#3E5372";
const LIT = "#FFD98A";
const AMBER = "#F5B13D";
const RED = "#EC6A6F";
const PALE = "#DCE9F4";

type At = { x: number; y?: number };

const Sun = ({ x = 440, y = 46 }: Partial<At>) => <circle cx={x} cy={y} r="22" fill="#FFDFA3" />;

const Tree = ({ x, r = 16 }: At & { r?: number }) => (
  <>
    <rect x={x - 2} y={220 - r * 1.6} width="4" height={r * 1.6} rx="2" fill={NAVY} />
    <circle cx={x} cy={220 - r * 2.1} r={r} fill={LEAF} />
  </>
);

function Windows({ x, y, cols, rows, lit = [] }: { x: number; y: number; cols: number; rows: number; lit?: number[] }) {
  return (
    <>
      {Array.from({ length: cols * rows }, (_, i) => (
        <rect
          key={i}
          x={x + (i % cols) * 17}
          y={y + Math.floor(i / cols) * 21}
          width="9"
          height="12"
          rx="1.5"
          fill={lit.includes(i) ? LIT : "#FFFFFF"}
          opacity={lit.includes(i) ? 1 : 0.55}
        />
      ))}
    </>
  );
}

/** A block of `cols` x `rows` windows standing on the ground. */
function Tower({ x, cols, rows, fill = STEEL, lit }: { x: number; cols: number; rows: number; fill?: string; lit?: number[] }) {
  const h = rows * 21 + 16;
  return (
    <>
      <rect x={x} y={220 - h} width={cols * 17 + 16} height={h} rx="5" fill={fill} />
      <Windows x={x + 12} y={232 - h} cols={cols} rows={rows} lit={lit} />
    </>
  );
}

function House({ x, w = 110, h = 74, wall = SKY, roof = TEAL, door = NAVY }: { x: number; w?: number; h?: number; wall?: string; roof?: string; door?: string }) {
  const top = 220 - h;
  return (
    <>
      <rect x={x} y={top} width={w} height={h} rx="3" fill={wall} />
      <path d={`M${x - 10} ${top + 2} ${x + w / 2} ${top - w * 0.42} ${x + w + 10} ${top + 2}Z`} fill={roof} />
      <rect x={x + w * 0.16} y={top + 20} width="22" height="22" rx="3" fill={LIT} />
      <rect x={x + w * 0.58} y={220 - 44} width="24" height="44" rx="3" fill={door} />
    </>
  );
}

/** A sheet of paper with lines of writing. */
function Paper({ x, y, w = 110, h = 140, lines = 4, children }: { x: number; y: number; w?: number; h?: number; lines?: number; children?: ReactNode }) {
  return (
    <>
      <rect x={x} y={y} width={w} height={h} rx="8" fill="#FFFFFF" stroke={SKY} strokeWidth="4" />
      {Array.from({ length: lines }, (_, i) => (
        <rect key={i} x={x + 16} y={y + 22 + i * 22} width={(w - 32) * (i % 2 ? 0.65 : 1)} height="8" rx="4" fill={i ? PALE : MID} />
      ))}
      {children}
    </>
  );
}

const Tick = ({ x, y, size = 1, color = "#FFFFFF" }: { x: number; y: number; size?: number; color?: string }) => (
  <path d={`M${x} ${y}l${9 * size} ${9 * size} ${17 * size}-${18 * size}`} stroke={color} strokeWidth={6 * Math.max(size, 0.8)} strokeLinecap="round" strokeLinejoin="round" />
);

function Clipboard({ x, y = 58 }: At) {
  return (
    <>
      <rect x={x} y={y} width="124" height="162" rx="10" fill={TEAL} />
      <rect x={x + 12} y={y + 18} width="100" height="132" rx="5" fill="#FFFFFF" />
      <rect x={x + 38} y={y - 10} width="48" height="24" rx="7" fill={NAVY} />
      {[0, 1, 2].map((i) => (
        <g key={i}>
          <circle cx={x + 32} cy={y + 48 + i * 36} r="11" fill={i === 2 ? PALE : LEAF} />
          {i < 2 ? <Tick x={x + 26} y={y + 48 + i * 36} size={0.45} /> : null}
          <rect x={x + 52} y={y + 44 + i * 36} width={i === 1 ? 34 : 48} height="8" rx="4" fill={MID} />
        </g>
      ))}
    </>
  );
}

const Person = ({ x, s = 1, fill = TEAL }: { x: number; s?: number; fill?: string }) => (
  <>
    <path d={`M${x - 32 * s} 220v${-34 * s}a${32 * s} ${32 * s} 0 0 1 ${64 * s} 0v${34 * s}Z`} fill={fill} />
    <circle cx={x} cy={220 - 92 * s} r={22 * s} fill="#F6CFA8" />
    <path d={`M${x - 22 * s} ${220 - 94 * s}a${22 * s} ${22 * s} 0 0 1 ${44 * s} 0q${-22 * s} ${-12 * s} ${-44 * s} 0Z`} fill={NAVY} />
  </>
);

const Bubble = ({ x, y, w = 140, h = 80, fill = TEAL, flip, children }: { x: number; y: number; w?: number; h?: number; fill?: string; flip?: boolean; children?: ReactNode }) => (
  <>
    <rect x={x} y={y} width={w} height={h} rx="18" fill={fill} />
    <path d={flip ? `M${x + w - 52} ${y + h - 4}h30v28Z` : `M${x + 22} ${y + h - 4}h30l-30 28Z`} fill={fill} />
    {children}
  </>
);

const Dots = ({ x, y }: { x: number; y: number }) => (
  <>{[0, 26, 52].map((d) => <circle key={d} cx={x + d} cy={y} r="8" fill="#FFFFFF" />)}</>
);

const Box = ({ x, y = 160, s = 60, fill = "#E9C48D" }: At & { s?: number; fill?: string }) => (
  <>
    <rect x={x} y={y} width={s} height={s} rx="4" fill={fill} />
    <rect x={x + s * 0.4} y={y} width={s * 0.2} height={s * 0.42} fill="#FFFFFF" opacity="0.7" />
  </>
);

const Coins = ({ x, n }: { x: number; n: number }) => (
  <>{Array.from({ length: n }, (_, i) => <rect key={i} x={x} y={204 - i * 17} width="62" height="14" rx="7" fill={i % 2 ? "#FFDFA3" : AMBER} />)}</>
);

const PoundCoin = ({ x, y, r = 34 }: { x: number; y: number; r?: number }) => (
  <>
    <circle cx={x} cy={y} r={r} fill={AMBER} />
    <circle cx={x} cy={y} r={r - 8} fill={LIT} />
    <path d={`M${x + 11} ${y - 10}c-3-9-19-9-19 4 0 8 4 12-2 21h22M${x - 13} ${y + 3}h17`} stroke={NAVY} strokeWidth="5" strokeLinecap="round" />
  </>
);

const Bars = ({ x, base, heights, w = 20 }: { x: number; base: number; heights: number[]; w?: number }) => (
  <>{heights.map((h, i) => <rect key={i} x={x + i * (w + 10)} y={base - h} width={w} height={h} rx="4" fill={[SKY, TEAL, STEEL, AMBER][i % 4]} />)}</>
);

/** A computer screen on a stand. */
const Screen = ({ x, children }: { x: number; children: ReactNode }) => (
  <>
    <path d={`M${x + 84} 190h32l6 30h-44Z`} fill={STEEL} />
    <rect x={x} y="50" width="200" height="142" rx="12" fill={NAVY} />
    <rect x={x + 10} y="60" width="180" height="122" rx="5" fill="#F4F9FC" />
    {children}
  </>
);

const Shield = ({ x, y }: { x: number; y: number }) => (
  <>
    <path d={`M${x} ${y}l62 22v46c0 42-28 70-62 84-34-14-62-42-62-84v-46Z`} fill={TEAL} />
    <path d={`M${x} ${y}l62 22v46c0 42-28 70-62 84Z`} fill={LEAF} opacity="0.6" />
    <Tick x={x - 28} y={y + 76} size={2.1} />
  </>
);

const Star = ({ x, y, s = 1, fill = LIT }: { x: number; y: number; s?: number; fill?: string }) => (
  <path transform={`translate(${x} ${y}) scale(${s})`} d="M0-14 4.300-4.500 14-4 6.500 2.800 9 13 0 7.300-9 13-6.500 2.800-14-4-4.300-4.500Z" fill={fill} />
);

const Sparkle = ({ x, y, s = 1, fill = AMBER }: { x: number; y: number; s?: number; fill?: string }) => (
  <path transform={`translate(${x} ${y}) scale(${s})`} d="M0-20Q3-3 20 0 3 3 0 20-3 3-20 0-3-3 0-20Z" fill={fill} />
);

const Gear = ({ x, y, r, fill }: { x: number; y: number; r: number; fill: string }) => (
  <>
    {[0, 45, 90, 135].map((a) => (
      <rect key={a} x={x - r * 0.2} y={y - r * 1.28} width={r * 0.4} height={r * 2.56} rx={r * 0.1} fill={fill} transform={`rotate(${a} ${x} ${y})`} />
    ))}
    <circle cx={x} cy={y} r={r} fill={fill} />
    <circle cx={x} cy={y} r={r * 0.42} fill="#FFFFFF" />
  </>
);

const Cone = ({ x }: At) => (
  <>
    <path d={`M${x} 220 ${x + 26} 134h12l26 86Z`} fill={AMBER} />
    <path d={`M${x + 12} 180h40l6 18H${x + 6}ZM${x + 21} 150h22l4 14H${x + 17}Z`} fill="#FFFFFF" />
    <rect x={x - 10} y="211" width="84" height="9" rx="4" fill={NAVY} />
  </>
);

const Warning = ({ x, y }: { x: number; y: number }) => (
  <>
    <path d={`M${x} ${y}l66 112h-132Z`} fill={RED} stroke={RED} strokeWidth="12" strokeLinejoin="round" />
    <path d={`M${x} ${y + 36}v36`} stroke="#FFFFFF" strokeWidth="12" strokeLinecap="round" />
    <circle cx={x} cy={y + 94} r="7" fill="#FFFFFF" />
  </>
);

const Calendar = ({ x, y = 70 }: At) => (
  <>
    <rect x={x} y={y} width="160" height="150" rx="12" fill="#FFFFFF" stroke={SKY} strokeWidth="4" />
    <path d={`M${x - 2} ${y + 40}v-28a14 14 0 0 1 14-14h136a14 14 0 0 1 14 14v28Z`} fill={TEAL} />
    {[42, 118].map((d) => <rect key={d} x={x + d - 5} y={y - 14} width="10" height="28" rx="5" fill={NAVY} />)}
    {Array.from({ length: 12 }, (_, i) => (
      <rect key={i} x={x + 18 + (i % 4) * 34} y={y + 54 + Math.floor(i / 4) * 30} width="22" height="20" rx="4" fill={i === 6 ? AMBER : i === 1 || i === 8 ? LEAF : PALE} />
    ))}
  </>
);

const Scales = ({ x }: At) => (
  <>
    <rect x={x - 5} y="66" width="10" height="146" rx="5" fill={NAVY} />
    <rect x={x - 38} y="209" width="76" height="11" rx="5" fill={NAVY} />
    <path d={`M${x - 78} 88h156`} stroke={NAVY} strokeWidth="9" strokeLinecap="round" />
    <circle cx={x} cy="64" r="11" fill={AMBER} />
    {[-72, 72].map((d) => (
      <g key={d}>
        <path d={`M${x + d - 30} 146 ${x + d} 90l30 56`} stroke={STEEL} strokeWidth="4" />
        <path d={`M${x + d - 38} 144h76a38 30 0 0 1-76 0Z`} fill={TEAL} />
      </g>
    ))}
  </>
);

/** A spanner standing on its handle, leaning a little. */
const Spanner = ({ x, tilt = 18 }: { x: number; tilt?: number }) => (
  <g transform={`rotate(${tilt} ${x} 220)`}>
    <rect x={x - 11} y="110" width="22" height="106" rx="11" fill={STEEL} />
    <path d={`M${x - 12} 62v30l12 9 12-9v-30a36 36 0 1 1-24 0Z`} fill={STEEL} />
  </g>
);

const Toolbox = ({ x }: At) => (
  <>
    <path d={`M${x + 36} 164v-14a8 8 0 0 1 8-8h42a8 8 0 0 1 8 8v14`} stroke={NAVY} strokeWidth="9" />
    <rect x={x} y="162" width="130" height="58" rx="8" fill={RED} />
    <rect x={x} y="184" width="130" height="8" fill="#FFFFFF" opacity="0.65" />
    <rect x={x + 54} y="178" width="22" height="20" rx="4" fill={LIT} />
  </>
);

const Warehouse = ({ x }: At) => (
  <>
    <path d={`M${x} 220v-96l100-46 100 46v96Z`} fill={STEEL} />
    <path d={`M${x - 10} 128 ${x + 100} 76l110 52`} stroke={TEAL} strokeWidth="14" strokeLinecap="round" strokeLinejoin="round" />
    <rect x={x + 36} y="142" width="128" height="78" rx="3" fill={PALE} />
    {[0, 1].map((i) => <rect key={i} x={x + 36} y={152 + i * 14} width="128" height="4" fill={SKY} />)}
  </>
);

const Card = ({ x, y }: { x: number; y: number }) => (
  <g transform={`rotate(-7 ${x + 85} ${y + 55})`}>
    <rect x={x} y={y} width="176" height="112" rx="14" fill={TEAL} />
    <rect x={x} y={y + 22} width="176" height="22" fill={NAVY} />
    <rect x={x + 18} y={y + 62} width="34" height="24" rx="5" fill={LIT} />
    <rect x={x + 100} y={y + 74} width="58" height="9" rx="4" fill="#FFFFFF" opacity="0.8" />
  </g>
);

const SCENES = {
  skyline: (
    <>
      <Sun x={418} />
      <Tower x={62} cols={3} rows={4} lit={[1, 5, 9]} />
      <rect x="166" y="66" width="40" height="22" rx="3" fill={STEEL} />
      <Tower x={144} cols={4} rows={6} fill={SKY} lit={[2, 4, 11, 13, 18]} />
      <path d="M284 6v30" stroke={TEAL} strokeWidth="4" strokeLinecap="round" />
      <Tower x={244} cols={4} rows={8} fill={TEAL} lit={[1, 6, 8, 15, 21, 26]} />
      <Tower x={338} cols={5} rows={5} fill={MID} lit={[0, 7, 13, 16, 23]} />
      <House x={452} w={56} h={64} wall={STEEL} />
      <Tree x={38} />
      <Tree x={444} r={12} />
    </>
  ),
  dashboard: (
    <>
      <Sun />
      <Tower x={64} cols={3} rows={5} lit={[1, 6, 11]} />
      <Screen x={158}>
        <Bars x={182} base={170} heights={[34, 58, 44, 76]} w={14} />
        <path d="M296 104a26 26 0 1 0 26 26h-26Z" fill={TEAL} />
        <path d="M304 96a26 26 0 0 1 26 26h-26Z" fill={AMBER} />
        <rect x="182" y="74" width="60" height="9" rx="4" fill={MID} />
      </Screen>
      <House x={394} w={84} h={64} wall={MID} />
      <Tree x={38} />
      <Tree x={376} r={11} />
    </>
  ),
  homes: (
    <>
      <Sun x={262} y={38} />
      <House x={66} w={104} h={78} />
      <House x={204} w={124} h={92} wall={PALE} roof={STEEL} door={TEAL} />
      <House x={364} w={104} h={78} wall={MID} />
      <Tree x={34} />
      <Tree x={188} r={12} />
      <Tree x={346} r={13} />
      <Tree x={494} />
    </>
  ),
  rooms: (
    <>
      <Sun x={452} />
      <rect x="132" y="82" width="232" height="138" rx="4" fill={SKY} />
      <path d="M112 86 248 14l136 72Z" fill={TEAL} />
      {[0, 1, 2, 3, 4, 5].map((i) => (
        <g key={i}>
          <rect x={146 + (i % 3) * 71} y={i < 3 ? 94 : 158} width="62" height={i < 3 ? 54 : 62} rx="3" fill={[LIT, "#FFFFFF", PALE, PALE, LIT, "#FFFFFF"][i]} />
          <rect x={174 + (i % 3) * 71} y={i < 3 ? 112 : 182} width="22" height={i < 3 ? 36 : 38} rx="2" fill={i % 2 ? TEAL : NAVY} />
        </g>
      ))}
      <Tree x={72} r={18} />
      <Tree x={420} />
    </>
  ),
  inspection: (
    <>
      <Sun />
      <House x={74} w={136} h={92} />
      <Clipboard x={262} />
      <path d="M424 178l30 36" stroke={NAVY} strokeWidth="13" strokeLinecap="round" />
      <circle cx="402" cy="150" r="33" fill="#FFFFFF" stroke={STEEL} strokeWidth="11" />
      <Tick x={389} y={151} size={0.95} color={TEAL} />
      <Tree x={38} />
      <Tree x={236} r={12} />
    </>
  ),
  checklist: (
    <>
      <Sun />
      <Paper x={88} y={92} h={128} lines={4} />
      <Clipboard x={186} />
      <g transform="rotate(24 372 220)">
        <rect x="362" y="96" width="20" height="96" rx="4" fill={AMBER} />
        <path d="M362 192h20l-10 24Z" fill={NAVY} />
        <rect x="362" y="86" width="20" height="16" rx="5" fill={RED} />
      </g>
      <Tree x={48} />
      <Tree x={440} />
    </>
  ),
  maintenance: (
    <>
      <Sun />
      <House x={92} w={136} h={96} />
      <path d="M240 220 212 84M272 220 244 84" stroke={AMBER} strokeWidth="8" strokeLinecap="round" />
      {[0, 1, 2, 3].map((i) => <path key={i} d={`M${222 + i * 6} ${112 + i * 29}h30`} stroke={AMBER} strokeWidth="7" />)}
      <Toolbox x={292} />
      <Spanner x={446} />
      <Tree x={48} />
    </>
  ),
  compliance: (
    <>
      <Sun x={462} />
      <Tower x={76} cols={3} rows={5} fill={SKY} lit={[1, 5, 12]} />
      <Paper x={320} y={86} w={112} h={134}>
        <circle cx="398" cy="186" r="17" fill={AMBER} />
        <path d="M388 198v20l10-6 10 6v-20Z" fill={AMBER} />
      </Paper>
      <Shield x={242} y={52} />
      <Tree x={44} />
      <Tree x={470} r={13} />
    </>
  ),
  documents: (
    <>
      <Sun x={456} />
      <Paper x={106} y={76} h={144} lines={5} />
      <path d="M190 220V96a10 10 0 0 1 10-10h58l18 22h104a10 10 0 0 1 10 10v102Z" fill={STEEL} />
      <rect x="214" y="98" width="150" height="80" rx="5" fill="#FFFFFF" />
      <rect x="230" y="112" width="84" height="8" rx="4" fill={MID} />
      <path d="M190 220v-82h210a10 10 0 0 1 10 12l-14 70Z" fill={TEAL} />
      <Tree x={58} />
      <Tree x={446} r={14} />
    </>
  ),
  analytics: (
    <>
      <Sun />
      <Bars x={96} base={220} heights={[54, 86, 72, 118]} w={34} />
      <path d="M100 138l50-34 46 12 52-58" stroke={NAVY} strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="248" cy="58" r="9" fill={AMBER} />
      <path d="M348 144V82a62 62 0 1 0 62 62Z" fill={SKY} />
      <path d="M348 144h62a62 62 0 0 1-90 55Z" fill={TEAL} />
      <path d="M358 134V72a62 62 0 0 1 62 62Z" fill={AMBER} />
      <Tree x={50} />
      <Tree x={462} r={14} />
    </>
  ),
  report: (
    <>
      <Sun />
      <Tower x={70} cols={3} rows={4} lit={[2, 7]} />
      <Paper x={168} y={62} w={136} h={158} lines={2}>
        <Bars x={188} base={202} heights={[32, 60, 46, 76]} w={16} />
      </Paper>
      <Paper x={286} y={96} w={116} h={124} lines={2}>
        <circle cx="344" cy="176" r="28" fill={SKY} />
        <path d="M344 176v-28a28 28 0 0 1 24 42Z" fill={AMBER} />
      </Paper>
      <Tree x={42} />
      <Tree x={438} />
    </>
  ),
  rent: (
    <>
      <Sun x={462} />
      <House x={90} w={146} h={98} />
      <Coins x={264} n={3} />
      <Coins x={336} n={6} />
      <PoundCoin x={296} y={122} />
      <Tree x={48} />
      <Tree x={440} />
    </>
  ),
  invoice: (
    <>
      <Sun />
      <Paper x={102} y={92} h={128} lines={4} />
      <Paper x={186} y={56} w={136} h={164} lines={4}>
        <rect x="246" y="176" width="58" height="22" rx="6" fill={TEAL} />
      </Paper>
      <PoundCoin x={346} y={148} r={38} />
      <Coins x={352} n={2} />
      <Tree x={56} />
      <Tree x={456} r={14} />
    </>
  ),
  billing: (
    <>
      <Sun />
      <Tower x={70} cols={3} rows={5} fill={SKY} lit={[1, 8, 12]} />
      <Card x={170} y={86} />
      <Coins x={366} n={4} />
      <Tree x={40} />
      <Tree x={466} r={14} />
    </>
  ),
  messages: (
    <>
      <Sun x={470} />
      <House x={76} w={104} h={76} />
      <Bubble x={204} y={36} w={150} h={82} fill={TEAL}><Dots x={253} y={77} /></Bubble>
      <Bubble x={300} y={104} w={146} h={78} fill={STEEL} flip>
        <rect x="322" y="126" width="100" height="9" rx="4" fill="#FFFFFF" opacity="0.85" />
        <rect x="322" y="146" width="64" height="9" rx="4" fill="#FFFFFF" opacity="0.85" />
      </Bubble>
      <Tree x={42} />
      <Tree x={226} r={13} />
    </>
  ),
  people: (
    <>
      <Sun />
      <Tower x={80} cols={3} rows={6} fill={PALE} lit={[1, 5, 9, 14]} />
      <Tower x={366} cols={4} rows={5} fill={PALE} lit={[2, 8, 13]} />
      <Person x={186} s={1.05} fill={STEEL} />
      <Person x={334} s={1.05} fill={AMBER} />
      <Person x={260} s={1.35} />
      <Tree x={50} />
      <Tree x={466} r={13} />
    </>
  ),
  profile: (
    <>
      <Sun />
      <Tower x={74} cols={3} rows={4} fill={SKY} lit={[1, 6]} />
      <Person x={194} s={1.4} />
      <rect x="262" y="92" width="168" height="112" rx="12" fill="#FFFFFF" stroke={SKY} strokeWidth="4" />
      <circle cx="298" cy="130" r="17" fill={LEAF} />
      <path d="M272 176a26 22 0 0 1 52 0Z" fill={LEAF} />
      {[62, 80, 50].map((w, i) => <rect key={w} x="338" y={118 + i * 24} width={w} height="9" rx="4" fill={i ? PALE : MID} />)}
      <Tree x={44} />
      <Tree x={462} r={14} />
    </>
  ),
  community: (
    <>
      <Sun x={474} />
      <House x={64} w={96} h={72} />
      <House x={376} w={96} h={72} wall={MID} roof={STEEL} />
      <Person x={226} fill={AMBER} />
      <Person x={308} />
      <Bubble x={196} y={24} w={136} h={62} fill={STEEL}><Dots x={238} y={55} /></Bubble>
      <Tree x={36} r={13} />
      <Tree x={360} r={11} />
    </>
  ),
  inventory: (
    <>
      <Sun x={452} />
      <Warehouse x={82} />
      <Box x={306} />
      <Box x={372} fill={SKY} />
      <Box x={338} y={100} fill={LEAF} />
      <Tree x={48} />
      <Tree x={466} />
    </>
  ),
  feedback: (
    <>
      <Sun x={474} />
      <House x={70} w={100} h={74} />
      <Bubble x={186} y={46} w={212} h={92}>
        {[0, 1, 2, 3, 4].map((i) => <Star key={i} x={222 + i * 35} y={92} s={1.15} fill={i < 4 ? LIT : "#BFE9E6"} />)}
      </Bubble>
      <Person x={428} s={0.95} fill={STEEL} />
      <Tree x={36} />
      <Tree x={350} r={13} />
    </>
  ),
  assistant: (
    <>
      <Sun x={470} />
      <Tower x={74} cols={3} rows={5} fill={SKY} lit={[1, 6, 11]} />
      <Screen x={156}>
        <rect x="180" y="78" width="92" height="24" rx="12" fill={MID} />
        <rect x="222" y="112" width="110" height="24" rx="12" fill={LEAF} />
        <rect x="180" y="146" width="74" height="22" rx="11" fill={PALE} />
      </Screen>
      <Sparkle x={394} y={74} s={1.5} />
      <Sparkle x={428} y={122} s={0.9} fill={LEAF} />
      <Sparkle x={382} y={138} s={0.7} fill={STEEL} />
      <Tree x={42} />
      <Tree x={404} r={15} />
    </>
  ),
  settings: (
    <>
      <Sun />
      <Tower x={74} cols={3} rows={4} lit={[1, 9]} />
      <Gear x={214} y={140} r={56} fill={TEAL} />
      <Gear x={312} y={92} r={34} fill={AMBER} />
      <rect x="300" y="146" width="134" height="74" rx="10" fill="#FFFFFF" stroke={SKY} strokeWidth="4" />
      {[0, 1].map((i) => (
        <g key={i}>
          <rect x="318" y={166 + i * 28} width="98" height="7" rx="3" fill={MID} />
          <circle cx={i ? 346 : 390} cy={169.500 + i * 28} r="10" fill={i ? AMBER : TEAL} />
        </g>
      ))}
      <Tree x={42} />
      <Tree x={468} r={14} />
    </>
  ),
  compare: (
    <>
      <Sun x={260} y={34} />
      <House x={78} w={126} h={92} />
      <House x={318} w={126} h={92} wall={MID} roof={STEEL} door={TEAL} />
      <path d="M232 126h54m-14-14 14 14-14 14M290 170h-54m14-14-14 14 14 14" stroke={AMBER} strokeWidth="9" strokeLinecap="round" strokeLinejoin="round" />
      <Tree x={42} />
      <Tree x={480} />
    </>
  ),
  calendar: (
    <>
      <Sun />
      <Tower x={76} cols={3} rows={5} fill={SKY} lit={[1, 5, 12]} />
      <Calendar x={178} />
      <Spanner x={388} tilt={16} />
      <Tree x={44} />
      <Tree x={466} r={13} />
    </>
  ),
  legal: (
    <>
      <Sun x={456} />
      <path d="M72 122 158 70l86 52Z" fill={TEAL} />
      <rect x="80" y="122" width="156" height="12" fill={STEEL} />
      {[0, 1, 2, 3].map((i) => <rect key={i} x={92 + i * 38} y="134" width="18" height="72" fill={SKY} />)}
      <rect x="72" y="206" width="172" height="14" rx="3" fill={STEEL} />
      <Scales x={350} />
      <Tree x={42} r={14} />
      <Tree x={478} r={14} />
    </>
  ),
  projects: (
    <>
      <Sun x={470} />
      <Tower x={82} cols={4} rows={5} fill={SKY} lit={[1, 6, 15]} />
      <path d="M206 220v-70h118v70M206 184h118M246 150v70M286 150v70" stroke={STEEL} strokeWidth="9" />
      <path d="M356 220V36M250 48h176M356 20 270 48M356 20l62 28" stroke={AMBER} strokeWidth="9" strokeLinecap="round" />
      <path d="M272 50v46" stroke={NAVY} strokeWidth="4" />
      <rect x="250" y="96" width="44" height="26" rx="4" fill={TEAL} />
      <rect x="400" y="48" width="26" height="24" rx="3" fill={NAVY} />
      <Cone x={392} />
      <Tree x={46} />
    </>
  ),
  risk: (
    <>
      <Sun />
      <Tower x={84} cols={4} rows={5} fill={SKY} lit={[1, 6, 15]} />
      <Warning x={256} y={92} />
      <Cone x={352} />
      <Tree x={48} />
      <Tree x={466} />
    </>
  ),
  import: (
    <>
      <Sun x={462} />
      <rect x="84" y="88" width="150" height="126" rx="8" fill="#FFFFFF" stroke={SKY} strokeWidth="4" />
      <rect x="84" y="88" width="150" height="28" rx="8" fill={TEAL} />
      <path d="M86 148h146M86 180h146M134 116v96M184 116v96" stroke={SKY} strokeWidth="4" />
      <path d="M254 152h46m-15-16 16 16-16 16" stroke={AMBER} strokeWidth="10" strokeLinecap="round" strokeLinejoin="round" />
      <House x={332} w={112} h={84} wall={MID} />
      <Tree x={48} />
      <Tree x={478} r={14} />
    </>
  ),
  knowledge: (
    <>
      <Sun />
      {[TEAL, AMBER, STEEL, RED, SKY].map((c, i) => (
        <g key={c}>
          <rect x={96 + i * 32} y={84 + (i % 3) * 14} width="28" height={136 - (i % 3) * 14} rx="4" fill={c} />
          <rect x={102 + i * 32} y={104 + (i % 3) * 14} width="16" height="7" rx="3" fill="#FFFFFF" opacity="0.8" />
        </g>
      ))}
      <path d="M352 128c-24-16-52-16-72-8v84c20-8 48-8 72 8Z" fill="#FFFFFF" stroke={SKY} strokeWidth="4" strokeLinejoin="round" />
      <path d="M352 128c24-16 52-16 72-8v84c-20-8-48-8-72 8Z" fill={PALE} stroke={SKY} strokeWidth="4" strokeLinejoin="round" />
      <Tree x={52} />
      <Tree x={466} r={14} />
    </>
  ),
  partners: (
    <>
      <Sun x={262} y={40} />
      <path d="M142 118 262 84l120 34" stroke={AMBER} strokeWidth="7" strokeDasharray="2 15" strokeLinecap="round" />
      <Tower x={104} cols={4} rows={4} fill={STEEL} lit={[1, 7, 10]} />
      <Person x={228} s={0.95} />
      <Person x={298} s={0.95} fill={AMBER} />
      <Tower x={344} cols={4} rows={4} fill={TEAL} lit={[2, 4, 13]} />
      <Tree x={62} />
      <Tree x={460} />
    </>
  ),
} satisfies Record<string, ReactNode>;

export type HeaderScene = keyof typeof SCENES;

/** First match wins, so the more specific address goes first. */
const PAGES: [RegExp, HeaderScene][] = [
  // Admin area
  [/^\/admin\/dashboard/, "dashboard"],
  [/^\/admin\/team/, "people"],
  [/^\/admin\/knowledge-base/, "knowledge"],
  [/^\/admin\/(extensive|templates)/, "checklist"],
  [/^\/admin\/billing-operations/, "compliance"],
  [/^\/admin\/(tiers|addon-packs|unit-pricing|billing-pricing|credit-requests)/, "billing"],
  [/^\/admin\/quotations/, "invoice"],
  [/^\/admin\/modules/, "settings"],
  [/^\/admin\/enterprise/, "skyline"],
  [/partner-programme/, "partners"],
  [/^\/settings\/import/, "import"],
  // Block Management
  [/^\/block-management\/(mobilisation|ppm)/, "calendar"],
  [/^\/block-management\/people/, "people"],
  [/^\/block-management\/maintenance/, "maintenance"],
  [/^\/block-management\/projects/, "projects"],
  [/^\/block-management\/legal/, "legal"],
  [/^\/block-management\/risk/, "risk"],
  [/^\/block-management\/compliance/, "compliance"],
  [/^\/block-management\/(documents|packs)/, "documents"],
  [/^\/block-management\/reports/, "report"],
  [/^\/block-management\/finance/, "rent"],
  [/^\/block-management\/(inventory|assets)/, "inventory"],
  // Tenant portal
  [/^\/tenant\/(maintenance|log-request)/, "maintenance"],
  [/^\/tenant\/requests/, "messages"],
  [/^\/tenant\/comparison-reports/, "compare"],
  [/^\/tenant\/community/, "community"],
  [/^\/tenant\/(inspection|check-in)/, "inspection"],
  [/^\/tenant\/profile/, "profile"],
  [/^\/tenant\/rent/, "rent"],
  [/^\/tenant\/home/, "homes"],
  // Workspace
  [/^\/reports\/inspections/, "inspection"],
  [/^\/reports\/blocks/, "skyline"],
  [/^\/reports\/propert/, "homes"],
  [/^\/reports\/tenants/, "people"],
  [/^\/reports\/inventory/, "inventory"],
  [/^\/reports\/compliance/, "compliance"],
  [/^\/reports/, "report"],
  [/^\/ivy\/decisions/, "checklist"],
  [/^\/ivy\/reports/, "analytics"],
  [/^\/ivy/, "assistant"],
  [/^\/communications\/analytics|^\/analytics/, "analytics"],
  [/^\/communications\/settings|^\/settings/, "settings"],
  [/^\/(communications|messages)/, "messages"],
  [/feedback/, "feedback"],
  [/^\/(blocks|properties)\/[^/]+\/tenants|^\/(tenants|team|contacts)/, "people"],
  [/^\/blocks|^\/block-management/, "skyline"],
  [/^\/properties/, "homes"],
  [/^\/hmo/, "rooms"],
  [/^\/work-orders\/|^\/maintenance\/finance/, "invoice"],
  [/^\/maintenance/, "maintenance"],
  [/^\/inspections/, "inspection"],
  [/^\/(inspection-templates|completion-checklists)/, "checklist"],
  [/^\/compliance/, "compliance"],
  [/^\/rent/, "rent"],
  [/^\/comparisons/, "compare"],
  [/^\/asset-inventory/, "inventory"],
  [/^\/(billing|pricing)/, "billing"],
  [/^\/community-moderation/, "community"],
  [/^\/profile/, "profile"],
  [/import/, "import"],
  [/^\/(dashboard)?$/, "dashboard"],
];

export const sceneForPath = (path: string): HeaderScene => PAGES.find(([page]) => page.test(path))?.[1] ?? "skyline";

/** Decoration only: it shows when the header has room for it and never pushes the title or buttons around. */
export function HeaderArt() {
  const [path] = useLocation();
  const name = sceneForPath(path);
  return (
    <div className="header-art" aria-hidden="true" data-scene={name}>
      <svg viewBox="0 0 520 220" preserveAspectRatio="xMaxYMax meet" fill="none">
        <path d="M0 220c70-52 150-46 214-22 92-46 206-36 306 2v20H0Z" fill="#04C6BD" opacity="0.22" />
        {SCENES[name]}
        <path d="M0 219h520" stroke={NAVY} strokeWidth="2" opacity="0.18" />
      </svg>
    </div>
  );
}
