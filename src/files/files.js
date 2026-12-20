'use strict'

// NetStar Shell's file manager: two panes, each with its own folder. A click in a pane makes it the one
// the keys work on. Copy marks an item there and Paste puts it in the other pane; Enter or a double
// click opens, Backspace goes up, Alt+Left goes back, F2 renames, Delete moves the item to the
// Recycle Bin, Ctrl+C and Ctrl+V copy and paste, and Escape closes the card in front or the window.

const api = window.netstar || {}

const closeButton = document.getElementById('close')
const menuEl = document.getElementById('menu')
const menuCopy = document.getElementById('menu-copy')
const menuPaste = document.getElementById('menu-paste')
const menuRename = document.getElementById('menu-rename')
const menuDelete = document.getElementById('menu-delete')
const dialogEl = document.getElementById('dialog')
const dialogTitle = document.getElementById('dialog-title')
const dialogText = document.getElementById('dialog-text')
const dialogInput = document.getElementById('dialog-input')
const dialogOk = document.getElementById('dialog-ok')
const dialogCancel = document.getElementById('dialog-cancel')

const GLYPHS = {
  image: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg', 'ico'],
  movie: ['mp4', 'mkv', 'avi', 'mov', 'webm', 'wmv'],
  audiotrack: ['mp3', 'wav', 'flac', 'ogg', 'm4a'],
  description: ['txt', 'md', 'pdf', 'doc', 'docx', 'rtf', 'log'],
  code: ['js', 'json', 'css', 'html', 'ts', 'py', 'c', 'cpp', 'h', 'sh', 'bat'],
  folder_zip: ['zip', '7z', 'rar', 'tar', 'gz', 'iso'],
}

let copiedName = ''
let dialogMode = ''
let dialogEntry = null

function glyphFor(name) {
  const dot = String(name).lastIndexOf('.')
  if (dot < 0) return 'draft'
  const ext = String(name).slice(dot + 1).toLowerCase()
  for (const [glyph, list] of Object.entries(GLYPHS)) {
    if (list.includes(ext)) return glyph
  }
  return 'draft'
}

function sizeText(bytes) {
  const size = Number(bytes) || 0
  if (size < 1024) return `${size} bytes`
  const units = ['KB', 'MB', 'GB', 'TB']
  let value = size / 1024
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit += 1
  }
  return `${value < 10 ? value.toFixed(1) : Math.round(value)} ${units[unit]}`
}

function dateText(changed) {
  const when = Number(changed)
  if (!when) return ''
  return new Date(when).toLocaleDateString([], { year: 'numeric', month: 'short', day: 'numeric' })
}

function driveText(entry) {
  if (!entry.total) return 'Drive'
  return `${sizeText(entry.free)} free of ${sizeText(entry.total)}`
}

function makePane(id) {
  const root = document.getElementById(id)
  const pane = {
    root,
    list: root.querySelector('.list'),
    crumb: root.querySelector('.crumb'),
    noteEl: root.querySelector('.pane-note'),
    // '' is This PC; anything else is a folder being shown.
    folder: '',
    parent: '',
    places: true,
    entries: [],
    history: [],
    chosen: -1,
  }
  root.querySelector('[data-act="back"]').addEventListener('click', () => {
    activate(pane)
    back(pane)
  })
  root.querySelector('[data-act="up"]').addEventListener('click', () => {
    activate(pane)
    up(pane)
  })
  root.querySelector('[data-act="pc"]').addEventListener('click', () => {
    activate(pane)
    pane.history = []
    showPlaces(pane)
  })
  return pane
}

const panes = [makePane('pane-a'), makePane('pane-b')]
let active = panes[0]

function activate(pane) {
  active = pane
  for (const other of panes) other.root.classList.toggle('active', other === pane)
  refreshMenu()
}

function note(pane, text) {
  pane.noteEl.textContent = String(text || '')
  pane.noteEl.hidden = !pane.noteEl.textContent
}

function rows(pane) {
  return Array.from(pane.list.querySelectorAll('.row'))
}

function selected(pane) {
  return pane.entries[pane.chosen] || null
}

// An entry in the menu is live only when it can act on what the pane has chosen.
function refreshMenu() {
  const entry = selected(active)
  const changeable = Boolean(entry) && !entry.drive
  menuCopy.disabled = !changeable
  menuRename.disabled = !changeable
  menuDelete.disabled = !changeable
  menuPaste.disabled = !active.folder || !copiedName
}

// The menu opens at the pointer and stays inside the window, so a press near an edge can still be
// read.
function openMenu(x, y, pane, row) {
  activate(pane)
  if (row) choose(pane, row)
  refreshMenu()
  menuEl.hidden = false
  const box = menuEl.getBoundingClientRect()
  menuEl.style.left = `${Math.max(8, Math.min(x, innerWidth - box.width - 8))}px`
  menuEl.style.top = `${Math.max(8, Math.min(y, innerHeight - box.height - 8))}px`
}

