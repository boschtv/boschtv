/**
 * ui/Profiles.kt: the avatars, "Who's watching?" and the profile editor.
 */
import { Emoji as EmojiPicture, preloadEmoji } from '../kit/Emoji'
import { useState, type CSSProperties } from 'react'
import { avatarArt, avatarUrl } from '../gen/assets'
import { ProfileEntity } from '../data/db/UserDatabase'
import { Profiles } from '../data/Profiles'
import { useBackHandler } from '../kit/focus/back'
import { Cancel, type FocusProps } from '../kit/focus/engine'
import { useFocusRequester } from '../kit/focus/react'
import { sortedBy } from '../kit/collections'
import { useConst, useFlow, useLatest, useLaunched, useScope } from '../kit/hooks'
import { Key, type KeyEvent } from '../kit/keys'
import { LazyRow } from '../kit/lazy'
import { VerticalScroll } from '../kit/scroll'
import { px } from '../kit/stage'
import { fontSize } from '../kit/text'
import { Pill, Tile, useContainer } from './Components'
import { Field } from './Login'
import { Sym, SymIcon } from './Sym'
import { t } from './Texts'
import { Ink } from './Theme'
import css from './Profiles.module.css'

/** What a profile can look like: an emoji or the name's first letter, on a gradient. Stored as the emoji (or [LETTER]) and the gradient's index. */
export const Avatars = (() => {
  /** Stored instead of an emoji: the avatar shows the first letter of the profile's name. */
  const LETTER = 'Aa'

  /** Illustrated avatars shipped in public/gen/avatars (see THIRD_PARTY_NOTICES.md), stored as "art:<style>/<nn>". */
  const art: string[][] = ['bottts', 'avataaars', 'fun-emoji', 'pixel-art'].map((style) => {
    const out: string[] = []
    for (let i = 1; i <= 16; i++) out.push('art:' + style + '/' + (i < 10 ? '0' : '') + i)
    return out
  })

  /**
   * What the picker offers, one tab per group: the illustrated sets first, then emoji from Unicode 11 or
   * older (so they also show on older TVs). Each group fills two rows of the picker.
   */
  const groups: string[][] = art.concat([
    ['🦊', '🐼', '🐯', '🦁', '🐸', '🐙', '🦄', '🐻', '🐨', '🐶', '🐱', '🦉', '🐧', '🐵', '🦖', '🦈'],
    ['🐲', '👽', '🤖', '👻', '🎃', '🤡', '🧙', '🧛', '🧜', '🧚', '🦸', '🦹', '💀', '👾', '🧞', '🤠'],
    ['😎', '🤓', '🥳', '😺', '😈', '🤩', '🥶', '🤯', '😇', '🙃', '😴', '🤪', '🥰', '😜', '🤗', '😏'],
    ['🍕', '🍔', '🌮', '🍩', '🍦', '🍓', '🍉', '🍿', '🥑', '🍣', '🧁', '🍪', '🥨', '🍫', '🍒', '🥥'],
    ['⚽', '🏀', '🏈', '🎾', '🏐', '🎮', '🎲', '🎸', '🎧', '🎨', '🛹', '🏆', '🥊', '🎯', '🏓', '🎳'],
    ['🚀', '🌈', '🌵', '🌙', '⭐', '🔥', '⚡', '🌊', '🌸', '🌻', '🍀', '🌍', '❄️', '🌋', '🍄', '💎'],
  ])
  const emoji: string[] = ([] as string[]).concat(...groups)

  const gradients: Array<[string, string]> = [
    ['#3B6CFF', '#7C4DFF'], // blue to violet, the app's own
    ['#FF4081', '#FF9100'], // pink to orange
    ['#00BFA5', '#00B0FF'], // teal to sky
    ['#FFC400', '#FF6D00'], // gold to orange
    ['#AA00FF', '#FF4081'], // purple to pink
    ['#00C853', '#C6FF00'], // green to lime
    ['#FF1744', '#6A1B9A'], // red to plum
    ['#37474F', '#90A4AE'], // slate
    ['#1A237E', '#00E5FF'], // midnight to cyan
    ['#212121', '#FFB300'], // black to gold
  ]
  const colors: number[] = gradients.map((_, i) => i)

  const mod = (a: number, n: number) => ((a % n) + n) % n
  const random = <T,>(list: T[]): T => list[Math.floor(Math.random() * list.length)]

  return {
    LETTER,
    groups,
    emoji,
    colors,
    /** The gradient of colour [i] as a CSS background (corner to corner, as Compose's linearGradient). */
    brush(i: number): string {
      const g = gradients[mod(i, gradients.length)]
      return 'linear-gradient(to bottom right, ' + g[0] + ', ' + g[1] + ')'
    },
    /** The group a stored avatar belongs to, for opening the picker on the right tab; the letter is the last tab. */
    groupOf(avatar: string): number {
      if (avatar === LETTER) return groups.length
      return Math.max(0, groups.findIndex((g) => g.indexOf(avatar) >= 0))
    },
    /** Where an illustrated avatar's drawing is; null for an emoji or the letter. */
    asset(avatar: string): string | null {
      return avatar.indexOf('art:') === 0 ? avatarUrl(avatar.substring(4)) : null
    },
    /** A new profile starts with an avatar and a colour no one on this TV has yet. */
    fresh(taken: ProfileEntity[]): ProfileEntity {
      const e = emoji.find((x) => !taken.some((p) => p.avatar === x)) ?? random(emoji)
      const color = colors.find((x) => !taken.some((p) => p.color === x)) ?? random(colors)
      return ProfileEntity({ name: '', avatar: e, color })
    },
  }
})()

