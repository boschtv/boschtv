// The TV at the top: real screens of the app, and a remote that steps through them.
const FILMS = [
  ['sprite-fright', 'Sprite Fright'],
  ['elephants-dream', 'Elephants Dream'],
  ['tears-of-steel', 'Tears of Steel'],
  ['sintel', 'Sintel'],
  ['charge', 'Charge'],
]
const OTHER = {
  live: ['Live TV', 'Live TV, with what is on now. Press right for the guide.'],
  guide: ['TV guide', 'The TV guide. Back returns to live TV.'],
  search: ['Search', 'Search, with what is popular and every genre. Down returns to Home.'],
}
const calm = matchMedia('(prefers-reduced-motion: reduce)')
const screen = document.getElementById('screen')
const hint = document.getElementById('hint')
let at = { view: 'home', film: 0 }
let first = screen.querySelector('img')
const sizes = first.sizes

/** The picture, alternative text and hint of a screen. */
function describe({ view, film }) {
  const [id, name] = FILMS[film]
  if (view === 'home') return { image: `home-${id}`, alt: `Home screen with the film ${name} selected.`, hint: `${name}. Press OK to open it, or right for the next film.` }
  if (view === 'film') return { image: `film-${id}`, alt: `The page of the film ${name}, with a Play button.`, hint: `The page of ${name}. In the app, OK plays the film. Back returns to Home.` }
  const [title, text] = OTHER[view]
  return { image: view, alt: `${title} in BoschTV.`, hint: text }
}

function picture(name, alt = '') {
  const img = new Image()
  img.sizes = sizes
  img.srcset = `img/${name}-800.webp 800w, img/${name}-1600.webp 1600w`
  img.src = `img/${name}-1600.webp`
  img.alt = alt
  return img
}

// Where the next screen comes from: the side you pressed, or out of the film you opened.
const FROM = { left: 'translateX(-7%)', right: 'translateX(7%)', up: 'translateY(-7%)', down: 'translateY(7%)', ok: 'scale(.94)', back: 'scale(1.05)' }
const EASE = 'cubic-bezier(.2, .8, .2, 1)'

let turn = 0
async function show(next, quiet = false, from = 'none') {
  at = next
  const mine = ++turn
  const d = describe(next)
  const el = picture(d.image, d.alt)
  await el.decode().catch(() => {}) // never an empty screen: the old picture stays until the new one is there
  if (mine !== turn) return
  screen.append(el)
  if (!calm.matches) el.animate([{ opacity: 0, transform: FROM[from] ?? 'none' }, { opacity: 1, transform: 'none' }], { duration: 420, easing: EASE })
  const old = [...screen.children].filter((c) => c !== el)
  setTimeout(() => old.forEach((c) => c.remove()), calm.matches ? 0 : 420)
  if (!quiet) hint.textContent = d.hint
  if (next.view === 'home') for (const step of [1, FILMS.length - 1]) picture(`home-${FILMS[(next.film + step) % FILMS.length][0]}`)
}

function press(key) {
  stopTour()
  const { view, film } = at
  const go = (view, step = 0) => show({ view, film: (film + step + FILMS.length) % FILMS.length }, false, key)
  if (key === 'home') return go('home')
  if (key === 'live' || key === 'guide') return go(key)
  if (view === 'home') {
    if (key === 'left') return go('home', -1)
    if (key === 'right') return go('home', 1)
    if (key === 'ok') return go('film')
    if (key === 'up') return go('search')
    if (key === 'down') return go('live')
  }
  if (view === 'film') {
    if (key === 'back') return go('home')
    if (key === 'left') return go('film', -1)
    if (key === 'right') return go('film', 1)
  }
  if (view === 'live' && (key === 'right' || key === 'ok')) return go('guide')
  if (view === 'guide' && (key === 'back' || key === 'left')) return go('live')
  if (key === 'back' || (view === 'live' && key === 'up') || (view === 'search' && key === 'down')) return go('home')
}

const KEYS = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', Escape: 'back', Backspace: 'back' }
const remote = document.querySelector('.remote')
remote.addEventListener('click', (e) => {
  const key = e.target.closest('button')?.dataset.key
  if (key) press(key)
})
// Arrow keys only once someone is on the remote, so they still scroll the page everywhere else.
remote.addEventListener('keydown', (e) => {
  const key = KEYS[e.key]
  if (!key || e.metaKey || e.ctrlKey || e.altKey) return
  e.preventDefault()
  press(key)
  remote.querySelector(`[data-key=${key}]`).focus()
})
let start = null
screen.addEventListener('pointerdown', (e) => (start = e.clientX))
screen.addEventListener('pointerup', (e) => {
  if (start === null) return
  const moved = e.clientX - start
  start = null
  press(moved < -36 ? 'right' : moved > 36 ? 'left' : at.view === 'film' ? 'back' : 'ok')
})
screen.addEventListener('pointercancel', () => (start = null))
screen.addEventListener('dragstart', (e) => e.preventDefault())

// Until someone takes the remote, the TV goes past the films once by itself and then rests.
let tour = null
function stopTour() {
  clearInterval(tour)
  tour = null
}
addEventListener('load', () => {
  if (calm.matches || turn) return
  let left = FILMS.length
  tour = setInterval(() => {
    if (document.hidden || screen.getBoundingClientRect().bottom < 0) return
    show({ view: 'home', film: (at.film + 1) % FILMS.length }, true, 'right')
    // The remote shows which button does this.
    const button = remote.querySelector('[data-key=right]')
    button.classList.add('down')
    setTimeout(() => button.classList.remove('down'), 260)
    if (--left === 0) stopTour()
  }, 4200)
})

