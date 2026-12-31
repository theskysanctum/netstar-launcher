'use strict'

const fs = require('node:fs')
const fsp = require('node:fs/promises')
const path = require('node:path')
const { randomUUID } = require('node:crypto')
const { app, dialog, shell } = require('electron')

const { launchMaximized } = require('./launch-maximized')
const netstarPrograms = require('./netstar-programs')
const extensions = require('./extensions')
const { readJson, writeJson } = require('./store-file')
const { permanentApps } = require('./required-apps')

// Programs are added by hand: pick an executable (or a Start Menu shortcut) once, and it is kept
// here with its icon. Websites live in apps.js; this is the Apps tab.
const PROGRAM_FILTERS = [
  { name: 'Programs', extensions: ['exe', 'lnk', 'bat', 'cmd'] },
  { name: 'All files', extensions: ['*'] },
]

// The Applications tab's Native strip files apps under the same categories as its Web strip. The
// shipped programs are filed by id; a program added by hand carries the category it was added with.
const APP_CATEGORIES = new Set([
  'work', 'communication', 'media', 'creative', 'development', 'ai', 'learning', 'utilities', 'internet', 'other',
])

function cleanAppCategory(value) {
  const category = String(value || '').trim().toLowerCase()
  return APP_CATEGORIES.has(category) ? category : 'other'
}

// Where each of the installer's programs belongs, by the id required-apps.js gives it. Brave is the
// browser NetStar Shell's web apps open in. Anything not named here is Other.
const PERMANENT_CATEGORY = {
  '7zip': 'utilities',
  audacity: 'media',
  bitwarden: 'utilities',
  brave: 'internet',
  discord: 'communication',
  dockerdesktop: 'development',
  gimp: 'creative',
  git: 'development',
  githubdesktop: 'development',
  greenshot: 'utilities',
  handbrake: 'media',
  libreoffice: 'work',
  obsstudio: 'media',
  putty: 'development',
  telegram: 'communication',
  thunderbird: 'communication',
  vlc: 'media',
  vscode: 'development',
  whatsapp: 'communication',
  winscp: 'development',
}

let store = null
// The bar asks for this list on every poll, so each icon is read or extracted once. A program that
// has no icon is remembered as such, rather than asking Windows again twice a second.
const iconCache = new Map()

// A user-picked icon is stored as a data URL, the same shape the tile uses. It wins over the
// executable's own icon until it is cleared.
function cleanIcon(value) {
  const icon = String(value || '')
  if (!icon || icon.length > 500000) return ''
  return /^data:image\/(?:png|jpe?g|webp|gif|bmp|x-icon|vnd\.microsoft\.icon);base64,/i.test(icon) ? icon : ''
}

function storePath() {
  return path.join(app.getPath('userData'), 'programs.json')
}

function iconDir() {
  return path.join(app.getPath('userData'), 'program-icons')
}

function iconPath(id) {
  return path.join(iconDir(), `${id}.png`)
}

// The executable a program stands for. A program added from the Start Menu is kept as the shortcut,
// while the window it opens belongs to the .exe the shortcut points at; reading the shortcut once lets
// the bar match that window to the same tile, so the button and the tile wear one icon. A shortcut
// that cannot be read stands for itself.
const executables = new Map()

function executableFor(target) {
  const file = String(target || '')
  if (!/\.lnk$/i.test(file)) return file
  const key = file.toLowerCase()
  const known = executables.get(key)
  if (known !== undefined) return known
  let resolved = file
  try {
    const link = shell.readShortcutLink(file)
    if (link && link.target) resolved = link.target
  } catch {
    // a shortcut that cannot be read stands for itself
  }
  executables.set(key, resolved)
  return resolved
}

// A mark shipped with the launcher, named after the program's id. Some programs have no icon in
// their executable at all - Git Bash's git-bash.exe is a stub, so Windows hands back its generic
// window - and a tile with a shipped mark never has to ask.
const APP_ICONS = path.join(__dirname, '..', 'assets', 'apps')
const appIcons = new Map()

function bundledIcon(id) {
  if (appIcons.has(id)) return appIcons.get(id)
  let url = ''
  for (const extension of ['.svg', '.png']) {
    const file = path.join(APP_ICONS, `${id}${extension}`)
    if (!fs.existsSync(file)) continue
    const type = extension === '.svg' ? 'image/svg+xml' : 'image/png'
    try {
      url = `data:${type};base64,${fs.readFileSync(file).toString('base64')}`
    } catch {
      url = ''
    }
    break
  }
  appIcons.set(id, url)
  return url
}

// The picker opens where programs actually live, in the Start Menu's Programs folders.
function startFolder() {
  const appData = process.env.APPDATA || ''
  const programData = process.env.ProgramData || 'C:\\ProgramData'
  const folders = [
    appData && path.join(appData, 'Microsoft', 'Windows', 'Start Menu', 'Programs'),
    path.join(programData, 'Microsoft', 'Windows', 'Start Menu', 'Programs'),
  ]
  return folders.filter(Boolean).find((folder) => folder)
}

