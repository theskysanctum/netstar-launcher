'use strict'

// Draws the cards the main process hands over. The process owns the queue and the timing; this page
// only animates them in and out, and tells it when a card was clicked.

;(() => {
  const api = window.netstarToast
  const stack = document.getElementById('stack')
  const shown = new Map() // id -> element

  if (window.applyNetStarTheme && api) {
    api
      .prefs()
      .then((prefs) => window.applyNetStarTheme(prefs))
      .catch(() => {})
  }

  function build(card) {
    const element = document.createElement('div')
    element.className = 'toast'
    element.dataset.id = String(card.id)
    element.setAttribute('role', 'button')
    element.tabIndex = 0

    const icon = document.createElement('span')
    icon.className = 'icon toast-icon'
    icon.setAttribute('aria-hidden', 'true')
    icon.textContent = card.icon || 'notifications'

    const body = document.createElement('div')
    body.className = 'toast-body'
    if (card.title) {
      const title = document.createElement('p')
      title.className = 'toast-title'
      title.textContent = card.title
      body.append(title)
    }
    if (card.text) {
      const text = document.createElement('p')
      text.className = 'toast-text'
      text.textContent = card.text
      body.append(text)
    }

    element.append(icon, body)
    const activate = () => api.activate(card.id)
    element.addEventListener('click', activate)
    element.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') activate()
    })
    return element
  }

  function render(cards) {
    if (!stack) return
    const keep = new Set(cards.map((card) => card.id))
    for (const [id, element] of shown) {
      if (keep.has(id)) continue
      shown.delete(id)
      element.classList.add('leaving')
      setTimeout(() => element.remove(), 240)
    }
    for (const card of cards) {
      if (shown.has(card.id)) continue
      const element = build(card)
      shown.set(card.id, element)
      stack.append(element)
      // One frame at the start position, then the class that animates it in.
      requestAnimationFrame(() => element.classList.add('shown'))
    }
  }

  if (api) api.cards(render)
})()
