// Saving sends a small heart to Saved, or to the menu that holds it, and that icon answers with a pop.
export function flyHeart(button) {
  const icon = [...document.querySelectorAll('.bottom-nav a[href="/saved"] svg, .menu-btn svg')].find(node => node.getClientRects().length)
  if (!icon || !button?.animate || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
  const from = button.querySelector('svg').getBoundingClientRect()
  const to = icon.getBoundingClientRect()
  const x = to.left + to.width / 2 - from.left - from.width / 2
  const y = to.top + to.height / 2 - from.top - from.height / 2
  const heart = button.querySelector('svg').cloneNode(true)
  heart.setAttribute('class', 'flying-heart')
  heart.querySelector('.heart-fill').classList.add('on')
  heart.style.left = `${from.left}px`
  heart.style.top = `${from.top}px`
  document.body.append(heart)
  heart.animate([
    { transform: 'none', easing: 'ease-out' },
    { transform: `translate(${x * .15}px, ${y * .1 - 36}px) scale(1.5)`, offset: .3, easing: 'ease-in-out' },
    { transform: `translate(${x}px, ${y}px) scale(.7)` },
  ], { duration: 800, fill: 'forwards' }).finished.catch(() => {}).then(() => {
    heart.remove()
    icon.animate([{ scale: 1 }, { scale: 1.35 }, { scale: 1 }], { duration: 400, easing: 'ease-out' })
  })
}