// User-added programs read A to Z in the store, so a new one lands in its alphabetical place.
function sortPrograms(programs) {
  return programs.sort((a, b) =>
    String(a.name || '').localeCompare(String(b.name || ''), undefined, { sensitivity: 'base', numeric: true }),
  )
}

async function getStore() {
  if (store) return store
  try {
    const parsed = await readJson(storePath(), null)
    const list = Array.isArray(parsed) ? parsed : Array.isArray(parsed && parsed.programs) ? parsed.programs : []
    const programs = list
      .filter(
        (item) =>
          item &&
          typeof item.id === 'string' &&
          typeof item.name === 'string' &&
          typeof item.target === 'string' &&
          item.target.length > 0,
      )
      .map((item) => ({
        id: item.id,
        name: item.name,
        target: item.target,
        icon: cleanIcon(item.icon),
        category: cleanAppCategory(item.category),
      }))
    store = { programs: sortPrograms(programs) }
  } catch {
    store = { programs: [] }
  }
  return store
}

async function saveStore() {
  await writeJson(storePath(), { programs: store.programs })
}

// The icon is taken from the file once and kept as a PNG beside the store, so starting NetStar Shell
// again does not ask Windows for every icon it already has.
async function iconBase64(program) {
  const known = iconCache.get(program.id)
  if (known !== undefined) return known
  let base64 = ''
  try {
    base64 = (await fsp.readFile(iconPath(program.id))).toString('base64')
  } catch {
    // not cached yet
  }
  if (base64) {
    iconCache.set(program.id, base64)
    return base64
  }
  let image = null
  try {
    image = await app.getFileIcon(program.target, { size: 'large' })
  } catch {
    image = null
  }
  if (!image || image.isEmpty()) {
    iconCache.set(program.id, '')
    return ''
  }
  const png = image.toPNG()
  try {
    await fsp.mkdir(iconDir(), { recursive: true })
    await fsp.writeFile(iconPath(program.id), png)
  } catch {
    // the icon still shows for this session
  }
  base64 = png.toString('base64')
  iconCache.set(program.id, base64)
  return base64
}

function sameTarget(a, b) {
  return String(a || '').toLowerCase() === String(b || '').toLowerCase()
}

async function targetExists(target) {
  try {
    await fsp.stat(target)
    return true
  } catch {
    return false
  }
}

// `check` asks whether each program's file is still on this PC. It costs a stat per program, so the
// bar's poll leaves it off and only the launcher's own list asks.
async function list(check = false) {
  const current = await getStore()
  const permanent = permanentApps()
  const programs = []

  // NetStar Shell's own programs first: they ship with the launcher and are started with its Electron,
  // so they have no executable to take an icon from and their tile draws a glyph instead.
  for (const program of netstarPrograms.available()) {
    programs.push({
      id: program.id,
      name: program.name,
      label: program.label,
      target: program.target,
      description: program.description,
      glyph: program.glyph,
      // Play ships a drawn splash of its own; the rest fall back to their glyph.
      icon: program.art || '',
      // A program that names its own plate hue carries it here; the rest are tinted from their name.
      tint: program.tint,
      // A program the Store installs is listed even when its checkout is gone; the launcher draws
      // that tile faded and sends its click to the Store.
      missing: program.missing === true,
      installable: program.installable === true,
      permanent: true,
      shipped: true,
      // A built-in tool opens the disc sheet inside the launcher; it has no program folder.
      builtin: program.builtin || '',
    })
  }

  for (const program of permanent) {
    // A shipped mark is already a data URL, and reading the executable would only add its generic
    // icon to the cache.
    const shipped = bundledIcon(program.id)
    const base64 = shipped ? '' : await iconBase64(program)
    programs.push({
      id: program.id,
      name: program.name,
      target: program.target,
      // The file behind a shortcut, for the bar's match. Nothing is started with it.
      exe: executableFor(program.target),
      icon: shipped || (base64 ? `data:image/png;base64,${base64}` : ''),
      category: cleanAppCategory(PERMANENT_CATEGORY[program.id]),
      permanent: true,
    })
  }
  for (const program of current.programs) {
    // A hand-added copy of a permanent app would otherwise show twice.
    if (permanent.some((entry) => sameTarget(entry.target, program.target))) continue
    const base64 = program.icon ? '' : await iconBase64(program)
    programs.push({
      id: program.id,
      name: program.name,
      target: program.target,
      exe: executableFor(program.target),
      icon: program.icon || (base64 ? `data:image/png;base64,${base64}` : ''),
      category: cleanAppCategory(program.category),
    })
  }

  if (check) {
    await Promise.all(
      programs.map(async (program) => {
        // NetStar Shell's own programs have no file of their own to look for.
        if (!program.shipped) program.missing = !(await targetExists(program.target))
      }),
    )
  }
  return { programs }
}