/** Every illustrated avatar the build carries, for a check that the list and the pictures agree. */
export const AVATAR_FILES: readonly string[] = avatarArt

/**
 * An emoji. Android draws it once into its own layer so a focus animation does not redraw it frame by
 * frame; the TV's browser draws it as text, which it caches itself. [fontSize] in dp.
 */
export function Emoji(p: { emoji: string; fontSize: number; className?: string }): JSX.Element {
  return (
    <span className={css.emoji + (p.className ? ' ' + p.className : '')} style={{ ...fontSize(p.fontSize), lineHeight: px(p.fontSize) }}>
      <EmojiPicture>{p.emoji}</EmojiPicture>
    </span>
  )
}

/** An illustrated avatar's drawing, [pad] dp from every edge. */
function ArtImage(p: { asset: string; pad: number }): JSX.Element {
  return <img className={css.avatarArt} src={p.asset} alt="" style={{ left: px(p.pad), top: px(p.pad), width: 'calc(100% - ' + px(p.pad * 2) + ')', height: 'calc(100% - ' + px(p.pad * 2) + ')' }} />
}

/** One choice in the picker: an illustrated avatar or an emoji, at [size] dp. */
function Choice(p: { avatar: string; size: number }): JSX.Element {
  const art = Avatars.asset(p.avatar)
  return (
    <div className={css.choice} style={{ width: px(p.size), height: px(p.size) }}>
      {art !== null ? <ArtImage asset={art} pad={p.size * 0.08} /> : <Emoji emoji={p.avatar} fontSize={p.size * 0.62} />}
    </div>
  )
}

/** The first letter of a name, as the letter avatar shows it. */
function firstLetter(name: string): string {
  const s = name.trim()
  if (s === '') return ''
  const cp = s.codePointAt(0) as number
  return String.fromCodePoint(cp).toUpperCase()
}

