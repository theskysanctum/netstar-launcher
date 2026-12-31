'use strict'

// The card's own script: it draws the rows the launcher hands it, keeps one of them focused, and
// asks the launcher to run the focused one. Movement comes from the pad (the launcher sends it) or
// from the arrow keys, so the panel can be driven with a keyboard on a desk as well as a couch.

const api = window.netstar

const rowsEl = document.getElementById('rows')
const gameEl = document.getElementById('game')

let items = []
let focus = 0
let canvas = []
// The value span of each row, kept beside the row it belongs to so a new volume level is written into
// the row that is already on screen rather than into a rebuilt one.
let details = []


function enabledIndexes() {
  return items.reduce((list, item, index) => (item.enabled ? [...list, index] : list), [])
}

function firstEnabled() {
  const open = enabledIndexes()
  return open.length > 0 ? open[0] : -1
}

// The card holds as many rows as it has, so it tells the launcher how tall that is: the menu window
// is the card, and a window kept at a fixed height loses its last rows — Mute among them — as soon as
// one more is added. The launcher caps the request at the screen; the list then scrolls, and reveal()
// keeps the pad's row in view.
function fitToContent() {
  if (!api || typeof api.menuResize !== 'function') return
  // Every request is a window resize, and a resize of this transparent window is what the card feels
  // as a twitch. Rounding noise is not worth one, so only a real change is asked for.
  const card = document.getElementById('card')
  const gap = parseFloat(getComputedStyle(rowsEl).rowGap) || 0
  // Section labels are rows in the list too, so every direct child is measured rather than the
  // item rows alone; otherwise adding a heading would push Mute off the bottom again.
  const children = Array.from(rowsEl.children)
  let rowsHeight = 0
  for (const child of children) rowsHeight += child.getBoundingClientRect().height
  rowsHeight += gap * Math.max(0, children.length - 1)
  // The head, the hints and the padding are the same whether or not the rows are scrolling; the
  // card's own margin is the room the window needs around it, and it scales with the rest of the card.
  const style = getComputedStyle(card)
  const margins = (parseFloat(style.marginTop) || 0) + (parseFloat(style.marginBottom) || 0)
  const chrome = card.offsetHeight - rowsEl.offsetHeight
  const wanted = Math.ceil(chrome + rowsHeight + margins)
  // Measured against the window the rows are drawn in, not against the last request: a card that
  // opened before its rows settled, or came up at the screen's cap, asks again until the two agree.
  // The launcher places the window and skips a frame it already has, so asking costs nothing.
  if (Math.abs(wanted - window.innerHeight) < 2) return
  api.menuResize(wanted)
}

// A focused row is kept wholly inside the band, with a little air above and below it. A row left half
// above the band's edge had its highlight cut off flat at the top, which read as a broken row.
function reveal() {
  const row = canvas[focus]
  if (!row) return
  const scale = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--ui')) || 1
  const air = Math.round(6 * scale)
  const band = rowsEl.getBoundingClientRect()
  const box = row.getBoundingClientRect()
  if (box.top < band.top + air) rowsEl.scrollTop -= band.top + air - box.top
  else if (box.bottom > band.bottom - air) rowsEl.scrollTop += box.bottom - (band.bottom - air)
}

function render() {
  rowsEl.textContent = ''
  details = []
  let section = ''
  canvas = items.map((item, index) => {
    // The card groups its rows the way it is read: what happens to the game, what happens to the
    // music, and the shell itself. The heading is a list item so the scroll band moves as one.
    if (item.section && item.section !== section) {
      section = item.section
      const heading = document.createElement('li')
      heading.className = 'menu-section'
      heading.setAttribute('role', 'presentation')
      heading.textContent = section
      rowsEl.append(heading)
    }
    const row = document.createElement('li')
    row.className = 'row'
    row.setAttribute('role', 'menuitem')
    row.dataset.index = String(index)
    if (!item.enabled) row.classList.add('disabled')
    if (index === focus) row.classList.add('focused')

    const icon = document.createElement('span')
    icon.className = 'icon'
    icon.setAttribute('aria-hidden', 'true')
    icon.textContent = item.icon || ''
    row.append(icon)

    const label = document.createElement('span')
    label.className = 'label'
    label.textContent = item.label
    row.append(label)

    details[index] = null
    if (item.picker) {
      // One row in place of a switch per view: the arrows either side are what pick one.
      const picker = document.createElement('span')
      picker.className = 'picker'
      const arrow = (direction) => {
        const step = document.createElement('span')
        step.className = 'icon step'
        step.setAttribute('aria-hidden', 'true')
        step.textContent = direction < 0 ? 'chevron_left' : 'chevron_right'
        step.addEventListener('click', (event) => {
          event.stopPropagation()
          stepStyle(direction)
        })
        return step
      }
      const value = document.createElement('span')
      value.className = 'value'
      value.textContent = item.detail || ''
      picker.append(arrow(-1), value, arrow(1))
      row.append(picker)
      details[index] = value
    } else if (item.detail) {
      const detail = document.createElement('span')
      detail.className = 'detail'
      detail.textContent = item.detail
      row.append(detail)
      details[index] = detail
    }

    // A click is a real mouse, for a desk; the pad goes through the same act().
    row.addEventListener('click', () => {
      focus = index
      render()
      act()
    })

    rowsEl.append(row)
    return row
  })
  fitToContent()
  reveal()
}