// The six copies arrive one by one, and then the one film. Already on screen or past it: nothing moves.
const tidy = document.querySelector('.tidy ul, .tidy ol')?.closest('.tidy')
if (tidy && !calm.matches && 'IntersectionObserver' in window && tidy.getBoundingClientRect().top > innerHeight) {
  tidy.querySelectorAll('li').forEach((li, n) => li.style.setProperty('--n', n))
  tidy.classList.add('run', 'wait')
  const seen = new IntersectionObserver(([e]) => {
    if (!e.isIntersecting && e.boundingClientRect.top > 0) return
    tidy.classList.remove('wait')
    seen.disconnect()
  }, { threshold: 0.3 })
  seen.observe(tidy)
}

// "What will you watch on?": one set of steps at a time. Without JavaScript they are all on the page.
const tabs = [...document.querySelectorAll('#picker a')]
const panels = tabs.map((t) => document.querySelector(t.hash))
const picker = document.getElementById('picker')
picker.setAttribute('role', 'tablist')
picker.setAttribute('aria-label', 'Your screen')
tabs.forEach((tab, i) => {
  tab.id = `tab-${panels[i].id}`
  tab.setAttribute('role', 'tab')
  tab.setAttribute('aria-controls', panels[i].id)
  panels[i].setAttribute('role', 'tabpanel')
  panels[i].setAttribute('aria-labelledby', tab.id)
})
function choose(i) {
  tabs.forEach((tab, n) => {
    tab.setAttribute('aria-selected', n === i)
    tab.tabIndex = n === i ? 0 : -1
    panels[n].hidden = n !== i
  })
}
picker.addEventListener('click', (e) => {
  const i = tabs.indexOf(e.target.closest('a'))
  if (i < 0) return
  e.preventDefault() // stay where you are; the steps are right below
  if (tabs[i].ariaSelected === 'true') return
  choose(i) // not in the address: a refresh would jump here
  if (!calm.matches) panels[i].animate([{ opacity: 0, transform: 'translateY(16px)' }, {}], { duration: 380, easing: EASE })
})
picker.addEventListener('keydown', (e) => {
  const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]
  const from = tabs.indexOf(document.activeElement)
  if (e.key === ' ' && from >= 0) return e.preventDefault(), tabs[from].click()
  if (!step || from < 0) return
  e.preventDefault()
  const to = (from + step + tabs.length) % tabs.length
  tabs[to].click()
  tabs[to].focus()
})
/** A link such as #samsung, also from elsewhere, opens that TV and goes to the tiles above it. */
function fromHash() {
  const i = panels.findIndex((p) => '#' + p.id === location.hash)
  if (i < 0) return false
  choose(i)
  document.getElementById('install').scrollIntoView()
  return true
}
/** Once you are there the address is plain again, so a refresh keeps your place and does not jump back. */
const plain = () => location.hash && history.replaceState(null, '', location.pathname + location.search)
addEventListener('hashchange', () => (fromHash(), plain()))
const linked = fromHash()
if (!linked) choose(0)
// The browser's own jump to the steps comes later and would hide the tiles above them.
addEventListener('load', () => requestAnimationFrame(() => setTimeout(() => (linked && fromHash(), plain()))), { once: true })

// The top: the wall of screens lights up and the logo lands in front of it, once both pictures are there.
const art = document.querySelector('.art')
Promise.allSettled([...art.querySelectorAll('img')].map((img) => img.decode())).then(() => art.classList.add('here'))
// With a mouse the two move a little against each other, which gives depth.
if (!calm.matches && matchMedia('(hover: hover) and (pointer: fine)').matches) {
  addEventListener('pointermove', (e) => {
    if (scrollY > innerHeight) return
    art.style.setProperty('--x', (e.clientX / innerWidth - 0.5).toFixed(3))
    art.style.setProperty('--y', (e.clientY / innerHeight - 0.5).toFixed(3))
  }, { passive: true })
}

// Further down everything comes up as you reach it, neighbours one after the other. What is already on screen stays put.
const PARTS = `.bring > *, .live .head, .under, .sport > .head, .sport > img, .match > *, .alerts > *, .facts > *, .cards > *,
  .more > h2, .more dl > *, .install > h2, .picker > a, .questions > *`
if (!calm.matches && 'IntersectionObserver' in window) {
  const coming = new IntersectionObserver((entries) => {
    let n = 0
    for (const { target, isIntersecting, boundingClientRect } of entries) {
      const passed = boundingClientRect.bottom < 0
      if (!isIntersecting && !passed) continue
      coming.unobserve(target)
      target.classList.remove('wait')
      if (!passed) target.animate([{ opacity: 0, transform: 'translateY(34px)' }, {}], { duration: 750, delay: 90 * n++, easing: EASE, fill: 'backwards' })
    }
  }, { rootMargin: '0px 0px -8%' })
  for (const el of document.querySelectorAll(PARTS)) {
    if (el.getBoundingClientRect().top < innerHeight) continue
    el.classList.add('wait')
    coming.observe(el)
  }
}
