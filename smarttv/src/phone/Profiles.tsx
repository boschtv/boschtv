import { useState, type PointerEvent } from 'react'
import { Profiles } from '../data/Profiles'
import type { ProfileEntity } from '../data/db/UserDatabase'
import { preloadEmoji } from '../kit/Emoji'
import { useFlow, useLaunched, useScope } from '../kit/hooks'
import { useContainer } from '../ui/Components'
import { Avatar, Avatars, Emoji } from '../ui/Profiles'
import { t } from '../ui/Texts'
import { useNav } from './nav'
import { Button, Icon, PageBar, Scroller } from './parts'
import css from './Profiles.module.css'

/**
 * Who's watching: the profiles as a grid of avatars. A tap picks one (the shell starts over for it); "Manage
 * profiles" turns the taps into editing, "Reorder" lets a finger drag them, as the TV's ProfilesScreen. The rules are the TV's (data/Profiles.ts):
 * at most Profiles.MAX profiles, names up to Profiles.MAX_NAME, the last profile cannot be deleted.
 */
export function ProfilesPage(): JSX.Element {
  const c = useContainer()
  const nav = useNav()
  const scope = useScope()
  const list = useFlow(c.profiles.all)
  const active = useFlow(c.profiles.active)
  const [managing, setManaging] = useState(false)
  const [ordering, setOrdering] = useState(false)
  const [editing, setEditing] = useState<ProfileEntity | null>(null)
  // The editor's pictures come from the emoji cache: have them ready before it opens.
  useLaunched(async () => preloadEmoji(Avatars.emoji), [])

  if (editing !== null) {
    return (
      <Scroller>
        <PageBar title={t(editing.id === 0 ? 'new_profile' : 'edit_profile')} />
        <ProfileEditor start={editing} others={list.length > 1} onDone={() => setEditing(null)} />
      </Scroller>
    )
  }
  if (ordering) return <ReorderPage list={list} onDone={() => setOrdering(false)} />
  return (
    <Scroller>
      <PageBar title={t(managing ? 'manage_profiles' : 'whos_watching')} />
      <div className={css.grid}>
        {list.map((x) => (
          <button
            key={x.id}
            className={css.profile}
            onClick={() => {
              if (managing) setEditing(x)
              else
                scope.launch(async () => {
                  // The shell starts over for the new profile, so this page goes first.
                  nav.closeAll()
                  await c.profiles.select(x.id)
                })
            }}
          >
            <span className={css.picture + (!managing && active?.id === x.id ? ' ' + css.current : '')}>
              {/* Avatar counts in dp: 40 is 80 CSS pixels. */}
              <Avatar avatar={x.avatar} color={x.color} size={40} name={x.name} />
              {managing ? (
                <span className={css.veil}>
                  <Icon sym="Edit" size={26} />
                </span>
              ) : null}
            </span>
            <span className={css.name}>{x.name}</span>
          </button>
        ))}
        {list.length < Profiles.MAX ? (
          <button className={css.profile} onClick={() => setEditing(Avatars.fresh(list))}>
            <span className={css.picture + ' ' + css.add}>
              <Icon sym="Add" size={32} />
            </span>
            <span className={css.name}>{t('add_profile')}</span>
          </button>
        ) : null}
      </div>
      <div className={css.manage}>
        <Button label={t(managing ? 'done' : 'manage_profiles')} icon={managing ? 'Check' : 'Edit'} kind="plain" onTap={() => setManaging(!managing)} />
        {!managing && list.length > 1 ? <Button label={t('reorder')} icon="SwapHoriz" kind="plain" onTap={() => setOrdering(true)} /> : null}
      </div>
      <p className={css.own}>{t('profile_own')}</p>
    </Scroller>
  )
}

/** The gaps of the grid (`.grid`), pixels. */
const GAP_X = 12
const GAP_Y = 20
const COLUMNS = 2

/** A finger that carries a profile: where it came down, where that profile lay, and how far it has gone. */
interface Carried {
  readonly id: number
  readonly x: number
  readonly y: number
  readonly from: number
  readonly dx: number
  readonly dy: number
}

