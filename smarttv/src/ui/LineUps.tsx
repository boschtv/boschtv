/**
 * ui/LineUps.kt: the line-ups of a football or rugby match, one side at a time on its own half: large enough to read from the
 * couch, and the match stays in view beside it. Below the field who came on for whom, and who is still on the bench.
 */
import { useMemo, useState, type ReactNode } from 'react'
import { Football, Pattern, type Shirt } from '../data/sport/Football'
import type { LineUp, Player, SportEvent } from '../data/sport/Model'
import { EmojiText } from '../kit/Emoji'
import { Image } from '../kit/Image'
import { FocusGroup, useFocusRequester } from '../kit/focus/react'
import { DP } from '../kit/stage'
import { fontSizePx } from '../kit/text'
import { substringAfter } from '../kit/strings'
import { Pill } from './components/Basics'
import { CARD_RED, CARD_YELLOW } from './MatchCharts'
import { MatchSection } from './MatchParts'
import { usePhoneKit } from './PanelShell'
import { t } from './Texts'
import css from './LineUps.module.css'

/** Who plays for both sides, as far as that is known. */
export interface Fielded {
  homeLineUp: LineUp | null
  awayLineUp: LineUp | null
}

export function LineUps(p: { e: SportEvent; stats: Fielded; shown: boolean; rugby?: boolean }): JSX.Element | null {
  const { e, stats, shown } = p
  const rugby = p.rugby === true
  const phone = usePhoneKit()
  const chosen = useFocusRequester()
  const [home, setHome] = useState(stats.homeLineUp !== null)
  const side = home ? stats.homeLineUp : stats.awayLineUp
  if (side === null) return null
  const teams = [
    [true, e.home, stats.homeLineUp],
    [false, e.away, stats.awayLineUp],
  ] as const
  // As tall for the one as for the other, so nothing jumps between them.
  const rows = Math.max(stats.homeLineUp?.rows.length ?? 0, stats.awayLineUp?.rows.length ?? 0)
  const on = side.bench.filter((it) => it.on !== null)
  const bench = side.bench.filter((it) => it.on === null)
  return (
    <div data-testid="line-ups">
      <FocusGroup className={css.sides} focus={{ enter: () => chosen }}>
        {/* Going over a club shows it: no OK needed. */}
        {teams
          .filter((it) => it[2] !== null)
          .map(([isHome, team]) => (
            phone !== null ? <phone.Chip key={String(isHome)} label={team?.shortName ?? team?.name ?? ''} on={isHome === home} onTap={() => setHome(isHome)} /> : <Pill
              key={String(isHome)}
              text={team?.shortName ?? team?.name ?? ''}
              onClick={() => setHome(isHome)}
              selected={isHome === home}
              height={28}
              className={css.pill}
              focus={{
                requester: isHome === home ? chosen : null,
                onFocusChanged: (it) => {
                  if (it.isFocused) setHome(isHome)
                },
              }}
            />
          ))}
        <span className={css.weight} />
        {side.formation !== null ? <span className={css.formation}>{side.formation}</span> : null}
      </FocusGroup>
      <Field side={side} shown={shown} rugby={rugby} tall={rows > 4 ? 430 : 372} />
      {on.length > 0 ? <MatchSection text={t('lineup_subs')} /> : null}
      {on.map((it, i) => (
        <Change key={i} p={it} shown={shown} ball={rugby ? RUGBY_BALL : BALL} />
      ))}
      {bench.length > 0 ? <MatchSection text={t('lineup_bench')} /> : null}
      {bench.length > 0 ? <div className={css.bench}>{bench.map((it) => [it.number, surname(it)].filter((x) => x !== null).join(' ')).join('  ·  ')}</div> : null}
    </div>
  )
}

/** "V. van Dijk" without the V: what is on the shirt, and what fits under it. */
const surname = (p: Player): string => substringAfter(p.shortName, '. ')

/* The field: half a pitch, 68 by 52.5 metres, seen from high behind its goal. */

const WIDE = 440
/** From the goal line to the bottom of the field, where the goal is. */
const BEHIND = 34
const FAR = 22
/** How much farther the centre line looks than the goal line. */
const DEPTH = 0.38

