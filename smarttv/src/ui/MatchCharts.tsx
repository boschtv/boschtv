/** ui/MatchCharts.kt: the two drawings of a football match: who was on top when, and where the shots came from. */
import { Football, type Shooter } from '../data/sport/Football'
import { MomentKind, ShotEnd, type MatchStats, type SportEvent } from '../data/sport/Model'
import { sortedBy } from '../kit/collections'
import { emojiUrl } from '../gen/emoji'
import { DP } from '../kit/stage'
import { fontSize } from '../kit/text'
import { t } from './Texts'
import css from './MatchCharts.module.css'

/** The two sides of a football match in every number and drawing of its panel: the home side warm, the away side cool. */
export const HOME_BAR = '#f0584d'
export const AWAY_BAR = '#6e7df5'
export const CARD_YELLOW = '#f2c230'
export const CARD_RED = '#e5484d'

/** Words in a drawing, at a place in dp. Outside the scaled part, so the letters are those of their real size. */
export function Words(p: { x: number; y: number; size: number; anchor?: 'start' | 'middle' | 'end'; className: string | undefined; children: string }): JSX.Element {
  return (
    <text x={p.x * DP} y={p.y * DP} textAnchor={p.anchor ?? 'start'} className={p.className} style={fontSize(p.size)}>
      {p.children}
    </text>
  )
}

/** How wide a drawing in a match panel is, in dp: the panel without its margins. */
export const WIDE = 412

/** How much room a goal or a card takes on its bar, and how far the bars and what stands on them reach to one side. */
const MARK = 12
const REACH = 50

/** The shots of every five minutes, the home side's up and the away side's down, with the goals and cards on the bar they fell in. */
export function OnTopChart({ s }: { s: MatchStats }): JSX.Element {
  const zero = 54
  const slots = Football.slots(s)
  const step = WIDE / slots
  const beside = step >= 2 * 11 ? 2 : 1 // how many marks fit next to each other on a bar
  const sides = [true, false].map((home) => {
    const marks = Football.marks(s, home)
    const counts = Football.perSlot(s, home)
    return { home, counts, marks, on: counts.map((_, i) => marks.filter((it) => it.slot === i).length) }
  })
  // One shot, as high as the fullest bar with its marks allows.
  const one = sides.reduce((least, it) => it.counts.reduce((min, n, i) => (n > 0 ? Math.min(min, Math.max(1, (REACH - Math.ceil(it.on[i]! / beside) * MARK) / n)) : min), least), 11)
  const middle = (WIDE * 45) / (slots * 5)
  return (
    <div className={css.top} data-wide>
      <svg className={css.drawing} width={WIDE * DP} height={121 * DP}>
        <g transform={`scale(${DP})`}>
          <line x1={middle} x2={middle} y1={12} y2={96} stroke="#ffffff" strokeOpacity={0.16} strokeWidth={1} />
          {sides.map(({ home, counts }) =>
            counts.map((n, i) =>
              n > 0 ? <rect key={(home ? 'h' : 'a') + i} x={i * step + 2} y={home ? zero - 1 - n * one : zero + 1} width={step - 4} height={n * one} rx={2} fill={home ? HOME_BAR : AWAY_BAR} /> : null,
            ),
          )}
          <line x1={0} x2={WIDE} y1={zero} y2={zero} stroke="#ffffff" strokeOpacity={0.28} strokeWidth={1} />
          {sides.map(({ home, counts, marks, on }) =>
            marks.map(({ moment, slot, place }, i) => {
              const row = Math.floor(place / beside)
              const inRow = Math.min(beside, on[slot]! - row * beside)
              const x = (slot + 0.5) * step + ((place % beside) - (inRow - 1) / 2) * 11
              const y = zero + (home ? -1 : 1) * (2 + counts[slot]! * one + (row + 0.5) * MARK)
              const key = (home ? 'h' : 'a') + i
              return moment.kind === MomentKind.GOAL ? (
                <image key={key} href={emojiUrl('26bd')} x={x - 5.5} y={y - 5.5} width={11} height={11} />
              ) : (
                <rect key={key} x={x - 2.5} y={y - 3.5} width={5} height={7} rx={1} fill={moment.kind === MomentKind.RED ? CARD_RED : CARD_YELLOW} />
              )
            }),
          )}
        </g>
        <Words x={0} y={117.5} size={10} className={css.axis}>{"1'"}</Words>
        <Words x={middle} y={117.5} size={10} anchor="middle" className={css.axis}>{t('break_half_time')}</Words>
        <Words x={WIDE} y={117.5} size={10} anchor="end" className={css.axis}>{slots * 5 + "'"}</Words>
      </svg>
    </div>
  )
}

/* On grass the two colours need to be lighter than on the panel. */
const HOME_SHOT = '#ff7a6e'
const AWAY_SHOT = '#9ba6ff'

