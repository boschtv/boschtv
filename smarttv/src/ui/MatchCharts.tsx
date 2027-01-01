/** ui/MatchCharts.kt: the two drawings of a football match: who was on top when, and where the shots came from. */
import { Football, type Mark, type Shooter } from '../data/sport/Football'
import { MomentKind, ShotEnd, type MatchStats, type SportEvent } from '../data/sport/Model'
import { sortedBy } from '../kit/collections'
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
function Words(p: { x: number; y: number; size: number; anchor?: 'start' | 'middle' | 'end'; className: string | undefined; children: string }): JSX.Element {
  return (
    <text x={p.x * DP} y={p.y * DP} textAnchor={p.anchor ?? 'start'} className={p.className} style={fontSize(p.size)}>
      {p.children}
    </text>
  )
}

/** How wide a drawing in a match panel is, in dp: the panel without its margins. */
const WIDE = 412

/** The shots of every five minutes, the home side's up and the away side's down, with the goals and cards where they fell. */
export function OnTopChart({ s }: { s: MatchStats }): JSX.Element {
  const zero = 62
  const slots = Football.slots(s)
  const step = WIDE / slots
  const sides = [true, false].map((home) => ({ home, counts: Football.perSlot(s, home) }))
  const one = Math.min(7, 34 / Math.max(1, ...sides[0]!.counts, ...sides[1]!.counts))
  const middle = (WIDE * 45) / (slots * 5)
  const marks = [true, false].reduce<Array<{ home: boolean; mark: Mark }>>((all, home) => all.concat(Football.marks(s, home, WIDE).map((mark) => ({ home, mark }))), [])
  return (
    <div className={css.top}>
      <svg className={css.drawing} width={WIDE * DP} height={137 * DP}>
        <g transform={`scale(${DP})`}>
        <line x1={middle} x2={middle} y1={20} y2={104} stroke="#ffffff" strokeOpacity={0.16} strokeWidth={1} />
        {sides.map(({ home, counts }) =>
          counts.map((n, i) =>
            n > 0 ? <rect key={(home ? 'h' : 'a') + i} x={i * step + 2} y={home ? zero - 1 - n * one : zero + 1} width={step - 4} height={n * one} rx={2} fill={home ? HOME_BAR : AWAY_BAR} /> : null,
          ),
        )}
        <line x1={0} x2={WIDE} y1={zero} y2={zero} stroke="#ffffff" strokeOpacity={0.28} strokeWidth={1} />
        {sides.map(({ home, counts }) => {
          const at = home ? 9 : 115
          return marks.filter((it) => it.home === home).map(({ mark }, i) => {
            const x = mark.x
            const key = (home ? 'h' : 'a') + i
            if (mark.moment.kind !== MomentKind.GOAL)
              return <rect key={key} x={x - 3} y={at - 4} width={6} height={8} rx={1.2} fill={mark.moment.kind === MomentKind.RED ? CARD_RED : CARD_YELLOW} />
            const bar = counts[Math.min(Math.floor(x / step), slots - 1)]! * one + 1
            return (
              <g key={key}>
                <line x1={x} x2={x} y1={at} y2={home ? zero - bar : zero + bar} stroke="#ffffff" strokeWidth={1.5} />
                <circle cx={x} cy={at} r={7} fill="#ffffff" />
                <circle cx={x} cy={at} r={2.94} fill="var(--ink-bg)" />
              </g>
            )
          })
        })}
        </g>
        {marks.map(({ home, mark }, i) =>
          mark.label !== null ? (
            <Words key={i} x={mark.before ? mark.x - 11 : mark.x + 11} y={(home ? 9 : 115) + 4} size={11} anchor={mark.before ? 'end' : 'start'} className={css.mark}>
              {mark.label}
            </Words>
          ) : null,
        )}
        <Words x={0} y={133.5} size={10} className={css.axis}>{"1'"}</Words>
        <Words x={middle} y={133.5} size={10} anchor="middle" className={css.axis}>{t('break_half_time')}</Words>
        <Words x={WIDE} y={133.5} size={10} anchor="end" className={css.axis}>{slots * 5 + "'"}</Words>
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
    <div className={css.map}>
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