/** [size] in dp. */
export function Avatar(p: { avatar: string; color: number; size: number; name?: string; className?: string }): JSX.Element {
  const letter = p.avatar === Avatars.LETTER
  const letterSize = p.size * (letter ? 0.5 : 0.54)
  const art = Avatars.asset(p.avatar)
  return (
    <div
      className={css.avatar + (p.className ? ' ' + p.className : '')}
      style={{ width: px(p.size), height: px(p.size), borderRadius: px(p.size * 0.28), background: Avatars.brush(p.color) }}
    >
      {art !== null ? (
        <ArtImage asset={art} pad={p.size * 0.1} />
      ) : letter ? (
        <span className={'text-displayLarge ' + css.letter} style={{ ...fontSize(letterSize), lineHeight: px(letterSize) }}>
          {firstLetter(p.name ?? '') || '?'}
        </span>
      ) : (
        <Emoji emoji={p.avatar} fontSize={letterSize} />
      )}
    </div>
  )
}

const TILE = 112

/** What OK on a profile does in the picker: watch with it, change it, or pick it up to give it another place. */
export type Picker = 'watch' | 'manage' | 'order'

/** From one tile to the next, in the row of the picker. */
const STEP = TILE + 20

/** How much larger a profile is while it is picked up. */
const HELD = 1.22
const ARROW = 30
/** The arrows lie halfway over the edge of the picked up tile, which is larger than its place. */
const ARROW_OUT = TILE * ((HELD - 1) / 2) + ARROW / 2

/**
 * "Who's watching?": pick a profile, add one, or switch to managing or reordering them. Shown from the avatar in
 * the top bar. With [onClose] Back closes it; without, Back leaves the app.
 */
