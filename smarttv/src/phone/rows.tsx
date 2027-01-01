import type { ReactNode } from 'react'
import { Icon, PhoneIcon } from './parts'
import css from './Settings.module.css'

/** A titled block of rows. */
export function Section(p: { title: string; children: ReactNode }): JSX.Element {
  return (
    <section className={css.section}>
      {p.title ? <h2 className={css.sectionTitle}>{p.title}</h2> : null}
      <div className={css.rows}>{p.children}</div>
    </section>
  )
}

/**
 * One 52px row: label on the left; a value, a switch ([on] given) or a chevron on the right. A row without
 * [onTap] is only information.
 */
export function Row(p: { icon?: ReactNode; danger?: boolean; label: string; hint?: string; value?: string; lead?: ReactNode; on?: boolean; /** The one that is chosen. */ ticked?: boolean; chevron?: boolean; onTap?: () => void }): JSX.Element {
  const inner = (
    <>
      {p.icon ? (
        <span className={css.tile + (p.danger ? ' ' + css.tileDanger : '')}>
          {p.icon}
        </span>
      ) : null}
      {p.lead ? <span className={css.lead}>{p.lead}</span> : null}
      <span className={css.rowText}>
        <span className={css.rowLabel}>{p.label}</span>
        {p.hint ? <span className={css.rowHint}>{p.hint}</span> : null}
      </span>
      {p.value !== undefined ? <span className={css.value}>{p.value}</span> : null}
      {p.on !== undefined ? (
        <span className={css.switch + (p.on ? ' ' + css.switchOn : '')} role="switch" aria-checked={p.on}>
          <span className={css.knob} />
        </span>
      ) : null}
      {p.ticked ? <Icon sym="Check" size={22} style={{ color: 'var(--ink-accent-soft)' }} /> : null}
      {p.chevron ? <PhoneIcon name="chevron" size={22} style={{ color: 'var(--ink-muted)' }} /> : null}
    </>
  )
  return p.onTap ? (
    <button className={css.row} onClick={p.onTap}>
      {inner}
    </button>
  ) : (
    <div className={css.row}>{inner}</div>
  )
}