/** The side plays up the screen: its goalkeeper at the bottom, its left on the left. */
function Field(p: { side: LineUp; shown: boolean; tall: number; rugby: boolean }): JSX.Element {
  const { side, shown, tall, rugby } = p
  const shirt = Football.shirt(side)
  const keeper = Football.keeper(shirt)
  const rows = side.rows.slice().reverse() // the strikers first, at the top
  const n = rows.length
  // As large as fits between two rows.
  const high = n < 2 ? 64 : Math.min(64, (((tall - 58) / (n - 1) - 15) * (n - 1)) / n)
  const grass = useMemo(() => (rugby ? <RugbyGrass tall={tall} /> : <Grass tall={tall} />), [tall, rugby])
  return (
    <div className={css.field} data-wide style={{ height: tall * DP + 'px' }}>
      {grass}
      {rows.map((row, r) => {
        const near = n < 2 ? 1 : r / (n - 1)
        const foot = n < 2 ? tall - 50 : high + 8 + (tall - 58 - high) * near
        const cell = (WIDE * (0.8 + 0.2 * near) * 0.97) / row.length
        return row.map((pl, i) => (
          <OnField
            key={r + '/' + i}
            p={pl}
            shirt={r === n - 1 && !rugby ? keeper : shirt}
            ball={rugby ? RUGBY_BALL : BALL}
            photos={side.photos}
            shown={shown}
            x={WIDE / 2 + (i - (row.length - 1) / 2) * cell}
            foot={foot}
            high={high}
            cell={cell}
          />
        ))
      })}
    </div>
  )
}

const BALL = '⚽'
const RUGBY_BALL = '🏉'

type Point = readonly [number, number]

/** Where a spot of half a field of [width] by [half] metres is drawn: [across] from the left side line, [deep] from the line at the bottom. */
type Spot = (across: number, deep: number) => Point

const spots = (tall: number, width: number, half: number): Spot => {
  const goalLine = tall - BEHIND
  return (across, deep) => {
    const u = deep / half
    const s = 1 / (1 + DEPTH * u)
    return [WIDE / 2 + (across / width - 0.5) * WIDE * s, goalLine - (goalLine - FAR) * u * (1 + DEPTH) * s]
  }
}

const points = (list: Point[]) => list.map(([x, y]) => x.toFixed(2) + ',' + y.toFixed(2)).join(' ')

const PEN = { fill: 'none', stroke: '#ffffff', strokeOpacity: 0.42, strokeWidth: 1.5, strokeLinejoin: 'round' } as const

/** The mown grass with the lines around it; what else a sport draws on it comes on top. */
function Ground(p: { tall: number; at: Spot; width: number; half: number; children: ReactNode }): JSX.Element {
  const { tall, at, width, half } = p
  const bands: ReactNode[] = []
  const band = half / 9
  for (let i = -1; i <= 10; i++) {
    const top = Math.max(at(0, (i + 1) * band)[1], 0)
    const low = i === -1 ? tall : at(0, i * band)[1]
    if (i % 2 === 0 && low > top) bands.push(<rect key={i} x={0} y={top} width={WIDE} height={low - top} fill="#21683e" />)
  }
  return (
    <svg className={css.grass} width={WIDE * DP} height={tall * DP} viewBox={`0 0 ${WIDE} ${tall}`}>
      <defs>
        <linearGradient id="line-ups-shade" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#000" stopOpacity={0.34} />
          <stop offset="0.45" stopColor="#000" stopOpacity={0.08} />
          <stop offset="1" stopColor="#000" stopOpacity={0} />
        </linearGradient>
      </defs>
      <rect x={0} y={0} width={WIDE} height={tall} fill="#1b5a35" />
      {bands}
      {/* Darker outside the side lines. */}
      <polygon points={points([[0, 0], [at(0, half)[0], 0], at(0, half), at(0, 0), [0, tall]])} fill="#06180f" fillOpacity={0.5} />
      <polygon points={points([[WIDE, 0], [at(width, half)[0], 0], at(width, half), at(width, 0), [WIDE, tall]])} fill="#06180f" fillOpacity={0.5} />
      <rect x={0} y={0} width={WIDE} height={tall} fill="url(#line-ups-shade)" />
      <polygon points={points([at(0, 0), at(0, half), at(width, half), at(width, 0)])} {...PEN} />
      {p.children}
    </svg>
  )
}