function closeMenu() {
  menuEl.hidden = true
}

function choose(pane, row) {
  activate(pane)
  for (const other of rows(pane)) other.classList.remove('chosen')
  if (!row) {
    pane.chosen = -1
    refreshMenu()
    return
  }
  row.classList.add('chosen')
  row.scrollIntoView({ block: 'nearest' })
  pane.chosen = rows(pane).indexOf(row)
  refreshMenu()
}

function build(pane, icon, name, meta, open) {
  const row = document.createElement('button')
  row.type = 'button'
  row.className = 'row'
  row.setAttribute('role', 'option')

  const glyph = document.createElement('span')
  glyph.className = 'icon row-icon'
  glyph.setAttribute('aria-hidden', 'true')
  glyph.textContent = icon

  const label = document.createElement('span')
  label.className = 'row-name'
  label.textContent = name

  const detail = document.createElement('span')
  detail.className = 'row-meta'
  detail.textContent = meta

  row.append(glyph, label, detail)
  row.addEventListener('click', () => choose(pane, row))
  row.addEventListener('dblclick', () => open())
  return row
}

function draw(pane) {
  pane.list.textContent = ''
  pane.chosen = -1
  if (pane.entries.length === 0) {
    note(pane, pane.places ? 'This PC has no drives to show.' : 'This folder is empty.')
    refreshMenu()
    return
  }
  note(pane, '')
  for (const entry of pane.entries) {
    const icon = entry.drive ? 'hard_drive' : entry.dir ? 'folder' : glyphFor(entry.name)
    const detail = entry.drive
      ? driveText(entry)
      : entry.dir
        ? 'Folder'
        : `${sizeText(entry.size)} · ${dateText(entry.changed)}`
    pane.list.append(build(pane, icon, entry.name, detail, () => openEntry(pane, entry)))
  }
  refreshMenu()
}

async function openEntry(pane, entry) {
  if (entry.dir) return go(pane, entry.path)
  const result = await api.filesOpen(entry.path)
  if (!result || !result.ok) note(pane, (result && result.error) || 'That file could not be opened.')
}

// Shows a folder without touching the way back, and says whether it could.
async function show(pane, targetFolder) {
  const result = await api.filesList(targetFolder)
  if (!result || !result.ok) {
    note(pane, (result && result.error) || 'That folder could not be read.')
    return false
  }
  pane.folder = result.path
  pane.parent = result.parent
  pane.places = false
  pane.crumb.textContent = pane.folder
  pane.entries = result.entries
  draw(pane)
  // Another folder is another list: it opens at its top, not where the last one was left.
  pane.list.scrollTop = 0
  return true
}

// Shows a folder and remembers the one it came from, so Back can return to it.
async function go(pane, where) {
  const previous = pane.folder
  if (await show(pane, where)) pane.history.push(previous)
}

async function showPlaces(pane) {
  const places = await api.filesPlaces()
  if (!places) return
  pane.folder = ''
  pane.parent = ''
  pane.places = true
  // This PC is named by the key beside the arrows, so the path line stays empty there instead of
  // saying it twice.
  pane.crumb.textContent = ''
  pane.entries = [...places.folders, ...places.drives]
  draw(pane)
  pane.list.scrollTop = 0
}

// The folder being shown again after something in it changed.
async function reload(pane) {
  if (pane.places) return showPlaces(pane)
  return show(pane, pane.folder)
}

function back(pane) {
  if (pane.history.length === 0) return
  const previous = pane.history.pop()
  if (!previous) {
    showPlaces(pane)
    return
  }
  show(pane, previous)
}

function up(pane) {
  if (pane.places) return
  if (!pane.parent) {
    pane.history = []
    showPlaces(pane)
    return
  }
  go(pane, pane.parent)
}

function openChosen() {
  const entry = selected(active)
  if (entry) openEntry(active, entry)
}

function step(pane, delta) {
  const all = rows(pane)
  if (all.length === 0) return
  const next = pane.chosen < 0 ? 0 : Math.max(0, Math.min(all.length - 1, pane.chosen + delta))
  choose(pane, all[next])
}

async function doCopy() {
  const entry = selected(active)
  if (!entry || entry.drive) return
  const result = await api.filesCopy(entry.path)
  if (!result || !result.ok) {
    note(active, (result && result.error) || 'That could not be copied.')
    return
  }
  copiedName = result.name
  refreshMenu()
  note(active, `Copied "${result.name}". Paste puts it in the pane you right-click.`)
}

async function doPaste() {
  const into = active
  if (!into.folder) {
    note(into, 'This pane is showing This PC, not a folder.')
    return
  }
  const result = await api.filesPaste(into.folder)
  if (!result || !result.ok) {
    note(active, (result && result.error) || 'That could not be pasted.')
    return
  }
  await reload(into)
  note(into, `Pasted "${result.name}" here.`)
}