// What a row reports — the volume level, whether the pointer is on — changes after most selections,
// while the rows themselves stay the same. Redrawing only those values keeps the card still: a
// rebuild would restart every transition and ask for a new window height on every press.
function updateDetails(next) {
  next.forEach((item, index) => {
    const row = canvas[index]
    if (!row) return
    let detail = details[index]
    // A picker's value is always there, between its arrows: only its words change.
    if (item.picker) {
      if (detail) detail.textContent = item.detail || ''
      return
    }
    if (!item.detail) {
      if (detail) {
        detail.remove()
        details[index] = null
      }
      return
    }
    if (!detail) {
      detail = document.createElement('span')
      detail.className = 'detail'
      row.append(detail)
      details[index] = detail
    }
    detail.textContent = item.detail
  })
}

// The same rows in the same order with the same names: only their reported values differ.
function sameRows(next) {
  if (next.length !== items.length) return false
  return next.every((item, index) => {
    const row = items[index]
    return Boolean(
      row &&
        row.id === item.id &&
        row.section === item.section &&
        row.label === item.label &&
        row.icon === item.icon &&
        row.enabled === item.enabled &&
        Boolean(row.picker) === Boolean(item.picker),
    )
  })
}

function paintFocus() {
  for (const row of canvas) row.classList.toggle('focused', Number(row.dataset.index) === focus)
  reveal()
}

// The view picker's value is between two arrows: stepping it asks the launcher for the next view in
// its order, or the one before. A click on an arrow, the pad's left and right, and the arrow keys all
// come here.
async function stepStyle(delta) {
  try {
    await api.menuAction(delta > 0 ? 'view-next' : 'view-prev')
    await refresh()
  } catch {
    // a step that failed leaves the row on the view that is drawn
  }
}

function move(delta) {
  const open = enabledIndexes()
  if (open.length === 0) return
  const at = open.indexOf(focus)
  const from = at === -1 ? (delta > 0 ? -1 : 0) : at
  const next = from + delta
  focus = open[next < 0 ? open.length - 1 : next >= open.length ? 0 : next]
  paintFocus()
}

async function act() {
  const item = items[focus]
  if (!item || !item.enabled) return
  try {
    const result = await api.menuAction(item.id)
    // Resume and Exit game close the card from the launcher's side; the rest leave it open.
    if (!result || result.open !== false) await refresh()
  } catch {
    // a row that failed leaves the card as it is; the next press can try again
  }
}

function apply(state) {
  const next = Array.isArray(state && state.items) ? state.items : []
  // Asked before the list is replaced, because the answer is about the rows already drawn.
  const same = sameRows(next)
  items = next
  if (!items.some((item, index) => index === focus && item.enabled)) {
    focus = firstEnabled()
  }
  const game = String((state && state.game) || '')
  gameEl.textContent = game
  gameEl.hidden = game.length === 0
  if (same) {
    updateDetails(items)
    paintFocus()
    // The card is opened again on the rows it had before: it still measures them, so a window that
    // was placed before the rows settled comes up at the height they need.
    fitToContent()
    return
  }
  render()
}

async function refresh() {
  try {
    apply(await api.menuState())
  } catch {
    // the launcher went away with the card; nothing to draw
  }
}

// The arrows on the view row change it, so left and right are its when it is the row in focus; on any
// other row they still walk the card.
document.addEventListener('keydown', (event) => {
  const focused = items[focus]
  if ((event.key === 'ArrowLeft' || event.key === 'ArrowRight') && focused && focused.picker) {
    stepStyle(event.key === 'ArrowRight' ? 1 : -1)
    event.preventDefault()
  } else if (event.key === 'ArrowDown' || event.key === 'ArrowRight') {
    move(1)
    event.preventDefault()
  } else if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') {
    move(-1)
    event.preventDefault()
  } else if (event.key === 'Enter' || event.key === ' ') {
    act()
    event.preventDefault()
  } else if (event.key === 'Escape' || event.key === 'Backspace') {
    api.menuClose()
    event.preventDefault()
  }
})

if (api && typeof api.onMenuNav === 'function') {
  api.onMenuNav((event) => {
    if (!event) return
    if (event.type === 'move') move(event.delta > 0 ? 1 : -1)
    else if (event.type === 'confirm') act()
  })
}

if (api && typeof api.onMenuState === 'function') api.onMenuState((state) => apply(state))
// On screen, the rows are measured for real: the card asks for the height they need. The launcher
// resizes the window just after that, which changes the band's height, so the row in focus is put
// back inside it once more when the resize has landed.
if (api && typeof api.onMenuShown === 'function') {
  api.onMenuShown(() => {
    requestAnimationFrame(() => {
      fitToContent()
      reveal()
    })
    setTimeout(reveal, 140)
  })
}
if (api && typeof api.menuState === 'function') refresh()

// The card wears the shell's theme like every other window: the accent on its focused row, the font
// the user picked, and a wash of the same colour behind the title. The card is hidden rather than
// destroyed between uses, so a theme changed in Settings reaches it while it is out of sight.
if (window.applyNetStarTheme) {
  const applyPrefs = (prefs) => window.applyNetStarTheme(prefs || {})
  if (api && typeof api.prefs === 'function') {
    api.prefs()
      .then(applyPrefs)
      .catch(() => {})
  }
  if (api && typeof api.onPrefs === 'function') api.onPrefs(applyPrefs)
}
