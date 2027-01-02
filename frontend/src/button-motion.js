// Tells a button where it was touched, so its colour can spread from there and drain towards where you leave.
function place(event) {
  const button = event.target.closest?.('.btn')
  if (!button || (event.type !== 'pointerdown' && button.contains(event.relatedTarget))) return
  const box = button.getBoundingClientRect()
  button.style.setProperty('--px', `${event.clientX - box.left}px`)
  button.style.setProperty('--py', `${event.clientY - box.top}px`)
}
for (const type of ['pointerover', 'pointerout', 'pointerdown']) addEventListener(type, place)

// The focus line is for people using the keyboard. A dialog opened by mouse hands focus back to its button, which would draw it too.
addEventListener('pointerdown', () => document.documentElement.toggleAttribute('data-mouse', true), true)
addEventListener('keydown', event => { if (/^(Tab|Arrow|Home|End)/.test(event.key)) document.documentElement.removeAttribute('data-mouse') }, true)