function openDialog(mode) {
  const entry = selected(active)
  if (!entry || entry.drive) return
  dialogMode = mode
  dialogEntry = { pane: active, entry }
  if (mode === 'rename') {
    dialogTitle.textContent = 'Rename'
    dialogText.textContent = 'A new name for this item in the same folder.'
    dialogInput.hidden = false
    dialogInput.value = entry.name
    dialogOk.textContent = 'Rename'
    dialogEl.hidden = false
    dialogInput.focus()
    dialogInput.select()
    return
  }
  dialogTitle.textContent = 'Delete'
  dialogText.textContent = `Move "${entry.name}" to the Recycle Bin?`
  dialogInput.hidden = true
  dialogOk.textContent = 'Delete'
  dialogEl.hidden = false
  dialogOk.focus()
}

function closeDialog() {
  dialogMode = ''
  dialogEntry = null
  dialogEl.hidden = true
}

async function confirmDialog() {
  const chosenEntry = dialogEntry
  const mode = dialogMode
  const value = dialogInput.value
  if (!chosenEntry || !mode) return
  closeDialog()
  const pane = chosenEntry.pane
  if (mode === 'rename') {
    const result = await api.filesRename(chosenEntry.entry.path, value)
    if (!result || !result.ok) {
      note(pane, (result && result.error) || 'That could not be renamed.')
      return
    }
    await reload(pane)
    note(pane, `Renamed to "${result.name}".`)
    return
  }
  const result = await api.filesDelete(chosenEntry.entry.path)
  if (!result || !result.ok) {
    note(pane, (result && result.error) || 'That could not be deleted.')
    return
  }
  await reload(pane)
  note(pane, 'Moved to the Recycle Bin.')
}

closeButton.addEventListener('click', () => api.filesClose())
menuCopy.addEventListener('click', () => {
  closeMenu()
  doCopy()
})
menuPaste.addEventListener('click', () => {
  closeMenu()
  doPaste()
})
menuRename.addEventListener('click', () => {
  closeMenu()
  openDialog('rename')
})
menuDelete.addEventListener('click', () => {
  closeMenu()
  openDialog('delete')
})
// A right click on a row acts on that row; on empty space it still offers Paste into the other pane.
// The pad's east face is an ordinary right click, so this menu is the pad's way in too.
document.addEventListener('contextmenu', (event) => {
  event.preventDefault()
  const row = event.target.closest('.row')
  const paneEl = event.target.closest('.pane')
  openMenu(event.clientX, event.clientY, panes.find((pane) => pane.root === paneEl) || active, row)
})
document.addEventListener('mousedown', (event) => {
  if (!menuEl.hidden && !menuEl.contains(event.target)) closeMenu()
})
dialogCancel.addEventListener('click', closeDialog)
dialogOk.addEventListener('click', confirmDialog)
dialogInput.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') {
    event.preventDefault()
    // Keep the Enter key from bubbling to the window's Open shortcut: the
    // dialog has closed by the time the event would reach it, so the old name
    // would be opened after a rename.
    event.stopPropagation()
    confirmDialog()
  }
})

document.addEventListener('keydown', (event) => {
  // The card in front takes the keys first, so Escape closes it rather than the window.
  if (!dialogEl.hidden) {
    if (event.key === 'Escape') closeDialog()
    return
  }
  if (!menuEl.hidden) {
    if (event.key === 'Escape') closeMenu()
    return
  }
  if (event.key === 'Escape') {
    api.filesClose()
    return
  }
  if (event.key === 'Enter') {
    openChosen()
    return
  }
  if (event.key === 'Backspace') {
    event.preventDefault()
    up(active)
    return
  }
  if (event.key === 'F2') {
    openDialog('rename')
    return
  }
  if (event.key === 'Delete') {
    openDialog('delete')
    return
  }
  if (event.ctrlKey && event.key.toLowerCase() === 'c') {
    doCopy()
    return
  }
  if (event.ctrlKey && event.key.toLowerCase() === 'v') {
    doPaste()
    return
  }
  if (event.altKey && event.key === 'ArrowLeft') {
    back(active)
    return
  }
  if (event.key === 'ArrowDown') {
    event.preventDefault()
    step(active, 1)
    return
  }
  if (event.key === 'ArrowUp') {
    event.preventDefault()
    step(active, -1)
  }
})

// The window wears the shell's theme like every other NetStar Shell window: the saved font, accent,
// secondary and backdrop, read once and again whenever the settings say they moved.
if (typeof window.applyNetStarTheme === 'function') {
  const applyPrefs = (prefs) => window.applyNetStarTheme(prefs || {})
  if (api && typeof api.prefs === 'function') api.prefs().then(applyPrefs).catch(() => {})
  if (api && typeof api.onPrefs === 'function') api.onPrefs(applyPrefs)
}

activate(active)
showPlaces(panes[0])
showPlaces(panes[1])