/** The same grid, where a finger takes a profile to another place. The TV picks one up with OK instead. */
function ReorderPage(p: { list: ProfileEntity[]; onDone: () => void }): JSX.Element {
  const c = useContainer()
  const scope = useScope()
  // Every tile stays where it is in the page and is only shown elsewhere: the one under the finger must not be replaced.
  const [start] = useState(() => p.list.map((x) => x.id))
  const [order, setOrder] = useState(start)
  const [carried, setCarried] = useState<Carried | null>(null)
  const laid = Profiles.arranged(p.list, start)
  const shown = Profiles.arranged(p.list, order)
  const placeOf = (id: number) => shown.findIndex((x) => x.id === id)

  const drag = (e: PointerEvent<HTMLElement>) => {
    if (carried === null || !e.isPrimary) return
    const dx = e.clientX - carried.x
    const dy = e.clientY - carried.y
    setCarried({ ...carried, dx, dy })
    const box = e.currentTarget
    const column = Math.round((carried.from % COLUMNS) + dx / (box.offsetWidth + GAP_X))
    const row = Math.round(Math.floor(carried.from / COLUMNS) + dy / (box.offsetHeight + GAP_Y))
    const to = Math.max(0, row) * COLUMNS + Math.min(COLUMNS - 1, Math.max(0, column))
    const place = Math.min(shown.length, to + 1)
    if (place !== placeOf(carried.id) + 1) setOrder(Profiles.moved(shown, carried.id, place).map((x) => x.id))
  }
  const drop = (e: PointerEvent<HTMLElement>) => {
    if (carried === null || !e.isPrimary) return
    const at = placeOf(carried.id)
    setCarried(null)
    if (at !== carried.from) scope.launch(() => c.profiles.move(carried.id, at + 1))
  }
  /** From where tile [i] of the page lies to place [at], in its own sizes: right at every width. */
  const shift = (i: number, at: number): string => {
    const columns = (at % COLUMNS) - (i % COLUMNS)
    const rows = Math.floor(at / COLUMNS) - Math.floor(i / COLUMNS)
    return `translate(calc(${columns} * (100% + ${GAP_X}px)), calc(${rows} * (100% + ${GAP_Y}px)))`
  }

  return (
    <Scroller>
      <PageBar title={t('reorder')} />
      <div className={css.grid}>
        {laid.map((x, i) => {
          const mine = carried?.id === x.id ? carried : null
          return (
            <div
              key={x.id}
              data-carries
              className={css.profile + ' ' + css.movable + (mine ? ' ' + css.carried : carried ? ' ' + css.dimmed : '')}
              style={{ transform: mine ? `translate(${mine.dx}px, ${mine.dy}px) ${shift(i, mine.from)}` : shift(i, placeOf(x.id)) }}
              onPointerDown={(e) => {
                if (carried !== null || !e.isPrimary) return
                e.currentTarget.setPointerCapture(e.pointerId)
                setCarried({ id: x.id, x: e.clientX, y: e.clientY, from: placeOf(x.id), dx: 0, dy: 0 })
              }}
              onPointerMove={drag}
              onPointerUp={drop}
              onPointerCancel={drop}
            >
              <span className={css.picture}>
                <Avatar avatar={x.avatar} color={x.color} size={40} name={x.name} />
              </span>
              <span className={css.name}>{x.name}</span>
            </div>
          )
        })}
      </div>
      <div className={css.manage}>
        <Button label={t('done')} icon="Check" kind="plain" onTap={p.onDone} />
      </div>
      <p className={css.own}>{t('reorder_drag')}</p>
    </Scroller>
  )
}