export function ProfilesScreen(p: { onClose: (() => void) | null; onPicked: () => void; /** For the workbench: what it opens on. */ start?: Picker }): JSX.Element | null {
  const c = useContainer()
  const scope = useScope()
  const list = useFlow(c.profiles.all)
  const active = useFlow(c.profiles.active)
  const [mode, setMode] = useState<Picker>(p.start ?? 'watch')
  const [editing, setEditing] = useState<ProfileEntity | null>(null)
  // The tile the remote lands on: the one watching, or the one just made, changed or moved.
  const [focusId, setFocusId] = useState<number | null>(active?.id ?? null)
  // While reordering: the profiles as they stand on the screen, the one picked up, and how they stood before that.
  const [order, setOrder] = useState<number[]>([])
  const [held, setHeld] = useState<number | null>(null)
  const [before, setBefore] = useState<number[]>([])
  const first = useFocusRequester()
  // The editor's grid and every tile draw these: have the pictures in the cache before they open.
  useLaunched(async () => preloadEmoji(Avatars.emoji), [])
  useLaunched(async (s) => {
    await s.delay(80)
    first.requestFocus()
  }, [mode, list.length, editing === null])

  const shown = mode === 'order' ? Profiles.arranged(list, order) : list
  const placeOf = (id: number) => shown.findIndex((x) => x.id === id)
  const carry = (id: number, to: number): void => {
    if (to >= 0 && to < shown.length) setOrder(Profiles.moved(shown, id, to + 1).map((x) => x.id))
  }
  const press = (id: number): void => {
    if (held === null) {
      setBefore(shown.map((x) => x.id))
      setHeld(id)
      setFocusId(id)
    } else if (held === id) {
      setHeld(null)
      const at = placeOf(id)
      if (at !== before.indexOf(id)) scope.launch(() => c.profiles.move(id, at + 1))
    } else carry(held, placeOf(id)) // with a mouse: put it where that one is
  }
  const onHeldKey = useLatest((e: KeyEvent): boolean => {
    if (held === null || e.action !== 'down') return false
    if (e.key === Key.DPAD_LEFT) carry(held, placeOf(held) - 1)
    else if (e.key === Key.DPAD_RIGHT) carry(held, placeOf(held) + 1)
    // In the hand it does not leave the row.
    else return e.key === Key.DPAD_UP || e.key === Key.DPAD_DOWN
    return true
  })
  const onPreviewKey = useConst(() => (e: KeyEvent) => onHeldKey.current(e))

  useBackHandler(editing !== null || mode !== 'watch' || p.onClose !== null, () => {
    if (editing !== null) setEditing(null)
    else if (held !== null) {
      setOrder(before)
      setHeld(null)
    } else if (mode !== 'watch') setMode('watch')
    else p.onClose?.()
  })

  if (list.length === 0) return null
  if (editing !== null) {
    return (
      <div className={css.screen}>
        <ProfileEditor
          start={editing}
          others={list.length > 1}
          onDone={(saved) => {
            if (saved !== null) setFocusId(saved)
            setEditing(null)
          }}
        />
      </div>
    )
  }
  const target = list.find((x) => x.id === focusId)?.id ?? list[0].id
  const adds = mode !== 'order' && list.length < Profiles.MAX
  return (
    <div className={css.screen}>
      <div className={css.picker}>
        <span className={'text-displayMedium ' + css.heading}>{t(mode === 'watch' ? 'whos_watching' : mode === 'manage' ? 'manage_profiles' : 'reorder')}</span>
        <div className={css.tiles} style={{ width: px(STEP * (list.length + (adds ? 1 : 0)) - (STEP - TILE)) }}>
          {/* Always in the order they were made, each put at its place: a tile that moves keeps the remote, and slides there. */}
          {sortedBy(list, (x) => x.id).map((x) => {
            const at = placeOf(x.id)
            return (
              <ProfileTile
                key={x.id}
                p={x}
                managing={mode === 'manage'}
                held={held === x.id}
                dimmed={held !== null && held !== x.id}
                back={at > 0 ? () => carry(x.id, at - 1) : null}
                forward={at < shown.length - 1 ? () => carry(x.id, at + 1) : null}
                at={at}
                focus={{ requester: x.id === target ? first : undefined, onPreviewKey: held === x.id ? onPreviewKey : undefined }}
                onClick={() => {
                  if (mode === 'manage') setEditing(x)
                  else if (mode === 'order') press(x.id)
                  else
                    scope.launch(async () => {
                      await c.profiles.select(x.id)
                      p.onPicked()
                    })
                }}
              />
            )
          })}
          {adds ? <AddTile at={list.length} onClick={() => setEditing(Avatars.fresh(list))} /> : null}
        </div>
        {mode === 'watch' ? (
          <div className={css.pills}>
            <Pill text={t('manage_profiles')} onClick={() => setMode('manage')} selected icon={Sym.Edit} />
            {list.length > 1 ? (
              <Pill
                text={t('reorder')}
                onClick={() => {
                  setOrder(list.map((x) => x.id))
                  setHeld(null)
                  setMode('order')
                }}
                selected
                icon={Sym.SwapHoriz}
              />
            ) : null}
          </div>
        ) : (
          <Pill text={t('done')} onClick={() => setMode('watch')} selected icon={Sym.Check} />
        )}
        <span className={'text-bodyMedium ' + css.own + (held !== null ? ' ' + css.ownHeld : '')}>{t(mode !== 'order' ? 'profile_own' : held === null ? 'reorder_pick' : 'reorder_move')}</span>
      </div>
    </div>
  )
}

/** Where tile number [at] of the picker lies. */
const placed = (at: number) => ({ transform: 'translateX(' + px(STEP * at) + ')' })

/** A profile in the picker. [held]: picked up, so larger than the others ([dimmed]) and with an arrow to each side it can go to. */
function ProfileTile(p: {
  p: ProfileEntity
  managing: boolean
  held: boolean
  dimmed: boolean
  back: (() => void) | null
  forward: (() => void) | null
  at: number
  focus: FocusProps
  onClick: () => void
}): JSX.Element {
  return (
    <div className={css.profile + (p.held ? ' ' + css.held : '') + (p.dimmed ? ' ' + css.dimmed : '')} style={placed(p.at)}>
      <Tile
        onClick={p.onClick}
        className={css.profileTile}
        focus={p.focus}
        shape={TILE * 0.28}
        scale={p.held ? HELD : 1.1}
        color="transparent"
        focusedColor="transparent"
        testId={p.held ? 'held' : undefined}
      >
        <div className={css.centred}>
          <Avatar avatar={p.p.avatar} color={p.p.color} size={TILE} name={p.p.name} />
          {p.managing ? (
            <div className={css.manageVeil}>
              <SymIcon sym={Sym.Edit} size={36} />
            </div>
          ) : null}
        </div>
      </Tile>
      <span className={'text-titleMedium ' + css.name}>{p.p.name}</span>
      {p.held && p.back ? <MoveArrow turn={90} style={{ left: px(-ARROW_OUT) }} onClick={p.back} /> : null}
      {p.held && p.forward ? <MoveArrow turn={-90} style={{ right: px(-ARROW_OUT) }} onClick={p.forward} /> : null}
    </div>
  )
}