function Shot(p: { end: ShotEnd; color: string; x: number; y: number }): JSX.Element {
  const at = { cx: p.x, cy: p.y }
  if (p.end === ShotEnd.OFF) return <circle {...at} r={3.6} fill={p.color} />
  if (p.end === ShotEnd.BLOCKED) return <circle {...at} r={4.2} fill="none" stroke={p.color} strokeWidth={1.6} />
  const goal = p.end === ShotEnd.GOAL
  return (
    <g>
      <circle {...at} r={goal ? 8.5 : 5.6} fill={goal ? p.color : '#ffffff'} />
      <circle {...at} r={goal ? 6 : 4.3} fill={goal ? '#ffffff' : p.color} />
    </g>
  )
}

/** The whole pitch with every shot where it was taken: the home side plays to the right, the away side to the left. */
export function ShotMap({ e, s }: { e: SportEvent; s: MatchStats }): JSX.Element {
  const high = 244
  const edge = 8
  const w = WIDE - 2 * edge
  const h = high - 2 * edge
  const pen = { fill: 'none', stroke: '#ffffff', strokeOpacity: 0.34, strokeWidth: 1.2 }
  const bands: number[] = []
  for (let i = 0; i < 10; i++) bands.push(i)
  // The penalty and the goal area at both ends, in metres of a real pitch.
  const boxes = [
    [16.5, 40.3],
    [5.5, 18.3],
  ].map(([deep, broad]) => ({ w: (w * deep!) / 105, h: (h * broad!) / 68 }))
  const name = (home: boolean) => `${(home ? e.home : e.away)?.shortName ?? ''} ${s.shots.filter((it) => it.home === home).length}`
  return (
    <div className={css.map} data-wide>
      <svg className={css.drawing} width={WIDE * DP} height={high * DP}>
        <g transform={`scale(${DP})`}>
        {bands.map((i) => (
          <rect key={i} x={(i * WIDE) / 10} y={0} width={WIDE / 10 + 1} height={high} fill={i % 2 === 0 ? '#17472f' : '#1b5036'} />
        ))}
        <rect x={edge} y={edge} width={w} height={h} {...pen} />
        <line x1={WIDE / 2} x2={WIDE / 2} y1={edge} y2={high - edge} {...pen} />
        <circle cx={WIDE / 2} cy={high / 2} r={(w * 9.15) / 105} {...pen} />
        {boxes.map((b, i) => (
          <g key={i}>
            <rect x={edge} y={(high - b.h) / 2} width={b.w} height={b.h} {...pen} />
            <rect x={WIDE - edge - b.w} y={(high - b.h) / 2} width={b.w} height={b.h} {...pen} />
          </g>
        ))}
        {/* Goals last, so none is covered. */}
        {sortedBy(s.shots, (it) => (it.end === ShotEnd.GOAL ? 2 : it.end === ShotEnd.TARGET ? 1 : 0)).map((it, i) => (
          <Shot
            key={i}
            end={it.end}
            color={it.home ? HOME_SHOT : AWAY_SHOT}
            x={edge + ((it.home ? it.x : 100 - it.x) / 100) * w}
            y={edge + ((it.home ? 100 - it.y : it.y) / 100) * h}
          />
        ))}
        </g>
        {[false, true].map((home) => (
          <Words key={String(home)} x={WIDE * (home ? 0.73 : 0.27)} y={edge + 17} size={12} anchor="middle" className={css.club}>
            {name(home)}
          </Words>
        ))}
      </svg>
    </div>
  )
}

const KEY = [
  [ShotEnd.GOAL, 'shot_goal'],
  [ShotEnd.TARGET, 'stat_on_target'],
  [ShotEnd.OFF, 'shot_off'],
  [ShotEnd.BLOCKED, 'stat_blocked'],
] as const

/** What the dots on the [ShotMap] say. */
export function ShotKey(): JSX.Element {
  return (
    <div className={css.key}>
      {KEY.map(([end, text]) => (
        <span key={text} className={css.keyItem}>
          <svg className={css.dot} width={17 * DP} height={17 * DP} viewBox="0 0 17 17">
            <Shot end={end} color={HOME_SHOT} x={8.5} y={8.5} />
          </svg>
          {t(text)}
        </span>
      ))}
    </div>
  )
}

/** A player and a bar for each of his shots. */
export function ShooterLine({ p }: { p: Shooter }): JSX.Element {
  const bars: number[] = []
  for (let i = 0; i < Math.min(p.shots, 9); i++) bars.push(i)
  return (
    <div className={css.shooter}>
      <span className={css.shooterName}>{p.name}</span>
      {bars.map((i) => (
        <span key={i} className={css.pip} style={{ background: p.home ? HOME_BAR : AWAY_BAR }} />
      ))}
      <span className={css.shots}>{p.shots}</span>
    </div>
  )
}