/** Name, avatar, colour and Kids switch of a profile; a new one when its id is 0. */
function ProfileEditor(p: { start: ProfileEntity; others: boolean; onDone: () => void }): JSX.Element {
  const c = useContainer()
  const scope = useScope()
  const start = p.start
  const others = start.id !== 0 && p.others
  const [name, setName] = useState(start.name)
  const [avatar, setAvatar] = useState(start.avatar)
  const [color, setColor] = useState(start.color)
  const [kids, setKids] = useState(start.kids)
  const [group, setGroup] = useState(Avatars.groupOf(start.avatar))
  const [note, setNote] = useState<string | null>(null)
  const [asking, setAsking] = useState(false)
  const letterTab = Avatars.groups.length

  const save = () => {
    if (name.trim() === '') return setNote(t('name_needed'))
    scope.launch(async () => {
      await c.profiles.save({ ...start, name, avatar, color, kids })
      p.onDone()
    })
  }

  return (
    <div className={css.editor}>
      <div className={css.preview}>
        <Avatar avatar={avatar} color={color} size={48} name={name} />
      </div>
      <label className={css.label} htmlFor="profile-name">
        {t('profile_name')}
      </label>
      <input
        id="profile-name"
        className={css.input}
        value={name}
        maxLength={Profiles.MAX_NAME}
        placeholder={t('profile_name')}
        autoComplete="off"
        enterKeyHint="done"
        onChange={(e) => {
          setName(e.target.value.substring(0, Profiles.MAX_NAME))
          setNote(null)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') save()
        }}
      />
      {note !== null ? <p className={css.note}>{note}</p> : null}

      <span className={css.label}>{t('avatar')}</span>
      {/* One group at a time: a row of tabs, then the group's pictures (or the letter, the last tab). */}
      <div className={css.tabs}>
        <span className={css.tabThumb} style={{ transform: `translateX(${group * 52}px)` }} />
        {Avatars.groups.map((g, i) => (
          <button key={i} className={css.tab} onClick={() => setGroup(i)} aria-pressed={i === group}>
            <Choice avatar={g[0]} size={30} />
          </button>
        ))}
        <button
          className={css.tab}
          onClick={() => {
            setGroup(letterTab)
            setAvatar(Avatars.LETTER)
          }}
          aria-pressed={group === letterTab}
        >
          <span className={css.letterTab}>{Avatars.LETTER}</span>
        </button>
      </div>
      {group === letterTab ? (
        <p className={css.letterNote}>{(name.trim().charAt(0) || 'A').toUpperCase()}</p>
      ) : (
        <div className={css.choices}>
          {Avatars.groups[group].map((e) => (
            <button key={e} className={css.choice + (e === avatar ? ' ' + css.choiceOn : '')} onClick={() => setAvatar(e)} aria-pressed={e === avatar}>
              <Choice avatar={e} size={40} />
            </button>
          ))}
        </div>
      )}

      <span className={css.label}>{t('colour')}</span>
      <div className={css.swatches}>
        {Avatars.colors.map((i) => (
          <button key={i} className={css.swatch} onClick={() => setColor(i)} aria-pressed={i === color}>
            <span className={css.dot} style={{ background: Avatars.brush(i) }}>
              {i === color ? <Icon sym="Check" size={22} /> : null}
            </span>
          </button>
        ))}
      </div>

      {/* A child's profile: only children's titles, instead of a Kids tab in everyone's menu. */}
      <div className={css.kidsRow}>
        <div className={css.kidsText}>
          <span className={css.kidsTitle}>{t('kids_profile')}</span>
          <span className={css.kidsHint}>{t('kids_profile_hint')}</span>
        </div>
        <button className={css.switch + (kids ? ' ' + css.switchOn : '')} role="switch" aria-checked={kids} aria-label={t('kids_profile')} onClick={() => setKids(!kids)}>
          <span className={css.knob} />
        </button>
      </div>

      <div className={css.buttons}>
        <Button label={t('save')} icon="Check" kind="main" wide onTap={save} />
        <Button label={t('cancel')} kind="plain" wide onTap={p.onDone} />
        {others ? <Button label={t('delete_profile')} icon="Delete" kind="plain" wide onTap={() => setAsking(true)} /> : null}
      </div>

      {asking ? (
        <Confirm
          title={t('delete_profile')}
          text={t('delete_profile_hint')}
          yes={t('delete_profile')}
          onYes={() =>
            scope.launch(async () => {
              await c.profiles.delete(start.id)
              p.onDone()
            })
          }
          onNo={() => setAsking(false)}
        />
      ) : null}
    </div>
  )
}

/** One picture of the picker: an illustrated avatar or an emoji, [size] in CSS pixels. */
function Choice(p: { avatar: string; size: number }): JSX.Element {
  const art = Avatars.asset(p.avatar)
  return art !== null ? <img className={css.art} src={art} alt="" style={{ width: p.size, height: p.size }} /> : <Emoji emoji={p.avatar} fontSize={p.size * 0.5} />
}

/** A small centred sheet with a question and two buttons (written here, and used by Settings too). */
export function Confirm(p: { title: string; text?: string; yes: string; onYes: () => void; onNo: () => void }): JSX.Element {
  return (
    <div className={css.backdrop} onClick={p.onNo}>
      <div className={css.sheet} role="alertdialog" aria-label={p.title} onClick={(e) => e.stopPropagation()}>
        <h2 className={css.sheetTitle}>{p.title}</h2>
        {p.text ? <p className={css.sheetText}>{p.text}</p> : null}
        <div className={css.sheetButtons}>
          <Button label={t('cancel')} kind="plain" wide onTap={p.onNo} />
          <Button label={p.yes} kind="main" wide onTap={p.onYes} />
        </div>
      </div>
    </div>
  )
}