function Grass({ tall }: { tall: number }): JSX.Element {
  const at = spots(tall, 68, 52.5)
  /** Part of a circle of 9.15 metres around the middle of the field at [deep], between two angles. */
  const arc = (deep: number, from: number, to: number) => {
    const list: Point[] = []
    for (let i = 0; i <= 24; i++) {
      const a = from + ((to - from) * i) / 24
      list.push(at(34 + 9.15 * Math.cos(a), deep + 9.15 * Math.sin(a)))
    }
    return <polyline points={points(list)} {...PEN} />
  }
  // The goal stands behind its line, towards whoever looks: the posts, the bar at the back and the net between.
  const [x0, y0] = at(30.34, 0)
  const [x1] = at(37.66, 0)
  const back = y0 + 15
  const out = 4
  const net: ReactNode[] = []
  for (let i = 1; i <= 7; i++) net.push(<line key={'v' + i} x1={x0 + ((x1 - x0) * i) / 8} y1={y0} x2={x0 - out + ((x1 - x0 + 2 * out) * i) / 8} y2={back} />)
  for (let i = 1; i <= 2; i++) net.push(<line key={'h' + i} x1={x0 - (out * i) / 3} x2={x1 + (out * i) / 3} y1={y0 + ((back - y0) * i) / 3} y2={y0 + ((back - y0) * i) / 3} />)
  return (
    <Ground tall={tall} at={at} width={68} half={52.5}>
      <polyline points={points([at(13.85, 0), at(13.85, 16.5), at(54.15, 16.5), at(54.15, 0)])} {...PEN} />
      <polyline points={points([at(24.85, 0), at(24.85, 5.5), at(43.15, 5.5), at(43.15, 0)])} {...PEN} />
      {arc(11, 0.6435, Math.PI - 0.6435)}
      {arc(52.5, Math.PI, 2 * Math.PI)}
      <polygon points={points([[x0, y0], [x1, y0], [x1 + out, back], [x0 - out, back]])} fill="#ffffff" fillOpacity={0.1} />
      <g stroke="#ffffff" strokeOpacity={0.26} strokeWidth={0.7}>{net}</g>
      <polygon points={points([[x0, y0], [x0 - out, back], [x1 + out, back], [x1, y0]])} fill="none" stroke="#ffffff" strokeOpacity={0.9} strokeWidth={1.8} strokeLinejoin="round" />
    </Ground>
  )
}

/** Half a rugby field: the try line with the posts on it, the lines at 22 and 10 metres and the dashes at 5. */
function RugbyGrass({ tall }: { tall: number }): JSX.Element {
  const at = spots(tall, 70, 50)
  const across = (deep: number, dashes?: string) => <polyline points={points([at(0, deep), at(70, deep)])} {...PEN} strokeDasharray={dashes} />
  const along = (side: number) => <polyline points={points([at(side, 0), at(side, 50)])} {...PEN} strokeOpacity={0.24} strokeDasharray="7 9" />
  const [x0, y0] = at(32.2, 0)
  const [x1] = at(37.8, 0)
  const post = { stroke: '#ffffff', strokeOpacity: 0.9, strokeWidth: 2, strokeLinecap: 'round' } as const
  return (
    <Ground tall={tall} at={at} width={70} half={50}>
      {across(5, '7 9')}
      {across(22)}
      {across(40, '7 9')}
      {along(5)}
      {along(65)}
      <line x1={x0} y1={y0 + 6} x2={x0} y2={y0 - 34} {...post} />
      <line x1={x1} y1={y0 + 6} x2={x1} y2={y0 - 34} {...post} />
      <line x1={x0} y1={y0 - 11} x2={x1} y2={y0 - 11} {...post} />
    </Ground>
  )
}

const px = (n: number) => n * DP + 'px'

/** A player standing at [x], [foot]: the photo cut out over the name, or the shirt with the number where there is none. */
function OnField(props: { p: Player; ball: string; shirt: Shirt; photos: boolean; shown: boolean; x: number; foot: number; high: number; cell: number }): JSX.Element {
  const { p, shirt, shown, x, foot, high, cell } = props
  const photo = props.photos ? p.photo : null
  const wide = (high * 75) / 64
  const most = cell - 3
  // Beside the head: a card at the left, goals at the right and the minute he went off under them (on a shirt: under the sleeve).
  const top = foot - high + 5
  const off = p.off === null ? null : Football.minute(p.off)
  return (
    <>
      {photo !== null ? (
        <Image src={photo} scale="crop" position="50% 100%" className={css.photo} style={{ left: px(x - wide / 2), top: px(foot - high + 3), width: px(wide), height: px(high) }} />
      ) : (
        <span className={css.photo} style={{ left: px(x - high * 0.4375), top: px(foot - 5 - high * 0.81), width: px(high * 0.875), height: px(high * 0.81) }}>
          <Jersey shirt={shirt} number={p.number ?? ''} />
        </span>
      )}
      <span className={css.plateRoom} style={{ left: px(x - cell / 2), top: px(foot), width: px(cell) }}>
        <span className={css.plate} style={{ minWidth: px(Math.min(78, most)), maxWidth: px(most) }}>
          {photo !== null && p.number !== null ? <span className={css.number}>{p.number}</span> : null}
          <span className={css.name}>{surname(p)}</span>
        </span>
      </span>
      {shown && (p.yellow || p.red) ? <span className={css.card} style={{ left: px(x - 32), top: px(top), background: p.red ? CARD_RED : CARD_YELLOW }} /> : null}
      {shown && p.goals > 0 ? (
        <span className={css.goals} style={{ left: px(x + 19), top: px(top - 3) }}>
          <EmojiText>{p.goals > 1 ? props.ball + p.goals : props.ball}</EmojiText>
        </span>
      ) : null}
      {off !== null ? <span className={css.off} style={photo !== null ? { left: px(x + 21), top: px(top + 12) } : { left: px(x + 17), top: px(foot - 4 - high * 0.39) }}>{'↓' + off + "'"}</span> : null}
    </>
  )
}