/** The remote moves a picked up profile with its arrow keys; these show where to, and are there for a mouse. */
function MoveArrow(p: { turn: number; style: CSSProperties; onClick: () => void }): JSX.Element {
  return (
    <div className={css.moveArrow} style={p.style} onClick={p.onClick}>
      <SymIcon sym={Sym.ExpandMore} size={24} style={{ transform: 'rotate(' + p.turn + 'deg)' }} />
    </div>
  )
}

function AddTile(p: { at: number; onClick: () => void }): JSX.Element {
  return (
    <div className={css.profile} style={placed(p.at)}>
      <Tile onClick={p.onClick} className={css.profileTile} shape={TILE * 0.28} scale={1.1}>
        <div className={css.addBox}>
          <SymIcon sym={Sym.Add} size={44} />
        </div>
      </Tile>
      <span className={'text-titleMedium ' + css.name}>{t('add_profile')}</span>
    </div>
  )
}

/** Name, emoji and colour of a profile; a new one when its id is 0. [onDone] gets the saved id, or null. */
function ProfileEditor(p: { start: ProfileEntity; others: boolean; onDone: (id: number | null) => void }): JSX.Element {
  const c = useContainer()
  const scope = useScope()
  const start = p.start
  const isNew = start.id === 0
  const canDelete = !isNew && p.others
  const [name, setName] = useState(start.name)
  const [emoji, setEmoji] = useState(start.avatar)
  const [color, setColor] = useState(start.color)
  const [kids, setKids] = useState(start.kids)
  const [note, setNote] = useState<string | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const nameField = useFocusRequester()
  const save = useFocusRequester()
  // Always start at the name: the first thing anyone changes.
  useLaunched(async (s) => {
    await s.delay(80)
    nameField.requestFocus()
  }, [])
  const needName = t('name_needed')
  const [group, setGroup] = useState(Avatars.groupOf(start.avatar))
  const tabCount = Avatars.groups.length + 1

  return (
    <div className={css.editor}>
      <div className={css.preview}>
        <Avatar avatar={emoji} color={color} size={200} name={name} />
        <span className={'text-headlineMedium ' + css.previewName}>{name.trim() === '' ? ' ' : name}</span>
        {/* The buttons sit under the preview: one press left from anywhere in the editor. */}
        <div className={css.buttons}>
          <Pill
            text={t('save')}
            onClick={() => {
              if (name.trim() === '') {
                setNote(needName)
                nameField.requestFocus()
              } else
                scope.launch(async () => {
                  p.onDone(await c.profiles.save({ ...start, name, avatar: emoji, color, kids }))
                })
            }}
            className={css.wide}
            focus={{ requester: save }}
            primary
            icon={Sym.Check}
          />
          <Pill text={t('cancel')} onClick={() => p.onDone(null)} className={css.wide} selected />
          {canDelete ? (
            <Pill
              text={t(confirmDelete ? 'sure_again' : 'delete_profile')}
              onClick={() => {
                if (confirmDelete)
                  scope.launch(async () => {
                    await c.profiles.delete(start.id)
                    p.onDone(null)
                  })
                else setConfirmDelete(true)
              }}
              className={css.wide}
              selected
              icon={Sym.Delete}
            />
          ) : null}
        </div>
      </div>
      <VerticalScroll className={css.options}>
        <div className={css.stack}>
          <span className={'text-headlineLarge ' + css.editTitle}>{t(isNew ? 'new_profile' : 'edit_profile')}</span>
          <Label text={t('profile_name')} />
          <Field
            value={name}
            onChange={(v) => {
              setName(v.substring(0, Profiles.MAX_NAME))
              setNote(null)
            }}
            hint={t('profile_name')}
            width={440}
            focus={{ requester: nameField }}
            last
            // The keyboard's check mark goes straight to Save.
            onDone={() => save.requestFocus()}
          />
          <Label text={t('avatar')} />
          {/* One group at a time: a row of tabs, then two rows of emoji (or the letter). Eleven tabs do not fit next to each other: the row scrolls along with the remote. */}
          <LazyRow className={css.tabs} count={tabCount} itemKey={(i) => i} itemSize={56} spacing={6}>
            {(g) => {
              const last = g === Avatars.groups.length
              const label = last ? Avatars.LETTER : Avatars.groups[g][0]
              return (
                <Tile
                  onClick={() => {
                    setGroup(g)
                    if (last) setEmoji(Avatars.LETTER)
                  }}
                  className={css.tab}
                  focus={last ? { right: Cancel } : undefined}
                  shape={50}
                  scale={1.1}
                  color={g === group ? Ink.SurfaceHi : 'transparent'}
                >
                  <div className={css.centred}>{last ? <span className={'text-titleLarge ' + css.tabLabel}>{label}</span> : <Choice avatar={label} size={36} />}</div>
                </Tile>
              )
            }}
          </LazyRow>
          {group === Avatars.groups.length ? (
            <Tile
              onClick={() => setEmoji(Avatars.LETTER)}
              className={css.letterChoice}
              shape={20}
              scale={1.08}
              color={emoji === Avatars.LETTER ? Ink.Accent : Ink.Surface}
              focusedColor={emoji === Avatars.LETTER ? Ink.Accent : Ink.SurfaceHi}
            >
              <div className={css.centred}>
                <span className={'text-displayMedium ' + css.letterText}>{firstLetter(name) || 'A'}</span>
              </div>
            </Tile>
          ) : (
            <div className={css.flow}>
              {Avatars.groups[group].map((e) => (
                <Tile
                  key={e}
                  onClick={() => setEmoji(e)}
                  className={css.picked}
                  shape={14}
                  scale={1.15}
                  color={e === emoji ? Ink.Accent : Ink.Surface}
                  focusedColor={e === emoji ? Ink.Accent : Ink.SurfaceHi}
                >
                  <div className={css.centred}>
                    <Choice avatar={e} size={48} />
                  </div>
                </Tile>
              ))}
            </div>
          )}
          <Label text={t('colour')} />
          <div className={css.swatches}>
            {Avatars.colors.map((i) => (
              <Tile key={i} onClick={() => setColor(i)} className={css.swatch} shape={50} scale={1.15} color="transparent" focusedColor="transparent">
                <div className={css.swatchDot} style={{ background: Avatars.brush(i) }}>
                  {i === color ? <SymIcon sym={Sym.Check} size={22} /> : null}
                </div>
              </Tile>
            ))}
          </div>
          {/* A child's profile: only children's titles, instead of a Kids tab in everyone's menu. */}
          <Label text={t('kids_profile')} />
          <div className={css.kids}>
            <Pill text={t(kids ? 'on' : 'off')} onClick={() => setKids(!kids)} className={css.on} selected primary={kids} />
            <span className={'text-bodyMedium lines ' + css.kidsHint}>{t('kids_profile_hint')}</span>
          </div>
          {(() => {
            const hint = note ?? (confirmDelete ? t('delete_profile_hint') : null)
            return hint !== null ? <span className={'text-titleMedium ' + css.note}>{hint}</span> : null
          })()}
        </div>
      </VerticalScroll>
    </div>
  )
}

function Label(p: { text: string }): JSX.Element {
  return <span className={'text-labelSmall ' + css.label}>{p.text.toUpperCase()}</span>
}