// A name is optional: typed in by the user, or taken from the file that was picked.
async function add(parent, name, category) {
  const current = await getStore()
  const result = await dialog.showOpenDialog(parent || undefined, {
    title: 'Add a program',
    buttonLabel: 'Add',
    defaultPath: startFolder(),
    properties: ['openFile'],
    filters: PROGRAM_FILTERS,
  })
  if (result.canceled || !result.filePaths.length) {
    return { ok: false, cancelled: true, ...(await list()) }
  }
  const target = result.filePaths[0]
  // The same file twice would be two tiles that launch the same thing.
  const already =
    current.programs.some((program) => sameTarget(program.target, target)) ||
    permanentApps().some((program) => program.target && sameTarget(program.target, target))
  if (already) return { ok: false, error: 'That program is already here.' }
  const chosen = String(name || '').trim()
  const program = {
    id: randomUUID(),
    name: chosen || path.basename(target, path.extname(target)),
    target,
    category: cleanAppCategory(category),
  }
  current.programs.push(program)
  sortPrograms(current.programs)
  await saveStore()
  // Read before the list goes out, so the new tile has its icon without waiting for Windows.
  await iconBase64(program)
  return { ok: true, ...(await list()) }
}

async function clearIconCache(id) {
  iconCache.delete(id)
  try {
    await fsp.rm(iconPath(id), { force: true })
  } catch {
    // a leftover PNG is harmless
  }
}

async function pickTarget(parent) {
  const result = await dialog.showOpenDialog(parent || undefined, {
    title: 'Choose a program',
    buttonLabel: 'Use program',
    defaultPath: startFolder(),
    properties: ['openFile'],
    filters: PROGRAM_FILTERS,
  })
  if (result.canceled || !result.filePaths.length) return { ok: false, cancelled: true }
  return { ok: true, target: result.filePaths[0] }
}

async function update(id, input) {
  if (permanentApps().some((program) => program.id === id) || netstarPrograms.isShipped(id)) {
    return { ok: false, error: 'That app is permanent.' }
  }
  const current = await getStore()
  const program = current.programs.find((item) => item.id === id)
  if (!program) return { ok: false, error: 'That program is not here.' }

  const rawTarget = String((input && input.target) || '').trim().replace(/^"(.*)"$/, '$1')
  if (!rawTarget) return { ok: false, error: 'Choose a program file.' }
  const targetChanged = !sameTarget(program.target, rawTarget)
  if (targetChanged) {
    let info
    try {
      info = await fsp.stat(rawTarget)
    } catch {
      return { ok: false, error: 'That program could not be found.' }
    }
    if (!info.isFile()) return { ok: false, error: 'Choose a program file, not a folder.' }
    program.target = path.resolve(rawTarget)
  }

  const chosen = String((input && input.name) || '').trim()
  program.name = chosen || path.basename(program.target, path.extname(program.target))
  if (input && Object.prototype.hasOwnProperty.call(input, 'category')) {
    program.category = cleanAppCategory(input.category)
  }
  if (input && Object.prototype.hasOwnProperty.call(input, 'icon')) program.icon = cleanIcon(input.icon)
  if (targetChanged || (input && Object.prototype.hasOwnProperty.call(input, 'icon'))) {
    await clearIconCache(id)
  }
  sortPrograms(current.programs)
  await saveStore()
  // Read a fresh icon now when the program falls back to its file icon, so the tile updates at once.
  if (!program.icon) await iconBase64(program)
  return { ok: true, ...(await list()) }
}

async function remove(id) {
  if (permanentApps().some((program) => program.id === id) || netstarPrograms.isShipped(id)) {
    return { ok: false, error: 'That app is permanent.' }
  }
  const current = await getStore()
  const remaining = current.programs.filter((item) => item.id !== id)
  if (remaining.length === current.programs.length) return { ok: false, error: 'That program is not here.' }
  current.programs = remaining
  await saveStore()
  await clearIconCache(id)
  return { ok: true, ...(await list()) }
}

async function launch(id) {
  const key = String(id)
  if (key.startsWith('extension:')) return extensions.launch(key.slice('extension:'.length))
  if (netstarPrograms.isShipped(key)) return netstarPrograms.launch(key)

  const current = await getStore()
  const program = [...permanentApps(), ...current.programs].find((item) => item.id === id)
  if (!program) return { ok: false, error: 'Program not found' }
  // openPath starts .exe directly and follows a .lnk; the helper then maximizes its window.
  return launchMaximized(program.target)
}

// A shipped program that can start without its window, which is how the wallpaper comes up with
  // the launcher. Custom programs have no such switch, so they are only ever started by their tile.
  function startBackground(id) {
    if (netstarPrograms.isShipped(id)) return netstarPrograms.launchBackground(id)
    return { ok: false, error: 'That program has no background mode.' }
  }

module.exports = { list, add, update, pickTarget, remove, launch, startBackground }