/* A shirt, drawn in a field of 104 by 96. */

const BODY = 'M34 8 C42 15 58 15 66 8 L78 12 C86 15 92 23 99 40 L83 48 L79 41 L79 92 C60 96 40 96 21 92 L21 41 L17 48 L1 40 C8 23 14 15 22 12 Z'
const COLLAR = 'M34 8 C42 15 58 15 66 8 L70 9.5 C59 20 41 20 30 9.5 Z'
const CUFFS = 'M1 40 L17 48 L19.5 43.5 L2.8 35.3 Z M99 40 L83 48 L80.5 43.5 L97.2 35.3 Z'
const SLEEVES = 'M22 12 C14 15 8 23 1 40 L17 48 L21 41 L25 11 Z M78 12 C86 15 92 23 99 40 L83 48 L79 41 L75 11 Z'
const SASH = 'M14 20 L32 4 L90 76 L74 96 Z'

function drawnOn(shirt: Shirt): ReactNode {
  const fill = shirt.second
  switch (shirt.pattern) {
    case Pattern.STRIPES:
      return [6.4, 25.9, 45.2, 64.5, 84].map((x) => <rect key={x} x={x} y={0} width={9.6} height={100} fill={fill} />)
    case Pattern.HALVES:
      return <rect x={50} y={0} width={52} height={100} fill={fill} />
    case Pattern.BAND:
      return <rect x={36} y={0} width={28} height={100} fill={fill} />
    case Pattern.HOOPS:
      return [20, 44, 68].map((y) => <rect key={y} x={-2} y={y} width={104} height={12} fill={fill} />)
    case Pattern.SLEEVES:
      return <path d={SLEEVES} fill={fill} />
    case Pattern.SASH:
      return <path d={SASH} fill={fill} />
    default:
      return null
  }
}

let shirts = 0

/** The shirt a club plays in, with a number on it. Our own drawing: its colours and the pattern everybody knows. */
function Jersey({ shirt, number }: { shirt: Shirt; number: string }): JSX.Element {
  const [id] = useState(() => 'shirt-' + ++shirts)
  const edged = shirt.pattern !== Pattern.PLAIN && shirt.pattern !== Pattern.SLEEVES
  const around = shirt.darkNumber ? '#ffffff' : Football.light(shirt.main) < 0.55 ? shirt.main : shirt.second
  const text = { x: 50, y: 69, textAnchor: 'middle', className: css.back, style: fontSizePx(40) } as const
  return (
    <svg className={css.jersey} viewBox="-2 2 104 96">
      <defs>
        <clipPath id={id}>
          <path d={BODY} />
        </clipPath>
        <linearGradient id={id + 's'} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#000" stopOpacity={0.28} />
          <stop offset="0.3" stopColor="#000" stopOpacity={0} />
          <stop offset="0.7" stopColor="#000" stopOpacity={0} />
          <stop offset="1" stopColor="#000" stopOpacity={0.28} />
        </linearGradient>
      </defs>
      <g clipPath={`url(#${id})`}>
        <rect x={-2} y={0} width={104} height={100} fill={shirt.main} />
        {drawnOn(shirt)}
        <rect x={-2} y={0} width={104} height={100} fill={`url(#${id}s)`} />
        <path d={COLLAR} fill={shirt.edge} />
        <path d={CUFFS} fill={shirt.edge} />
      </g>
      <path d={BODY} fill="none" stroke="#ffffff" strokeOpacity={0.55} strokeWidth={1.6} />
      {/* An edge in the other colour: a number stays readable over stripes. */}
      {edged ? <text {...text} fill="none" stroke={around} strokeWidth={7} strokeLinejoin="round">{number}</text> : null}
      <text {...text} fill={shirt.darkNumber ? '#12142a' : '#ffffff'}>{number}</text>
    </svg>
  )
}

/** "59'  Slory  for Gürbüz". */
function Change(props: { p: Player; shown: boolean; ball: string }): JSX.Element {
  const p = props.p
  return (
    <div className={css.change}>
      <span className={css.minute}>{p.on ?? ''}</span>
      <span className={css.who}>
        <EmojiText>{[p.number, p.name].filter((x) => x !== null).join('  ') + (props.shown && p.goals > 0 ? '  ' + props.ball : '')}</EmojiText>
      </span>
      {p.forName !== null ? <span className={css.forName}>{t('lineup_for', p.forName)}</span> : null}
    </div>
  )
}
