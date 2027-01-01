// On every page: the bar at the top gets a background once you scroll, and a button brings you back up.
const root = document.documentElement
const up = document.createElement('button')
up.type = 'button'
up.className = 'up'
up.ariaLabel = 'Back to top'
up.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 19V5m-6 6 6-6 6 6"/></svg>'
up.addEventListener('click', () => {
  scrollTo({ top: 0 }) // smooth or not: the style sheet decides
  document.querySelector('.brand').focus({ preventScroll: true, focusVisible: false })
})
document.body.append(up)

function place() {
  root.classList.toggle('scrolled', scrollY > 16)
  root.classList.toggle('far', scrollY > innerHeight * 0.9)
}
addEventListener('scroll', place, { passive: true })
place()
