'use strict'

const path = require('node:path')
const fsp = require('node:fs/promises')
const { execFile, execFileSync, spawn } = require('node:child_process')
const {
  app,
  BrowserWindow,
  clipboard,
  dialog,
  globalShortcut,
  ipcMain,
  Menu,
  nativeImage,
  powerMonitor,
  protocol,
  screen,
  shell,
  Tray,
} = require('electron')

// Keep the profile folder from before the rename, so existing settings and user data keep working.
app.setPath('userData', path.join(app.getPath('appData'), 'netstar-shell'))

// The taskbar watchdog is this same program started with an argument, before any window exists. It
// waits for the launcher process and puts Explorer's taskbar back if the launcher is killed or
// crashes. A killed launcher runs no exit handler of its own, so the watchdog stops the launcher's
// Electron programs too, once it has put the taskbar back. runWatchdog ends the process itself.
if (process.argv.includes('--taskbar-watchdog')) {
  require('./taskbar').runWatchdog(process.argv, () => require('./netstar-programs').stopPrograms())
}

const profileStore = require('./profiles')
const profileSaves = require('./profile-saves')

// The base folder holds the shared files and every profile folder. Each run moves Electron's
// userData into the active profile before any store is read, so every store follows the profile
// without knowing that profiles exist. A startup pick needs the window system, so a pick relaunches
// the launcher with --profile-chosen into the profile it chose.
const PROFILE_BASE = app.getPath('userData')
const profileStart = profileStore.prepare(PROFILE_BASE, process.argv)
const PROFILE_ID = profileStart.active.id
app.setPath('userData', profileStart.dataDir)

const apiKeys = require('./api-keys')
const autostart = require('./autostart')
const buildInfo = require('./build-info')
const log = require('./log')
const fmhyLive = require('./fmhy-live')
const recents = require('./recents')
const screenChoice = require('./screen-choice')
const update = require('./update')
const { readJson, writeJson } = require('./store-file')

log.install()
const appList = require('./apps')
const bar = require('./bar')
const status = require('./status')
const systemStats = require('./system-stats')
const confirm = require('./confirm')
const desktopClick = require('./desktop-click')
const controller = require('./controller')
const foreground = require('./foreground')
const cursor = require('./cursor')
const fullscreen = require('./fullscreen')
const gaming = require('./gaming')
const games = require('./games')
const gamingPaths = require('./gaming-paths')
const gamepad = require('./gamepad')
const padFeed = require('./pad-feed')
const padGuard = require('./pad-guard')
const keyboard = require('./keyboard')
const launcherPlace = require('./launcher-place')
const media = require('./media')
const player = require('./player')
const leds = require('./leds')
const triggers = require('./triggers')
const wifi = require('./wifi')
const bluetooth = require('./bluetooth')
const audio = require('./audio')
const display = require('./display')
const power = require('./power')
const pointer = require('./pointer')
const preferences = require('./settings')
const programs = require('./programs')
const emulation = require('./emulation')
const discLoader = require('./disc-loader')
const discBuilder = require('./disc-builder')
const files = require('./files')
const launching = require('./launch-maximized')
const parental = require('./parental')
const adultProxy = require('./adult-proxy')
const netstarRemote = require('./netstar-remote')
const phoneLibrary = require('./phone-library')
const progman = require('./progman')
const taskbar = require('./taskbar')
const siteIcons = require('./site-icons')
const toast = require('./toast')

// Site logos are served to the launcher page from the profile's site-icons folder through a local
// route, so the sites payload carries short URLs instead of megabytes of base64.
protocol.registerSchemesAsPrivileged([
  { scheme: siteIcons.scheme, privileges: { standard: true, secure: true, supportFetchAPI: true } },
])

// The charge levels a controller's own battery is called out at, and the level each pad was last
// told about, so one drop raises one toast and not one every half minute.
const PAD_CHARGE_LEVELS = [15, 10, 5]
const padChargeSaid = new Map()
let padChargeTimer = null

// The strip in the launcher's corner is a quiet note; a pad at 15, 10 or 5 percent deserves a word.
// SDL reports the charge, and a pad on the cable, charging or full starts the levels over, as does a
// pad that leaves. A pad whose state SDL does not name still counts, since the percentage is what
// matters here.
function watchPadCharge() {
  let pads = []
  try {
    pads = gamepad.batteries()
  } catch {
    return
  }
  const here = new Set()
  for (const pad of pads) {
    here.add(pad.name)
    const percent = pad.percent
    if (percent === null || percent === undefined) continue
    if (pad.state === 'charging' || pad.state === 'full' || pad.state === 'wired') {
      padChargeSaid.delete(pad.name)
      continue
    }
    const level = PAD_CHARGE_LEVELS.find((limit) => percent <= limit)
    if (!level) {
      padChargeSaid.delete(pad.name)
      continue
    }
    const said = padChargeSaid.get(pad.name)
    if (said !== undefined && level >= said) continue
    padChargeSaid.set(pad.name, level)
    toast.show({
      title: 'Controller battery low',
      text: `${pad.name}: ${Math.round(percent)}% left.`,
      icon: 'battery_alert',
    })
  }
  for (const name of [...padChargeSaid.keys()]) if (!here.has(name)) padChargeSaid.delete(name)
}
const sfx = require('./sfx')
const ui = require('./ui')
const windowList = require('./windows')
const menu = require('./menu')
const netstarPrograms = require('./netstar-programs')
const nowPlaying = require('./now-playing')
const extensions = require('./extensions')
const { wiring } = require('../vendor/netstar-core')
const winkey = require('./winkey')

// The bar's page makes NetStar Launcher's cues, and none of them follows a click of the user's, so the
// autoplay policy would hold the first ones back and leave the start-up chime silent.
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required')

const WINDOWED = process.argv.includes('--windowed')
// The installer asks a running launcher to stand down before it replaces its files.
const QUIT_REQUESTED = process.argv.includes('--quit')
const TOGGLE_SHORTCUT = 'CommandOrControl+Alt+Space'
const KEYBOARD_SHORTCUT = 'CommandOrControl+Alt+K'
// The guide card is the pad's own menu, and a desk has no guide key, so it gets one here.
const GUIDE_SHORTCUT = 'CommandOrControl+Alt+G'
const STATUS_SHORTCUTS = {
  audio: 'CommandOrControl+Alt+Shift+V',
  wifi: 'CommandOrControl+Alt+Shift+W',
  bluetooth: 'CommandOrControl+Alt+Shift+B',
}

const preload = path.join(__dirname, 'preload.js')
const page = (...parts) => path.join(__dirname, '..', 'src', ...parts)
const asset = (...parts) => path.join(app.getAppPath(), 'assets', ...parts)

let overlayWin = null
let pickerWin = null
// Whether the system-wide pointer has been handed back during this quit.
let pointerRestored = false
// A settings request that arrives while the launcher page is still loading is replayed once the
// page is ready; sending it earlier would be lost and leave the launcher showing its grid.
let pendingSettings = null
// A disc sheet request that arrives while the page is still loading, for the same reason.
let pendingDisc = null
let tray = null
let quitting = false
// Set while Windows is ending the session: nothing in here may delay a sign-out.
let sessionEnding = false
// Read from the saved preferences: whether the menus offer a way out of NetStar Launcher at all.
let kioskMode = false
// Read from the saved preferences: whether the controller picks the launcher's view.
let viewStyle = 'auto'
// The theme the phone draws with: the accent, the palette and the typeface the launcher has now. It
// lives out here so the phone's theme file can answer at any time, not only inside one function.
let phoneTheme = { accent: '#38bdf8', palette: '', font: 'gaming' }

function phoneThemeOf(saved) {
  const prefs = saved || {}
  return {
    accent: prefs.accent || '#38bdf8',
    palette: prefs.palette || '',
    font: prefs.uiFont || 'gaming',
  }
}
// A quit asked for by the installer's handshake (--quit) is not the user's Exit item. An upgrade or a
// reinstall has to replace these files whether or not kiosk mode is holding the shell up, so this flag
// lets that one request past the refusal in before-quit. Nothing else sets it: the Exit item and every
// other way out still meet kiosk mode's hold.
let quitRequested = false
// A pad owner reads the controller itself: every emulator NetStar Launcher knows how to wire. While one is
// open the virtual pad is unplugged and the pointer mapping stands aside, so the owner sees one real
// controller and answers to it instead of to a second, virtual one.
const EMULATOR_EXES = new Set(
  wiring.EMULATORS.flatMap((emulator) =>
    (emulator.exeNames || []).map((name) => String(name).toLowerCase()),
  ),
)

/**
 * The window a game is in right now — an emulator or a guarded title that owns the pad and is in
 * front — or null. The popup menu offers to leave it; NetStar Launcher is never that window.
 */
async function gameInFront() {
  try {
    const current = await windowList.windows()
    const front = String(fullscreen.foregroundWindow())
    const target = current.items.find(
      (item) =>
        String(item.hwnd) === front && (isPadOwner(item) || padGuard.matches(item)),
    )
    if (target === undefined || Number(target.pid) === process.pid) return null
    return target
  } catch {
    return null
  }
}

function isPadOwner(item) {
  return EMULATOR_EXES.has(path.win32.basename(String(item.exe || '').toLowerCase()))
}

// RetroArch reads NetStar Launcher's virtual Xbox pad — its config is wired to XInput, which sees nothing
// else here — so its window must not take that pad away. Every other emulator opens the real
// controller itself, and for those the bridge still stands down.
function readsVirtualPad(item) {
  return path.win32.basename(String(item.exe || '').toLowerCase()) === 'retroarch.exe'
}
let desktopWatch = null
let desktopProbeBusy = false
let shellActive = false
// Whether the launcher's Settings sheet is up, which hands the controller's d-pad to the page.
let settingsShown = false
// The launcher's own style is its setting's: the list and the grid fill the display, and the menu
// is the Windows 7 Start menu's panel above the bar. The style decides the window's bounds.
let overlayStyle = 'menu'
// The PIN card takes the pad too, and it is opened from the Adult chip as well as the sheet.
let pinShown = false
// A hide waits for the launcher's 260ms slide-out before the window actually goes away.
let hideTimer = null

function launcherOpen() {
  return Boolean(overlayWin && !overlayWin.isDestroyed() && overlayWin.isVisible())
}

status.setOnChange((kind) => {
  bar.setStatusActive(kind)
  bar.setStatusPaused(Boolean(kind) || launcherOpen())
})

function logRenderer(win, tag) {
  if (!WINDOWED) return
  win.webContents.on('console-message', (...args) => {
    const first = args[0]
    const message = first && typeof first === 'object' && 'message' in first ? first.message : args[2]
    if (message) console.log(`[${tag}] ${message}`)
  })
}

// Windows' own taskbar is hidden while NetStar Launcher runs and taskbar.js widens the work area to the whole
// display, so the launcher covers the display: no strip of desktop shows below it while the bar is
// away. The page keeps its own elements clear of the bar, which floats over the bottom edge.
function overlayBounds() {
  const display = screenChoice.display()
  if (!WINDOWED) {
    const area = display.bounds
    return { x: area.x, y: area.y, width: area.width, height: area.height }
  }
  const area = display.workArea
  const margin = ui.px(80)
  return {
    x: area.x + margin,
    y: area.y + ui.px(40),
    width: Math.max(320, Math.min(1220 * ui.metrics().scale, area.width - margin * 2)),
    height: Math.max(240, Math.min(660 * ui.metrics().scale, area.height - ui.px(200))),
  }
}

// The menu view is the Windows 7 Start menu's own panel: a narrow rectangle taller than it is wide,
// standing at the bottom left with its foot on the bar. Its height is 570px at 96 DPI, scaled with
// the room it has, and its width keeps the rail's five plates on one row.
function menuBounds() {
  const area = screenChoice.bounds()
  const strip = bar.height()
  const height = Math.max(240, Math.min(ui.px(570), area.height - strip - ui.px(24)))
  const width = Math.round(height * (460 / 570))
  return {
    x: area.x + ui.px(12),
    y: area.y + area.height - strip - height,
    width,
    height,
  }
}

// What the launcher draws. A forced view wins: the launcher stays in the one picked, whatever is
// plugged in. Automatic hands the choice to the controller: a pad brings the console screen, and no
// pad brings the desktop.
function styleChoice() {
  if (viewStyle !== 'auto') return viewStyle
  return gamepad.status().attached ? 'consoleui' : 'menu'
}

// The controller decides which view can be drawn, so the launcher is placed again whenever that
// answer changes: a pad plugged in brings the console screen.
function syncStyle() {
  const next = styleChoice()
  if (next === overlayStyle) return
  overlayStyle = next
  layout()
  applyStyle(next)
  // The launcher's page draws the view it is told about, and the pad can change that answer after the
  // page has read its settings: it is told again here.
  preferences
    .get()
    .then((saved) => broadcastPrefs(saved))
    .catch(() => {})
}

// The chosen style decides the bar's strip and what a window does with it. Desktop is the Windows 7
// menu: the bar draws at its shorter height and holds that strip in place, so the panel always has a
// taskbar under it; what is clicked opens as Windows would, and a window restored by hand is left
// where it was. The console view keeps the full strip, brings what it starts up full screen, and puts
// a window restored by hand back up. Every place that knows the style goes through here, so the bar,
// the launches and the watch cannot drift apart.
function applyStyle(style) {
  const menu = style === 'menu'
  bar.setCompact(menu)
  bar.setReserved(menu)
  launching.setPlain(menu)
  if (menu) windowList.stopWatch()
  else windowList.startWatch()
}

function layout() {
  if (WINDOWED || !overlayWin || overlayWin.isDestroyed()) return
  // The settings sheet and the PIN card are laid out for a whole screen, so either takes the window
  // back to the display while it is up and gives it back after. The disc sheet fits the window it
  // is already in, so opening Disc Loader or Disc Builder never resizes the launcher window.
  if (settingsShown || pinShown) {
    const area = screenChoice.bounds()
    overlayWin.setBounds({ x: area.x, y: area.y, width: area.width, height: area.height })
    return
  }
  overlayWin.setBounds(overlayStyle === 'menu' ? menuBounds() : overlayBounds())
}

// NetStar Launcher is a tray app that keeps a launcher in front on request. The launcher is a
// fullscreen window, so while it is open it covers the desktop icons and whatever was
// behind it; picking a tile or toggling it puts it away again and your app comes back.
// The launcher's own file manager: a window of its own over the display, opened from the header's
// Files key. It is made once and kept, so the folder it was left in is the folder it comes back in.
let filesWin = null

function createFilesWindow() {
  filesWin = new BrowserWindow({
    ...overlayBounds(),
    show: false,
    frame: false,
    // A thick frame leaves an invisible resize border a few pixels outside the bounds, which would
    // reach over the bar's edge.
    thickFrame: false,
    skipTaskbar: true,
    // Like the launcher: the desktop shows through the theme's scrim, and the page draws the picture
    // and the blur the settings may add.
    transparent: true,
    backgroundColor: '#00000000',
    alwaysOnTop: !WINDOWED,
    resizable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    title: 'Files',
    webPreferences: {
      preload,
      contextIsolation: true,
      nodeIntegration: false,
      // The page is loaded while the window is still hidden, so the first open has its list ready.
      backgroundThrottling: false,
    },
  })
  logRenderer(filesWin, 'files')
  filesWin.loadFile(page('files', 'index.html'))
  filesWin.on('closed', () => {
    filesWin = null
  })
}

function showFiles() {
  hideOverlay()
  if (!filesWin || filesWin.isDestroyed()) {
    createFilesWindow()
    // Shown once its first frame is there, so no empty window flashes up.
    filesWin.once('ready-to-show', () => {
      if (!filesWin || filesWin.isDestroyed()) return
      filesWin.show()
      filesWin.focus()
    })
    return
  }
  filesWin.show()
  filesWin.focus()
}

function createOverlay() {
  overlayWin = new BrowserWindow({
    ...overlayBounds(),
    show: false,
    frame: false,
    // A thick frame leaves an invisible resize border a few pixels outside the bounds,
    // which would reach over the taskbar's edge.
    thickFrame: false,
    skipTaskbar: true,
    // The desktop shows through the launcher: nothing opaque is drawn behind the tiles.
    transparent: true,
    backgroundColor: '#00000000',
    alwaysOnTop: !WINDOWED,
    resizable: WINDOWED,
    movable: WINDOWED,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    // The launcher is loaded while the window is still hidden; without this Chromium throttles the
    // page it cannot see, so the first open waits for work that was held back.
    webPreferences: { preload, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false },
  })
  logRenderer(overlayWin, 'overlay')
  overlayWin.loadFile(page('desktop', 'index.html'))
  // The launcher window is made once and shown on request. The page is told every time it opens
  // (showOverlay sends this) so its lists can be brought up to date, and so it can slide back in
  // from the left instead of appearing instantly. If it was shown before the page finished
  // loading, the first load sends the same message.
  overlayWin.webContents.on('did-finish-load', () => {
    if (!overlayWin || overlayWin.isDestroyed() || !overlayWin.isVisible()) return
    overlayWin.webContents.send('shell:shown')
    if (pendingSettings) {
      const { section, origin } = pendingSettings
      pendingSettings = null
      overlayWin.webContents.send('shell:open-settings', section, origin)
    }
    if (pendingDisc) {
      const tool = pendingDisc
      pendingDisc = null
      overlayWin.webContents.send('shell:open-disc', tool)
    }
  })
  // The settings view is part of the launcher page, so a hide puts the menu away with it.
  overlayWin.on('hide', () => {
    if (overlayWin && !overlayWin.isDestroyed()) overlayWin.webContents.send('shell:hidden')
    bar.setStatusPaused(status.isOpen())
  })
  // The bar rides over the grid, so it follows this window: whichever way the launcher is opened,
  // hidden or closed, the bar is told the state that is true afterwards, and it cannot be left
  // thinking the grid is still up.
  const syncLauncher = () => {
    // Applied before the launcher's own show, so the bar's strip and what a window does are right
    // when the view appears.
    applyStyle(overlayStyle)
    bar.setLauncherOpen(launcherOpen())
  }
  overlayWin.on('show', syncLauncher)
  overlayWin.on('hide', syncLauncher)
  overlayWin.on('closed', syncLauncher)
  // Closing the window only puts the launcher away: the tray icon keeps NetStar Launcher running. A Windows
  // logoff or shutdown is the exception — there the window is allowed to go, so nothing is left
  // animating a launcher during a session that is already ending.
  overlayWin.on('close', (event) => {
    if (quitting || sessionEnding) return
    event.preventDefault()
    hideOverlay()
  })
  overlayWin.on('closed', () => {
    if (hideTimer) {
      clearTimeout(hideTimer)
      hideTimer = null
    }
    overlayWin = null
  })
}

function showOverlay() {
  status.close()
  if (!overlayWin || overlayWin.isDestroyed()) createOverlay()
  const wasVisible = overlayWin.isVisible()
  const wasClosing = Boolean(hideTimer)
  // Opening while a hide is still sliding out reverses it instead of leaving the launcher off
  // screen with a pending hide.
  if (hideTimer) {
    clearTimeout(hideTimer)
    hideTimer = null
  }
  // A pad plugged in or taken out since the last open changes which view can be drawn.
  syncStyle()
  // The work area may have changed while the launcher was away.
  layout()
  overlayWin.show()
  overlayWin.focus()
  // Chromium's focus() does not hand a window the Windows foreground, and the pad opens the
  // launcher without a click: the on-screen keyboard types with SendInput, which goes to the window
  // Windows has in front, so the launcher asks for it here.
  foreground.bring(overlayWin.getNativeWindowHandle().readBigUInt64LE(0))
  bar.setStatusPaused(true)
  // A second Show while it is already up changes nothing; only a fresh open or a reversed close
  // replays the entrance.
  if ((!wasVisible || wasClosing) && !overlayWin.webContents.isLoading()) {
    overlayWin.webContents.send('shell:shown')
  }
}

// The tray's Settings item, and the bar's full-settings action, open the launcher with a section
// already up. The origin decides what Back does there.
function showSettings(section, origin = 'launcher') {
  const request = { section: String(section || ''), origin: String(origin || 'launcher') }
  showOverlay()
  if (!overlayWin || overlayWin.isDestroyed()) return
  if (overlayWin.webContents.isLoading()) {
    pendingSettings = request
    return
  }
  pendingSettings = null
  overlayWin.webContents.send('shell:open-settings', request.section, request.origin)
}

// The Disc Loader and Disc Builder tiles open the same kind of sheet as Settings, inside the launcher
// window: 'loader' draws the discs in the drives, 'builder' draws the build form.
function showDisc(tool) {
  const name = tool === 'builder' ? 'builder' : 'loader'
  showOverlay()
  if (!overlayWin || overlayWin.isDestroyed()) return
  if (overlayWin.webContents.isLoading()) {
    pendingDisc = name
    return
  }
  pendingDisc = null
  overlayWin.webContents.send('shell:open-disc', name)
}

async function openStatusPanel(kind) {
  if (launcherOpen()) hideOverlay()
  status.toggle(String(kind))
}

async function showStatusMenu(kind, point, event) {
  const win = BrowserWindow.fromWebContents(event.sender)
  if (!win || win.isDestroyed()) return { ok: false }
  const template = []
  if (kind === 'audio') {
    const level = audio.level(0)
    if (level && level.ok) {
      template.push({
        label: level.mute ? 'Unmute' : 'Mute',
        click: () => audio.setMute(0, !level.mute),
      })
    }
  } else if (kind === 'wifi') {
    const current = await wifi.status(true).catch(() => null)
    if (current && current.available) {
      template.push({
        label: current.radioOn ? 'Turn Wi-Fi off' : 'Turn Wi-Fi on',
        click: () => wifi.setRadio(!current.radioOn),
      })
    }
  } else if (kind === 'bluetooth') {
    const current = await bluetooth.status(true).catch(() => null)
    if (current && current.available) {
      template.push({
        label: current.on ? 'Turn Bluetooth off' : 'Turn Bluetooth on',
        click: () => bluetooth.setRadio(!current.on),
      })
    }
  }
  if (template.length) template.push({ type: 'separator' })
  template.push(
    {
      label: 'Open quick controls',
      click: () => {
        if (launcherOpen()) hideOverlay()
        status.open(kind)
      },
    },
    {
      label: 'Open full settings',
      click: () => {
        status.close()
        showSettings(kind, 'bar')
      },
    },
  )
  // Left to itself a native menu opens at the pointer; it is given the control's place on screen
  // instead, so it opens where the button the user right-clicked is rather than wherever the
  // pointer is read from.
  const at =
    point && Number.isFinite(point.x) && Number.isFinite(point.y)
      ? { x: Math.round(point.x), y: Math.round(point.y) }
      : {}
  Menu.buildFromTemplate(template).popup({ window: win, ...at })
  return { ok: true }
}

function hideOverlay() {
  // The Adult shelf is open only while the launcher is in use: the PIN opens it, and putting the
  // launcher away locks it again, so it cannot be left open for whoever comes next.
  parental.lock()
  settingsShown = false
  pinShown = false
  if (!overlayWin || overlayWin.isDestroyed() || !overlayWin.isVisible()) return
  // One slide-out at a time; a second Hide while it is already leaving is a no-op.
  if (hideTimer) return
  if (overlayWin.webContents.isLoading()) {
    overlayWin.hide()
    return
  }
  overlayWin.webContents.send('shell:closing')
  // 260ms is the panel's own exit; the extra frame keeps the window around for the last frame.
  hideTimer = setTimeout(() => {
    hideTimer = null
    if (overlayWin && !overlayWin.isDestroyed()) overlayWin.hide()
  }, 300)
}

function toggleOverlay() {
  if (launcherOpen()) {
    hideOverlay()
    return
  }
  showOverlay()
}

// The guide card is the pad's own menu over whatever is playing. On a desk there is no guide key,
// so the tray and a shortcut open the same card, and the pad's guide button is handed this as well.
async function guideCard() {
  await menu.toggle()
}

function destroyTray() {
  if (!tray) return
  tray.destroy()
  tray = null
}

// The tray menu is rebuilt rather than made once, so kiosk mode can take its Quit item away while the
// tray is already on screen.
function applyTrayMenu() {
  if (!tray) return
  const template = [
    { label: 'Show launcher', click: showOverlay },
    { label: 'Hide launcher', click: hideOverlay },
    { label: 'Guide card', click: () => guideCard().catch(() => {}) },
    { label: 'Settings…', click: () => showSettings('wifi', 'tray') },
  ]
  if (!kioskMode) template.push({ type: 'separator' }, { label: 'Quit Launcher', click: () => app.quit() })
  tray.setContextMenu(Menu.buildFromTemplate(template))
}

function createTray() {
  if (tray) return
  tray = new Tray(asset('tray.png'))
  tray.setToolTip(`Launcher (${TOGGLE_SHORTCUT}), guide card (${GUIDE_SHORTCUT})`)
  applyTrayMenu()
  tray.on('click', toggleOverlay)
}

// NetStar Launcher's own taskbar, tray host and Windows-key hook are what make it feel like a shell. They come
// up when the app starts and stay for the session, and Explorer keeps running underneath the whole
// time: nothing here changes what Windows starts or any registry value.
function clearDesktopWatch() {
  if (!desktopWatch) return
  clearInterval(desktopWatch)
  desktopWatch = null
  desktopProbeBusy = false
}

async function activateShell() {
  if (WINDOWED || shellActive) return
  destroyTray()
  status.close()
  hideOverlay()
  await taskbar.takeOver()
  // The session may have ended while the watchdog handshake was in flight.
  if (taskbarReleased) {
    taskbar.release()
    return
  }
  // Wallpaper Engine looks for Explorer's Progman/WorkerW desktop, so while Explorer is missing — it
  // crashed, or someone closed it — the same window tree is stood up here and torn down again the
  // moment Explorer is back. With Explorer alive its own desktop is left alone.
  const desktopHost = progman.start()
  if (desktopHost.ok) console.log('Desktop: Progman/WorkerW host ready')
  else if (desktopHost.error) console.warn(`Desktop: ${desktopHost.error}`)
  // Explorer can be stopped and started while NetStar Launcher is running. The check is free while it is up:
  // if Explorer's Progman is present there is nothing to do, and the process query only runs while
  // the stand-in host is up or Explorer is in transition.
  clearDesktopWatch()
  desktopWatch = setInterval(() => {
    if (desktopProbeBusy) return
    if (!progman.running() && progman.shellPresent()) return
    desktopProbeBusy = true
    execFile('tasklist', ['/FI', 'IMAGENAME eq explorer.exe', '/NH'], { windowsHide: true }, (error, stdout) => {
      desktopProbeBusy = false
      // The bar may have gone while this query was running.
      if (!shellActive) return
      const explorer = !error && /explorer\.exe/i.test(String(stdout || ''))
      if (explorer) {
        if (!progman.running()) return
        progman.stop()
        console.log('Desktop: Explorer returned; fake host stopped')
        return
      }
      if (progman.running()) return
      const started = progman.start()
      if (started.ok) console.log('Desktop: Progman/WorkerW host ready')
    })
  }, 2000)
  bar.start()
  // The Windows key opens NetStar Launcher instead of Windows' Start menu; Win+<key> still works.
  winkey.start(toggleOverlay)
  // The desktop's own right-click menu lands in the top left corner while NetStar Launcher's bar keeps the
  // taskbar window hidden, so the desktop does not offer one.
  desktopClick.start()
  shellActive = true
  console.log('Shell: switched to NetStar Launcher')
}

function spawnDetached(file, args) {
  const child = spawn(file, args, { detached: true, stdio: 'ignore' })
  child.unref()
}

function explorerRunning() {
  return new Promise((resolve) => {
    execFile('tasklist', ['/FI', 'IMAGENAME eq explorer.exe', '/NH'], { windowsHide: true }, (error, stdout) => {
      resolve(!error && /explorer\.exe/i.test(String(stdout || '')))
    })
  })
}

// If Explorer has gone while the bar was up, quitting would leave the session with no taskbar and no
// desktop, so it is started again on the way out. The check has to be synchronous: will-quit cannot
// wait, and a second explorer.exe while Explorer is already up would open a folder window instead.
// Windows' own bar is auto-hidden while NetStar Launcher runs, and Explorer keeps that setting: a logoff or
// shutdown that never reaches will-quit would leave the Windows taskbar hidden for the next sign-in.
// It is put back as soon as the session is known to be ending, and again on the way out. Both callers
// can run, so this is safe to call twice.
let taskbarReleased = false
function releaseTaskbar() {
  if (taskbarReleased) return
  taskbarReleased = true
  // The fake desktop goes away with the shell, before Windows' own taskbar is restored.
  progman.stop()
  // Windows' bar comes back the way the user had it.
  taskbar.release()
}

function handDesktopBack() {
  try {
    const listed = execFileSync('tasklist', ['/FI', 'IMAGENAME eq explorer.exe', '/NH'], {
      windowsHide: true,
      timeout: 1500,
    })
    if (/explorer\.exe/i.test(String(listed || ''))) return
    spawnDetached('explorer.exe', [])
    console.log('Shell: Explorer started so the desktop is not left empty')
  } catch {
    // No answer means no assumption: a stray window is worse than a taskbar that returns at the next
    // sign-in.
  }
}

// Explorer is the shell and stays it: NetStar Launcher only draws its own bar over the desktop. A start that
// leaves no bar goes back to the plain desktop instead of a screen with nothing on it.
async function desktopFallback(reason) {
  console.warn(`Bar: ${reason}; leaving Explorer's desktop in charge`)
  if (WINDOWED) return
  if (await explorerRunning()) return
  spawnDetached('explorer.exe', [])
}

function startShell() {
  activateShell().catch((error) => {
    desktopFallback(String((error && error.message) || error) || 'the shell did not start').catch(() => {})
  })
  // A bar that never appears is the one failure worth reporting, and Explorer's desktop is left alone.
  setTimeout(() => {
    if (!bar.running()) desktopFallback('the bar did not come up').catch(() => {})
  }, 8000)
}

// A custom image is resized once and stored as a data URL, so the launcher never needs access
// to a path outside the app and a missing file cannot leave a tile or button blank.
async function pickImage(title, buttonLabel, maxSize, options) {
  const settings = options || {}
  const parent = overlayWin && !overlayWin.isDestroyed() ? overlayWin : undefined
  const result = await dialog.showOpenDialog(parent, {
    title,
    buttonLabel,
    properties: ['openFile'],
    filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'ico'] }],
  })
  if (result.canceled || !result.filePaths.length) return { ok: false, cancelled: true }
  const file = result.filePaths[0]
  const image = nativeImage.createFromPath(file)
  if (!image || image.isEmpty()) return { ok: false, error: 'That image could not be read.' }
  const size = image.getSize()
  const scale = Math.min(1, maxSize / Math.max(size.width, size.height, 1))
  const resized =
    scale < 1
      ? image.resize({ width: Math.max(1, Math.round(size.width * scale)), height: Math.max(1, Math.round(size.height * scale)) })
      : image
  // A full-screen backdrop is stored as JPEG so a photograph fits in the store; icons stay PNG so
  // their edges and transparency survive.
  const dataUrl = settings.jpegQuality
    ? `data:image/jpeg;base64,${resized.toJPEG(settings.jpegQuality).toString('base64')}`
    : resized.toDataURL()
  if (!dataUrl || dataUrl.length > (settings.maxChars || 400000)) {
    return { ok: false, error: 'That image is too large. Pick a smaller picture.' }
  }
  return { ok: true, dataUrl, name: path.basename(file) }
}

function pickStartIcon() {
  return pickImage('Choose a Launcher button image', 'Use image', 128)
}

function pickIcon() {
  return pickImage('Choose an icon', 'Use icon', 256)
}

function pickBackdrop() {
  return pickImage('Choose a backdrop picture', 'Use picture', 1920, { jpegQuality: 80, maxChars: 1500000 })
}

// Ending the session: these are Windows' own commands, run only after the confirmation below. NetStar Launcher
// is not started by Windows, so nothing here comes back until the user opens it again.
const POWER_COMMANDS = {
  signout: { verb: 'Sign out', args: ['/l'] },
  restart: { verb: 'Restart', args: ['/r', '/t', '0'] },
  shutdown: { verb: 'Shut down', args: ['/s', '/t', '0'] },
}

// The window a confirmation belongs to: the launcher when it is open, the bar otherwise. A dialog
// with no parent can end up behind NetStar Launcher's own always-on-top windows, which looks like a frozen
// shell and no way to end the session.
function dialogParent() {
  const shown = BrowserWindow.getAllWindows().filter((win) => !win.isDestroyed() && win.isVisible())
  return shown.find((win) => win === overlayWin) || shown[0]
}

// Ending the session asks first, but never with showMessageBoxSync: that blocks the main process, so
// a dialog that is not visible leaves NetStar Launcher unresponsive and the sign-out never happens.
async function confirmPowerAction(action) {
  const command = POWER_COMMANDS[action]
  if (!command) return { ok: false, error: `Unknown action: ${action}` }
  const question = {
    type: 'warning',
    buttons: ['Cancel', command.verb],
    defaultId: 0,
    cancelId: 0,
    title: 'Launcher',
    message: `${command.verb} this PC now?`,
    detail: 'Open apps will lose unsaved work.',
  }
  const parent = dialogParent()
  // The parent window can go while the question is up — a logoff, or the launcher closed from
  // elsewhere — and showMessageBox then rejects. Nothing has been run at that point, so this is a
  // cancelled action rather than an error the renderer has to handle.
  let choice
  try {
    choice = parent
      ? await dialog.showMessageBox(parent, question)
      : await dialog.showMessageBox(question)
  } catch {
    return { ok: false, cancelled: true }
  }
  if (choice.response !== 1) return { ok: false, cancelled: true }
  spawnDetached('shutdown.exe', command.args)
  return { ok: true }
}

function systemAction(action) {
  switch (action) {
    case 'lock':
      spawnDetached('rundll32.exe', ['user32.dll,LockWorkStation'])
      return { ok: true }
    case 'sleep':
      spawnDetached('rundll32.exe', ['powrprof.dll,SetSuspendState', '0,1,0'])
      return { ok: true }
    case 'signout':
    case 'restart':
    case 'shutdown':
      return confirmPowerAction(action)
    case 'exit':
      // Quitting is safe either way: Explorer is the shell, and the bar hands the taskbar back on its
      // way out (see will-quit). Kiosk mode is the exception, and the refusal is here as well as in the
      // menu so an old menu cannot get round it.
      if (kioskMode) return { ok: false, error: 'Kiosk mode keeps the launcher running.' }
      setTimeout(() => app.quit(), 0)
      return { ok: true }
    case 'restart-shell':
      // A recovery hatch that does not end the session: the launcher comes back and the taskbar is
      // released and taken again by the normal quit/start path.
      setTimeout(() => {
        app.relaunch()
        app.quit()
      }, 0)
      return { ok: true }
    default:
      return { ok: false, error: `Unknown action: ${action}` }
  }
}

// The accent lives in one store but is drawn by several windows: the launcher, the bar and the
// keyboard. A change is sent to all of them so nothing is left on the previous accent.
function broadcastPrefs(saved) {
  // A window is told the view that is drawn, not the one in the file: without a controller only the
  // Start menu's panel can be used.
  const shown = saved ? { ...saved, menuStyle: styleChoice() } : saved
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send('shell:prefs-changed', shown)
  }
}

function cursorOptions(prefs) {
  return {
    size: prefs && prefs.pointerSize,
    motion: prefs && prefs.pointerMotion,
    shapes: prefs && prefs.pointerShapes,
  }
}

// Only the launcher's own stores travel in a profile. api.json is deliberately left out: a backup
// file is easy to copy to a USB stick, and a secret is not something to carry that way by accident.
const PROFILE_NAMES = [
  'settings.json',
  'apps.json',
  'programs.json',
  'games.json',
  'parental.json',
  'pointer.json',
  'leds.json',
  'triggers.json',
  'pad-guard.json',
  'recents.json',
]

async function collectProfile() {
  const stores = {}
  for (const name of PROFILE_NAMES) {
    const value = await readJson(path.join(app.getPath('userData'), name), null)
    if (value !== null) stores[name] = value
  }
  return {
    format: 'netstar-profile',
    version: 1,
    exportedAt: new Date().toISOString(),
    build: buildInfo.info(),
    stores,
  }
}

async function exportProfile() {
  const parent = dialogParent()
  const stamp = new Date().toISOString().slice(0, 10)
  const result = await dialog.showSaveDialog(parent, {
    title: 'Export Launcher profile',
    defaultPath: path.join(app.getPath('documents'), `netstar-profile-${stamp}.json`),
    filters: [{ name: 'Launcher profile', extensions: ['json'] }],
  })
  if (result.canceled || !result.filePath) return { ok: false, cancelled: true }
  try {
    await writeJson(result.filePath, await collectProfile())
    return { ok: true, path: result.filePath }
  } catch (error) {
    return { ok: false, error: String((error && error.message) || error) }
  }
}

async function importProfile() {
  const parent = dialogParent()
  const result = await dialog.showOpenDialog(parent, {
    title: 'Import a Launcher profile',
    properties: ['openFile'],
    filters: [{ name: 'Launcher profile', extensions: ['json'] }],
  })
  if (result.canceled || !result.filePaths.length) return { ok: false, cancelled: true }
  let profile
  try {
    profile = JSON.parse(await fsp.readFile(result.filePaths[0], 'utf8'))
  } catch {
    return { ok: false, error: 'That file is not a Launcher profile.' }
  }
  if (!profile || profile.format !== 'netstar-profile' || !profile.stores || typeof profile.stores !== 'object') {
    return { ok: false, error: 'That file is not a Launcher profile.' }
  }
  const known = Object.keys(profile.stores).filter((name) => PROFILE_NAMES.includes(name))
  if (!known.length) return { ok: false, error: 'That profile has nothing the launcher recognises in it.' }
  const choice = await dialog.showMessageBox(parent, {
    type: 'warning',
    buttons: ['Cancel', 'Replace and restart'],
    defaultId: 0,
    cancelId: 0,
    title: 'Launcher',
    message: 'Replace this profile with the one in the file?',
    detail: 'Settings, tiles, games and parental controls are replaced. The launcher restarts to read them. API keys are not in a profile and are left as they are.',
  })
  if (choice.response !== 1) return { ok: false, cancelled: true }
  try {
    for (const name of known) {
      await writeJson(path.join(app.getPath('userData'), name), profile.stores[name])
    }
  } catch (error) {
    return { ok: false, error: `The profile could not be written: ${error.message}` }
  }
  setTimeout(() => {
    app.relaunch()
    // A normal quit releases the taskbar and the custom cursor before the new process starts.
    app.quit()
  }, 300)
  return { ok: true, restarting: true }
}

async function diagnostics() {
  const prefs = await preferences.get().catch(() => ({}))
  const profileState = profileSnapshot()
  const activeProfile = profileState.profiles.find((profile) => profile.active) || null
  const cursorState = cursor.status()
  const controller = gamepad.status()
  const pointerState = pointer.status()
  const displayChoice = screenChoice.choices().find((entry) => entry.current) || null
  const lines = [
    `Launcher ${app.getVersion()} (${buildInfo.describe()})`,
    `Profile: ${activeProfile ? activeProfile.name : PROFILE_ID} (${PROFILE_ID}) · ask at start: ${profileState.askAtStart ? 'on' : 'off'}`,
    `Electron ${process.versions.electron} · ${process.platform} ${process.arch}`,
    `Windows ${process.getSystemVersion ? process.getSystemVersion() : 'unknown'}`,
    `Windowed: ${WINDOWED} · shell active: ${shellActive}`,
    `Display: ${displayChoice ? displayChoice.label : 'Windows did not report one'} (${screenChoice.display().bounds.width}x${screenChoice.display().bounds.height} @ ${screenChoice.display().scaleFactor}x)`,
    ...screenChoice.choices().map(
      (entry) => `  ${entry.current ? '*' : ' '} ${entry.label} ${entry.width}x${entry.height} @ ${entry.scale}x${entry.primary ? ' primary' : ''}`,
    ),
    `Cursor: ${cursorState.applied ? `${cursorState.size}px, ${cursorState.motion}, ${cursorState.shapes}` : 'not applied'}`,
    `Pointer mapping: ${pointerState.running ? 'running' : 'off'}${pointerState.failure ? ` (${pointerState.failure})` : ''}`,
    `Controller: ${controller.controller || 'none'} · bridge ${controller.suspended ? 'suspended' : controller.pad ? 'ready' : 'off'}`,
    `Bar: ${bar.running() ? 'running' : 'off'} · keyboard: ${keyboard.isOpen() ? 'open' : 'closed'}`,
    `Hubs: ${fmhyLive.stamp() ? `${fmhyLive.stamp().count} sites from FMHY, fetched ${fmhyLive.stamp().at}` : 'the harvest checked into the repo'}`,
    `Kiosk: ${prefs.kiosk ? 'on' : 'off'} · sounds: ${prefs.sounds === false ? 'off' : 'on'}`,
    '',
    'Recent log:',
    log.tail(80) || '(empty)',
  ]
  return lines.join('\n')
}

// The Adult shelf is kept by what the launcher lists rather than by a proxy in front of the
// browsers: its sites are not drawn until the PIN is entered, and an adult address cannot be filed
// under another kind (see addSite in apps.js). The proxy an older build set is put away here, so a
// PC that ran it gets its own proxy setting back.
async function syncAdultBlock() {
  await adultProxy.stop()
}

function registerIpc() {
  ipcMain.handle('shell:sites', () => appList.getSites())
  // The Disc Builder's page receives its log, tool list and run state as main-process events.
  discBuilder.setSender((channel, payload) => {
    if (overlayWin && !overlayWin.isDestroyed()) overlayWin.webContents.send(channel, payload)
  })
  discBuilder.setParent(() => (overlayWin && !overlayWin.isDestroyed() ? overlayWin : undefined))
  ipcMain.handle('disc:scan', () => discLoader.scan())
  ipcMain.handle('disc:start', async (_event, payload) => {
    const result = await discLoader.start(payload || {})
    // A running game takes the screen: the start already hides the launcher through the emulation
    // session, the same as a game from the Emulation shelf.
    if (result && result.ok) hideOverlay()
    return result
  })
  // Installing from a disc copies the chosen games into the games folder from Settings → Advanced.
  ipcMain.handle('disc:install', async (_event, payload) => discLoader.install(payload || {}))
  // A native game disc in an optical drive starts in the chosen emulator's own disc mode.
  ipcMain.handle('disc:start-native', async (_event, payload) => {
    const result = await discLoader.startNative(payload || {})
    if (result && result.ok) hideOverlay()
    return result
  })
  ipcMain.handle('disc:builder-state', () => discBuilder.state())
  ipcMain.handle('disc:builder-pick-source', (_event, job) => discBuilder.pickSource(String(job || '')))
  ipcMain.handle('disc:builder-pick-output', () => discBuilder.pickOutput())
  ipcMain.handle('disc:builder-run', (_event, payload) => discBuilder.run(payload || {}))
  ipcMain.handle('disc:builder-plan', (_event, source) => discBuilder.plan(String(source || '')))
  ipcMain.handle('disc:builder-download', () => discBuilder.download())
  ipcMain.handle('disc:builder-open-folder', (_event, folder) => discBuilder.openFolder(String(folder || '')))
  // Site icons are fetched in the background; the launcher is told when one turns up.
  appList.onIcons((payload) => {
    if (overlayWin && !overlayWin.isDestroyed()) overlayWin.webContents.send('sites:changed', payload)
  })
  // A newer FMHY harvest replaces the Hubs rows while the launcher is up, so the page reads the list
  // again from the same call it started with.
  appList.onSitesReload((payload) => {
    if (overlayWin && !overlayWin.isDestroyed()) overlayWin.webContents.send('sites:reloaded', payload)
  })
  // A web game's icon fetched after the Games tab was drawn is sent the same way, so its tile
  // fills in while the tab stays open.
  gaming.onGameIcons((payload) => {
    if (overlayWin && !overlayWin.isDestroyed()) overlayWin.webContents.send('gaming:icons', payload)
  })
  ipcMain.handle('shell:launch', async (_event, id) => {
    const result = await appList.launch(String(id))
    // Whatever was launched is now the thing to look at, so the launcher gets out of the way.
    if (result && result.ok) hideOverlay()
    return result
  })
  // The Media Center: the folders the user picked, the films found in them, and the player that
  // draws one.
  ipcMain.handle('shell:media', () => media.read())
  ipcMain.handle('shell:media-rescan', () => media.rescan())
  ipcMain.handle('shell:media-add', async (event) => {
    const picked = await media.pick(BrowserWindow.fromWebContents(event.sender) || undefined)
    return picked.length > 0 ? media.add(picked) : media.read()
  })
  ipcMain.handle('shell:media-remove', (_event, folder) => media.remove(String(folder || '')))
  ipcMain.handle('shell:media-play', (_event, file) => {
    const result = player.open(String(file || ''))
    // The film is the thing to look at now, so the launcher gets out of the way.
    if (result && result.ok) hideOverlay()
    return result
  })
  ipcMain.handle('shell:add-site', (_event, input) => appList.addSite(input || {}))
  ipcMain.handle('shell:edit-site', (_event, id, input) => appList.editSite(String(id), input || {}))
  ipcMain.handle('shell:remove-site', (_event, id) => appList.removeSite(String(id)))
  ipcMain.handle('shell:leds', () => leds.get(gamepad.status().key))
  ipcMain.handle('shell:led-caps', () => gamepad.ledCaps())
  ipcMain.handle('shell:set-leds', async (_event, input) => {
    const key = gamepad.status().key
    const saved = await leds.set(input || {}, key)
    // Do not put the old pad's saved profile on a pad that arrived while the write was pending.
    if (gamepad.status().key === key) gamepad.setLeds(saved)
    return saved
  })
  ipcMain.handle('shell:pointer', () => pointer.get())
  ipcMain.handle('shell:set-pointer', async (_event, input) => pointer.set(input || {}))
  ipcMain.handle('shell:triggers', () => triggers.get())
  ipcMain.handle('shell:set-triggers', async (_event, input) => {
    const saved = await triggers.set(input || {})
    gamepad.setTriggers(saved)
    return saved
  })
  ipcMain.handle('shell:api-keys', () => apiKeys.get())
  ipcMain.handle('shell:set-api-keys', (_event, input) => apiKeys.set(input || {}))
  ipcMain.handle('shell:link-state', () => netstarRemote.state())
  ipcMain.handle('shell:link-devices', () => netstarRemote.list())
  ipcMain.handle('shell:link-new-code', () => netstarRemote.rotateCode())
  ipcMain.handle('shell:link-check-app', () => netstarRemote.checkApp())
  ipcMain.handle('shell:link-remove', (_event, id) => netstarRemote.removeDevice(String(id || '')))
  ipcMain.handle('shell:link-remove-all', () => netstarRemote.removeAllDevices())
  ipcMain.handle('shell:link-rename', (_event, id, name) =>
    netstarRemote.renameDevice(String(id || ''), String(name || '')),
  )
  // With no text the computer's own clipboard goes, which is what the Devices button offers.
  ipcMain.handle('shell:link-clipboard', (_event, text) =>
    netstarRemote.sendClipboard(typeof text === 'string' ? text : ''),
  )
  ipcMain.handle('shell:link-ping', () => netstarRemote.ping())
  ipcMain.handle('shell:prefs', async () => {
    const saved = await preferences.get()
    return { ...saved, menuStyle: styleChoice() }
  })
  ipcMain.handle('shell:set-prefs', async (_event, input) => {
    const before = await preferences.get()
    const saved = await preferences.set(input || {})
    phoneTheme = phoneThemeOf(saved)
    kioskMode = Boolean(saved.kiosk)
    viewStyle = saved.viewStyle
    applyTrayMenu()
    broadcastPrefs(saved)
    // The menu is the Start menu's panel and every other style fills the display, so a change
    // re-places the launcher instead of waiting for the next time it opens.
    // The bar's strip, the launches and the watch all follow the style that is drawn.
    syncStyle()
    // Which display the shell lives on can change without a restart; every other window places
    // itself from the same choice on its next show.
    if (String(before.displayId || '') !== String(saved.displayId || '')) {
      screenChoice.set(saved.displayId)
      layout()
      // The bar and any panel that is already up follow the launcher to the chosen display instead
      // of waiting for the next time they are opened.
      bar.layout()
      keyboard.relayout()
      menu.relayout()
      if (overlayWin && !overlayWin.isDestroyed()) overlayWin.webContents.send('shell:display-changed')
    }
    // The pointer is drawn from the accent, so a new colour is a new cursor file; its size, motion
    // and shape set are part of the same file.
    cursor.apply(saved.accent, cursorOptions(saved)).catch(() => {})
    return saved
  })
  ipcMain.handle('shell:recents', () => recents.list())
  ipcMain.handle('shell:recent-add', (_event, entry) => recents.add(entry || {}))
  ipcMain.handle('shell:recents-clear', () => recents.clear())
  // Where the launcher was left: read when it loads, written as it redraws, so a restart comes back
  // to the same tab and chip.
  ipcMain.handle('shell:launcher-place', () => launcherPlace.get())
  ipcMain.handle('shell:set-launcher-place', (_event, input) => launcherPlace.set(input || {}))
  ipcMain.handle('shell:autostart', () => autostart.state())
  ipcMain.handle('shell:set-autostart', (_event, enabled) => autostart.set(Boolean(enabled)))
  ipcMain.handle('shell:displays', () => screenChoice.choices())
  // The PIN prompt at the point of use. The settings pane has its own check in set-parental; both
  // go through the same rate-limited attempt().
  ipcMain.handle('shell:parental-unlock', (_event, pin) => parental.unlock(String(pin || '')))
  ipcMain.handle('shell:parental-check', (_event, pin) => parental.check(String(pin || '')))
  ipcMain.handle('shell:parental-lock', () => parental.lock())
  ipcMain.handle('shell:check-update', () => update.check())
  // Installing an update ends this process: the helper waits for it to go, then runs the setup and
  // starts the new copy. Kiosk mode does not hold the launcher open here — an install replaces the
  // files the launcher runs from, which is what the installer's own --quit handshake is for.
  ipcMain.handle('shell:install-update', async () => {
    const result = await update.install((message) => {
      if (overlayWin && !overlayWin.isDestroyed()) overlayWin.webContents.send('shell:update-status', message)
    })
    if (result.ok) {
      quitRequested = true
      setTimeout(() => app.quit(), 600)
    }
    return result
  })
  ipcMain.handle('shell:open-external', (_event, url) => {
    const target = String(url || '')
    if (!/^https?:\/\//i.test(target)) return { ok: false, error: 'That is not a web address.' }
    return shell.openExternal(target).then(() => ({ ok: true })).catch((error) => ({ ok: false, error: error.message }))
  })
  ipcMain.handle('shell:export-profile', () => exportProfile())
  ipcMain.handle('shell:import-profile', () => importProfile())
  // Profiles: the list for Settings, and the changes that stay in this run. Switching and
  // deleting are the two that need a relaunch or a question, so they have their own handlers.
  ipcMain.handle('shell:profiles', () => profileSnapshot())
  ipcMain.handle('shell:profiles-add', (_event, input) => {
    if (!profileStore.isAdmin(PROFILE_BASE, PROFILE_ID)) {
      return { ok: false, error: 'Only an administrator (Big) profile can add profiles.' }
    }
    return profileStore.add(PROFILE_BASE, input || {})
  })
  ipcMain.handle('shell:profiles-edit', (_event, id, input) => {
    // A standard (Little) profile may edit only itself, and never its role or PIN of others.
    const admin = profileStore.isAdmin(PROFILE_BASE, PROFILE_ID)
    if (!admin && String(id || '') !== PROFILE_ID) {
      return { ok: false, error: 'Only an administrator (Big) profile can edit other profiles.' }
    }
    if (!admin && input && (input.role !== undefined || input.clearPin === true || input.pin !== undefined)) {
      return { ok: false, error: 'Only an administrator (Big) profile can change roles or PINs.' }
    }
    return profileStore.edit(PROFILE_BASE, String(id || ''), input || {})
  })
  ipcMain.handle('shell:profiles-remove', (_event, id) => {
    if (!profileStore.isAdmin(PROFILE_BASE, PROFILE_ID)) {
      return { ok: false, error: 'Only an administrator (Big) profile can delete profiles.' }
    }
    return profileRemove(String(id || ''))
  })
  ipcMain.handle('shell:profiles-switch', (_event, id, pin) => {
    const target = String(id || '')
    if (target === PROFILE_ID) return { ok: true, same: true }
    return profileChoose(target, pin)
  })
  ipcMain.handle('shell:profiles-ask', (_event, value) =>
    profileStore.setAskAtStart(PROFILE_BASE, Boolean(value)))
  ipcMain.handle('shell:diagnostics', () => diagnostics())
  ipcMain.handle('shell:copy-diagnostics', async () => {
    try {
      clipboard.writeText(await diagnostics())
      return { ok: true }
    } catch (error) {
      return { ok: false, error: String((error && error.message) || error) }
    }
  })
  ipcMain.handle('shell:open-logs', () => log.openFolder())
  ipcMain.handle('shell:pointer-reapply', () => cursor.reapply())
  ipcMain.on('shell:settings-visible', (_event, visible) => {
    settingsShown = Boolean(visible)
    // The menu's panel is narrower than the sheet's two panes, so the sheet grows the window.
    layout()
  })
  ipcMain.on('shell:pin-visible', (_event, visible) => {
    pinShown = Boolean(visible)
    // The PIN card takes the window back to the whole display while it is up, as the sheet does.
    layout()
  })
  // A on a text field in Settings asks for the on-screen keyboard. The keyboard never takes focus,
  // so the field that was focused keeps it and receives what the keyboard types. A PIN field asks
  // for 'pin', which is the digits-only pad; everything else gets the full grid.
  ipcMain.on('shell:show-keyboard', (_event, mode) => {
    keyboard.open(mode === 'pin' ? 'pin' : 'text')
  })
  // The launcher reports the field with the focus, so L3 and the keyboard shortcut open the pad that
  // field takes: the digits-only one for a PIN box, the full grid for everything else.
  ipcMain.on('shell:keyboard-ask', (_event, mode) => {
    keyboard.ask(mode === 'pin' ? 'pin' : 'text')
  })
  // Parental controls keep their own file (see parental.js): the pane can learn whether a PIN is set,
  // and only that PIN turns the controls off.
  ipcMain.handle('shell:parental', () => parental.state())
  ipcMain.handle('shell:set-parental', async (_event, input) => {
    const result = await parental.save(input || {})
    // A PIN that was just set puts the block in place; one that was removed takes it away.
    syncAdultBlock()
    return result
  })
  ipcMain.handle('shell:pick-start-icon', () => pickStartIcon())
  ipcMain.handle('shell:pick-icon', () => pickIcon())
  ipcMain.handle('shell:pick-backdrop', () => pickBackdrop())
  ipcMain.handle('shell:pick-program-target', () => programs.pickTarget(overlayWin))
  ipcMain.handle('shell:system-status', async () => ({
    wifi: await wifi.status(true),
    bluetooth: await bluetooth.status(true),
  }))
  ipcMain.handle('shell:wifi-status', () => wifi.status(true))
  ipcMain.handle('shell:wifi-scan', () => wifi.scan())
  ipcMain.handle('shell:wifi-connect', (_event, input) => wifi.connect(input || {}))
  ipcMain.handle('shell:wifi-disconnect', () => wifi.disconnect())
  ipcMain.handle('shell:wifi-forget', (_event, profile) => wifi.forget(String(profile || '')))
  ipcMain.handle('shell:wifi-radio', (_event, on) => wifi.setRadio(Boolean(on)))
  ipcMain.handle('shell:bluetooth-status', () => bluetooth.status(true))
  ipcMain.handle('shell:bluetooth-discover', () => bluetooth.discover())
  ipcMain.handle('shell:bluetooth-pair', (_event, id) => bluetooth.pair(String(id || '')))
  ipcMain.handle('shell:bluetooth-unpair', (_event, id) => bluetooth.unpair(String(id || '')))
  ipcMain.handle('shell:bluetooth-radio', (_event, on) => bluetooth.setRadio(Boolean(on)))
  ipcMain.handle('shell:audio-status', () => audio.status())
  ipcMain.handle('shell:audio-level', () => audio.level(0))
  // The bar's battery: the same reading the Power pane shows, without the power plans the pane also
  // needs — this is asked again every few seconds.
  ipcMain.handle('shell:battery', () => power.battery())
  // The launcher's header widget: the charge of each controller SDL sees, up to four.
  ipcMain.handle('shell:controller-battery', () => gamepad.batteries())
  ipcMain.handle('shell:audio-default', (_event, flow, id) => audio.setDefault(Number(flow), String(id || '')))
  ipcMain.handle('shell:audio-volume', (_event, flow, value) => audio.setVolume(Number(flow), Number(value)))
  ipcMain.handle('shell:audio-mute', (_event, flow, mute) => audio.setMute(Number(flow), Boolean(mute)))
  ipcMain.handle('shell:display-status', () => display.monitors())
  ipcMain.handle('shell:display-modes', (_event, device) => display.modes(String(device || '')))
  ipcMain.handle('shell:display-set', (_event, input) =>
    display.setResolution(
      String((input && input.deviceName) || ''),
      Number(input && input.width),
      Number(input && input.height),
      Number(input && input.refresh),
    ),
  )
  ipcMain.handle('shell:display-primary', (_event, device) => display.setPrimary(String(device || '')))
  ipcMain.handle('shell:display-brightness', () => display.brightness())
  ipcMain.handle('shell:display-brightness-set', (_event, value) => display.setBrightness(Number(value)))
  ipcMain.handle('shell:power-status', () => power.status(true))
  ipcMain.handle('shell:power-plan', (_event, id) => power.setPlan(String(id || '')))
  ipcMain.handle('shell:controller', () => gamepad.status())
  // The About pane asks for these while it is open, so nothing is polled for a pane nobody is on.
  ipcMain.handle('shell:about-stats', () => systemStats.read())
  ipcMain.handle('shell:info', () => ({
    version: app.getVersion(),
    electron: process.versions.electron,
    windowed: WINDOWED,
    build: buildInfo.info(),
    display: {
      id: String(screenChoice.display().id),
      label: screenChoice.display().label || '',
    },
    // The launcher keeps its content clear of the bar by this much; the bar claims no work area.
    barHeight: WINDOWED ? 0 : bar.height(),
  }))
  ipcMain.handle('shell:action', (_event, action) => systemAction(String(action)))
  ipcMain.handle('shell:hide', () => hideOverlay())
  ipcMain.handle('shell:show-settings', (_event, section) => {
    status.close()
    showSettings(String(section || 'wifi'), 'bar')
    return { ok: true }
  })
  // The arrows in the middle of the bar: Back and Forward, sent to whatever window has the keyboard.
  ipcMain.handle('bar:nav-back', async () => {
    const result = await bar.navBack()
    if (result && result.ok) hideOverlay()
    return result
  })
  ipcMain.handle('bar:nav-forward', async () => {
    const result = await bar.navForward()
    if (result && result.ok) hideOverlay()
    return result
  })
  // The launcher asks whether each program is still on disk; the bar's own poll does not.
  ipcMain.handle('shell:programs', () => programs.list(true))
  // Extensions people wrote: the folders they live in. The launcher never loads an extension's
  // code; see extensions.js.
  ipcMain.handle('extensions:list', () => extensions.list())
  // The Gaming tab's launchers, found on this PC (see gaming.js).
  ipcMain.handle('shell:gaming', () => gaming.list())
  ipcMain.handle('shell:launch-game', async (_event, id) => {
    const result = await gaming.launch(String(id))
    if (result && result.ok) hideOverlay()
    return result
  })
  // Where the games are read from and where emulators are installed, with the drive pools beside
  // them (see gaming-paths.js). The file is shared, so a folder picked here is the one the other
  // NetStar Launcher programs read too.
  ipcMain.handle('gaming:paths', () => gamingPaths.describe())
  ipcMain.handle('gaming:choose-path', async (_event, kind) => {
    const picked = await gamingPaths.choose(String(kind || ''), overlayWin)
    if (!picked.ok) return picked
    return gamingPaths.apply(String(kind || ''), picked.folder)
  })
  ipcMain.handle('gaming:set-path', (_event, kind, folder) => {
    return gamingPaths.apply(String(kind || ''), String(folder || ''))
  })
  ipcMain.handle('gaming:remove-pool', (_event, folder) => {
    return gamingPaths.removePool(String(folder || ''))
  })
  // The Games tab's own entries: PC and web games added by hand, and any emulated game added
  // before emulation moved into the launcher (see games.js). Each returns the whole list so the
  // grid can be redrawn from one answer.
  ipcMain.handle('games:list', () => games.list())
  ipcMain.handle('games:platforms', () => games.platforms())
  ipcMain.handle('games:add-pc', (_event, name, options) =>
    games.addPc(overlayWin, String(name || ''), options && typeof options === 'object' ? options : {}),
  )
  ipcMain.handle('games:add-web', (_event, input) => games.addWeb(input || {}))
  ipcMain.handle('games:edit', (_event, id, input) => games.update(String(id), input || {}))
  ipcMain.handle('games:remove', (_event, id) => games.remove(String(id)))
  // A cover looked up after the game was added reaches the launcher without a reload.
  games.onArt(async () => {
    if (!overlayWin || overlayWin.isDestroyed()) return
    overlayWin.webContents.send('games:changed', await games.list())
  })
  ipcMain.handle('games:refresh-art', (_event, id) => games.refreshArt(String(id)))
  ipcMain.handle('games:refresh-missing-art', () => games.refreshMissingArt())
  ipcMain.handle('games:scrape', (_event, id, query) => games.scrape(String(id), String(query || '')))
  ipcMain.handle('games:apply-art', (_event, id, candidate) => games.applyArt(String(id), candidate || {}))
  ipcMain.handle('games:launch', async (_event, id) => {
    // A PC game that asked for the guard is armed before it starts: the window list is taken
    // now, so the windows the launch puts up are recognised as the game's own.
    const entry = await games.findEntry(id)
    const guarded = Boolean(entry && entry.kind === 'pc' && entry.padGuard !== false)
    if (guarded) await padGuard.arm(entry.name, entry.target)
    const result = await games.launch(String(id))
    if (!result || !result.ok) padGuard.cancel()
    if (result && result.ok) hideOverlay()
    return result
  })
  ipcMain.handle('shell:add-program', (_event, name, category) =>
    programs.add(overlayWin, String(name || ''), String(category || '')),
  )
  ipcMain.handle('shell:edit-program', (_event, id, input) => programs.update(String(id), input || {}))
  ipcMain.handle('shell:remove-program', (_event, id) => programs.remove(String(id)))
  ipcMain.handle('shell:launch-program', async (_event, id) => {
    // The Disc tile is built into the launcher itself: a press opens the disc sheet in this
    // window instead of starting a separate program.
    const builtin = netstarPrograms.builtinTool(String(id))
    if (builtin) {
      showDisc(builtin)
      return { ok: true }
    }
    // A program walked with the pad would open a screen nothing can be driven on with no controller
    // in hand, with the shell's bar and launcher held back behind it. It is not opened at all, and the
    // announcement says what to connect — the tile is a couch's way in, and it can say so.
    if (netstarPrograms.needsController(String(id)) && !gamepad.status().pad) {
      toast.show({
        title: 'Controller needed',
        text: 'Connect a controller to open this program.',
        icon: 'sports_esports',
      })
      return { ok: false, error: 'Connect a controller to open this program.' }
    }
    const result = await programs.launch(String(id))
    if (result && result.ok) hideOverlay()
    return result
  })
  // The header's Files key: NetStar Launcher's own file manager. It opens no Windows window, so no
  // pad-driven XInput window comes with it.
  ipcMain.handle('shell:open-files', () => {
    showFiles()
    return { ok: true }
  })
  // The Files window itself: This PC, one folder, and one file opened in its own app.
  ipcMain.handle('files:places', () => files.places())
  ipcMain.handle('files:list', (_event, folder) => files.list(String(folder || '')))
  // The app a file opens in comes up behind this window while it is in front, so the window is put
  // away first. It is left in memory on the folder it was showing, ready for the next press of the
  // Files key; a file nothing can open brings it back, so its note can be read.
  ipcMain.handle('files:open', async (_event, target) => {
    const win = filesWin
    if (win && !win.isDestroyed()) win.hide()
    const result = await files.open(String(target || ''))
    if (!result.ok && win && !win.isDestroyed()) {
      win.show()
      win.focus()
    }
    return result
  })
  ipcMain.handle('files:copy', (_event, target) => files.copy(String(target || '')))
  ipcMain.handle('files:paste', (_event, folder) => files.paste(String(folder || '')))
  ipcMain.handle('files:rename', (_event, target, name) => files.rename(String(target || ''), String(name || '')))
  ipcMain.handle('files:delete', (_event, target) => files.remove(String(target || '')))
  ipcMain.handle('files:close', () => {
    if (filesWin && !filesWin.isDestroyed()) filesWin.close()
    return { ok: true }
  })
  // The Emulation top level's library: every platform folder with something playable in it, and the
  // emulator each one opens in (see emulation.js).
  ipcMain.handle('shell:emulation', () => emulation.scan())
  // The library's details column: the facts about one ROM's file, read when it is shown.
  ipcMain.handle('shell:emulation-details', (_event, filePath) => emulation.details(String(filePath || '')))
  // The Emulation section of Settings: the folders and BIOS the library reads, the emulators found
  // on this machine, and which one each platform opens in.
  ipcMain.handle('shell:emulation-manage', () => emulation.manage())
  ipcMain.handle('shell:emulation-wire', (_event, slug, id) => emulation.wire(String(slug || ''), String(id || '')))
  ipcMain.handle('shell:emulation-bios', () => emulation.chooseBios(overlayWin))
  ipcMain.handle('shell:emulation-launch', async (_event, slug, romPath) => {
    try {
      const result = await emulation.launch(String(slug || ''), String(romPath || ''))
      return result || { ok: true }
    } catch (error) {
      return { ok: false, error: String((error && error.message) || error) }
    }
  })
  // A click on NetStar Launcher's bar maximises that app (or minimises it when it already has the
  // foreground) and puts the launcher away; a right click closes it.
  ipcMain.handle('bar:launcher', () => {
    toggleOverlay()
    return { ok: true }
  })
  ipcMain.handle('bar:settings', (_event, section) => {
    showSettings(String(section || 'wifi'), 'bar')
    return { ok: true }
  })
  ipcMain.handle('bar:status-panel', (_event, kind) => {
    openStatusPanel(String(kind || 'wifi'))
    return { ok: true }
  })
  // The notifications panel reads the list the toasts were raised from, and acts on it: opening it
  // marks the list as read, clicking a row runs the notification's action.
  ipcMain.handle('notifications:state', () => toast.state())
  ipcMain.handle('notifications:seen', () => toast.seen())
  ipcMain.handle('notifications:dismiss', (_event, id) => toast.dismiss(Number(id)))
  ipcMain.handle('notifications:clear', () => toast.clearHistory())
  ipcMain.handle('notifications:activate', (_event, id) => toast.activate(Number(id)))
  ipcMain.handle('notifications:reply', (_event, id, text) => {
    const found = toast.find(Number(id))
    if (!found || !found.replyTo) return { ok: false, reason: 'There is nothing to reply to.' }
    return netstarRemote.reply(found.replyTo.id, found.title, text)
  })
  ipcMain.handle('bar:status-menu', (event, kind, point) => showStatusMenu(String(kind || 'wifi'), point, event))
  ipcMain.handle('bar:press', async (_event, key) => {
    const result = await bar.press(String(key))
    if (result && result.ok) hideOverlay()
    return result
  })
  // A right click asks before it closes, and the question is asked once per window.
  ipcMain.handle('bar:close', async (_event, key) => {
    const found = await bar.target(String(key))
    if (!found) return { ok: false }
    // The question opens over the bottom of the screen, so the bar steps aside before it is asked
    // and stays down until the answer is in.
    bar.hideForPanel()
    const confirmed = await confirm.ask(found.title)
    bar.releasePanel()
    if (!confirmed) return { ok: false, cancelled: true }
    return bar.closeWindow(found.hwnd)
  })
}

// --- Profiles ---------------------------------------------------------------------------------

function profileSnapshot() {
  return profileStore.view(PROFILE_BASE)
}

// The arguments for the next run: the current ones without an old pick or forced profile, plus
// --profile-chosen so the picker does not open again right after a choice.
function profileRelaunchArgs() {
  const args = []
  const current = process.argv.slice(1)
  for (let index = 0; index < current.length; index += 1) {
    const arg = String(current[index])
    if (arg === '--profile') {
      index += 1
      continue
    }
    if (arg === '--profile-chosen' || arg.startsWith('--profile=')) continue
    args.push(current[index])
  }
  args.push('--profile-chosen')
  return args
}

// Start NetShell again in the active profile. A normal quit hands the taskbar and cursor back;
// quitRequested lets that quit through kiosk mode's hold, as the installer's handshake does.
function relaunchIntoProfile() {
  quitRequested = true
  const args = profileRelaunchArgs()
  setTimeout(() => {
    app.relaunch({ args })
    app.quit()
  }, 200)
  return { ok: true, restarting: true }
}

function profileChoose(id, pin) {
  const result = profileStore.setActiveChecked(PROFILE_BASE, String(id || ''), pin)
  if (!result.ok) return result
  return relaunchIntoProfile()
}

async function profileRemove(id) {
  const state = profileSnapshot()
  const profile = state.profiles.find((entry) => entry.id === String(id || ''))
  if (!profile) return { ok: false, error: 'That profile does not exist.' }
  if (profile.active) return { ok: false, error: 'Switch to another profile before deleting this one.' }
  const choice = await dialog.showMessageBox(overlayWin || undefined, {
    type: 'warning',
    buttons: ['Cancel', 'Delete profile'],
    defaultId: 0,
    cancelId: 0,
    title: 'Launcher',
    message: `Delete the profile "${profile.name}"?`,
    detail:
      'Its tiles, settings, history and game saves are deleted. Other profiles, shared games and API keys stay.',
  })
  if (choice.response !== 1) return { ok: false, cancelled: true }
  return profileStore.remove(PROFILE_BASE, profile.id)
}

function createProfilePicker() {
  pickerWin = new BrowserWindow({
    width: 960,
    height: 640,
    frame: false,
    show: false,
    backgroundColor: '#090b12',
    fullscreen: !WINDOWED,
    webPreferences: {
      preload: path.join(__dirname, 'profiles-preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  })
  pickerWin.once('ready-to-show', () => {
    if (pickerWin && !pickerWin.isDestroyed()) pickerWin.show()
  })
  pickerWin.on('closed', () => {
    pickerWin = null
    // Choosing a profile relaunches NetShell and quits this copy. A picker closed some other way
    // has no launcher window behind it, so the copy ends instead of running with no window.
    if (!overlayWin) {
      quitRequested = true
      app.quit()
    }
  })
  pickerWin.loadFile(page('profiles', 'index.html'))
}

// The picker window runs before the shell's own IPC exists, so its two calls are registered here.
ipcMain.handle('profiles:list', () => profileSnapshot())
ipcMain.handle('profiles:choose', (_event, id, pin) => profileChoose(String(id || ''), pin))

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  // Starting NetStar Launcher again just brings the launcher up. `--quit` is the installer's handshake: it
  // asks the running copy to stand down before its files are replaced.
  app.on('second-instance', (_event, argv) => {
    if (Array.isArray(argv) && argv.includes('--quit')) {
      // Set before the quit rather than by it: before-quit reads the flag, and kiosk mode would
      // otherwise hold the launcher open under an installer that is waiting to replace its files.
      quitRequested = true
      app.quit()
      return
    }
    if (pickerWin && !pickerWin.isDestroyed()) {
      if (pickerWin.isMinimized()) pickerWin.restore()
      pickerWin.show()
      pickerWin.focus()
      return
    }
    showOverlay()
  })

  app.whenReady().then(async () => {
    log.init()
    if (QUIT_REQUESTED) {
      // This copy was started by the installer to stand down, and there may be no other copy to hand
      // the message to: it quits itself, past kiosk mode's hold, the same way the handshake does.
      quitRequested = true
      app.quit()
      return
    }
    if (profileStart.needsPicker) {
      // The picker runs before any store or launcher window exists; choosing a profile starts
      // the launcher again with --profile-chosen so the picker does not come back.
      createProfilePicker()
      return
    }
    app.setAppUserModelId('com.netstar.launcher')
    siteIcons.serve()
    // Saves follow the profile. RetroArch's save folders are added to its kiosk append config at
    // launch; the standalone emulators' save folders are linked to this profile's copy before the
    // library is read, so a game started now writes into the right profile.
    try {
      const linked = profileSaves.switchSaves({
        base: PROFILE_BASE,
        profileId: PROFILE_ID,
        documentsDir: app.getPath('documents'),
      })
      for (const folder of linked) console.log(`Profile ${PROFILE_ID}: save folder linked: ${folder}`)
    } catch (error) {
      console.warn(`Profile saves could not be linked: ${(error && error.message) || error}`)
    }
    emulation.setProfileSaves(profileStore.savesDir(PROFILE_BASE, PROFILE_ID), {
      migrateLegacy: PROFILE_ID === 'default',
    })
    // The saved display is read before any window exists, so the launcher is born on the television
    // rather than appearing on the primary screen for a frame and then moving.
    const startupPrefs = await preferences.get().catch(() => ({ ...preferences.DEFAULTS }))
    kioskMode = Boolean(startupPrefs.kiosk)
    viewStyle = startupPrefs.viewStyle
    overlayStyle = styleChoice()
    // The style was chosen before this run began, so the bar is born on the strip it asks for and
    // Start 7's windows behave from the first launch.
    applyStyle(overlayStyle)
    // A game started from the Emulation level takes the screen: the launcher steps out of the way and
    // the bar stays down until that emulator is gone.
    emulation.setSessionHooks({
      start: () => {
        hideOverlay()
        bar.setPlayHold(true)
      },
      end: () => {
        // The Disc Loader removes the BIOS files it copied from a disc for this game.
        discLoader.sessionEnded()
        bar.setPlayHold(false)
        showOverlay()
        // Windows can settle the display back one mode at a time after the game's process ends, so the
        // bar is placed once more when that has caught up: it sits on the bottom edge, not where the
        // game's fullscreen mode left it. The emulator's own mode change is what makes Windows forget
        // the launcher's cursor, so the pointer files are handed back then as well.
        setTimeout(() => {
          bar.layout()
          cursor.reapply().catch(() => {})
        }, 600)
      },
    })
    screenChoice.set(startupPrefs.displayId)
    registerIpc()
    // A disc pushed into a drive, or a drive that comes or goes, refreshes the Disc Loader sheet.
    discLoader.watch(() => {
      if (overlayWin && !overlayWin.isDestroyed()) overlayWin.webContents.send('disc:changed')
    })
    parental.onChange(() => {
      if (overlayWin && !overlayWin.isDestroyed()) overlayWin.webContents.send('shell:parental-changed')
    })
    // The Adult shelf is kept by the list, not by a proxy: any proxy setting an older build left
    // behind is put back here, so this PC's own proxy setting is the one in force.
    syncAdultBlock()
    createOverlay()
    // Escapes is the desktop wallpaper: it comes up with the launcher and stays windowless, so the
    // desktop is dressed before anyone opens its panel. Missing or packaged out, this is a no-op.
    programs.startBackground('netstar-escapes')
    // NetStar Remote: the shell serves the phone app on this network, and Settings → Devices shows the
    // address, the pairing code and the paired phones.
    const tellOverlay = (channel, payload) => {
      if (overlayWin && !overlayWin.isDestroyed()) overlayWin.webContents.send(channel, payload)
    }
    // A phone appearing or dropping is what the connect and disconnect cues are for, so the phones
    // that are reachable now are compared with the ones from the last report. The first report is the
    // state the shell starts in, not a connection, and the start-up cue already covers it.
    let reachablePhones = null
    netstarRemote.on('devices', (devices) => {
      tellOverlay('shell:link-devices', devices)
      const now = new Set(devices.filter((device) => device.reachable).map((device) => device.id))
      const before = reachablePhones
      reachablePhones = now
      if (!before) return
      if ([...now].some((id) => !before.has(id))) sfx.play('connect')
      else if ([...before].some((id) => !now.has(id))) sfx.play('disconnect')
    })
    netstarRemote.on('clipboard', (clip) => tellOverlay('shell:link-clipboard', clip))
    netstarRemote.on('ping', (ping) => {
      tellOverlay('shell:link-ping', ping)
      toast.show({ title: 'Ping', text: `${ping.name} is looking for you.`, icon: 'notifications_active' })
    })
    netstarRemote.on('notify', (note) => {
      toast.show({
        title: note.title || 'Remote',
        text: note.text,
        icon: 'notifications_active',
        // A phone's notification can be answered: the card remembers which phone to answer.
        replyTo: note.device,
      })
      sfx.play('notify')
    })
    netstarRemote.on('warn', (message) => console.warn(`NetStar Remote: ${message}`))
    // Phone pairing and the clipboard belong to the PC, so Remote keeps its files at the shared
    // root instead of inside one profile.
    netstarRemote.configure({ dataDir: PROFILE_BASE })
    // What a paired phone may ask the launcher for. It is the launcher's own data and the launcher's
    // own launches, by name, rather than a second copy of either; pad.set feeds the same virtual pad
    // a controller drives, so a phone can play.
    // The phone wears the launcher's colours, so the theme is read once here and again whenever the
      // preferences change. Keeping the last read means the page can ask before pairing and paint
      // itself in the right colours at once.
    netstarRemote.setTheme(() => phoneTheme)
    // The picture of what is playing, which the phone's media remote draws at /now-art.
    netstarRemote.setArtwork(() => nowPlaying.artwork())
    preferences.get().then((saved) => { phoneTheme = phoneThemeOf(saved) }).catch(() => {})
    netstarRemote.setApi({
      'library.shelves': () => phoneLibrary.shelves(),
      // The second argument is the shelf's sub-menu: the same chips the launcher draws under its
      // tabs. An old phone that sends only the shelf gets that shelf's first chip. After them come the
      // platform and the search, which narrow the answer: a library of thousands of games is more than
      // one message should carry. Every argument is passed on, or the phone would be sent the first
      // platform whatever it asked for.
      'library.tiles': (shelf, chip, group, query) => phoneLibrary.tiles(shelf, chip, group, query),
      // The third argument is the sort the tap came from, so an emulated title is looked for in the
      // library rather than in the stores. A phone that sends only the tile still starts it.
      'library.launch': (shelf, chip, id) => phoneLibrary.launch(shelf, chip, id),
      'pad.set': (state) => gamepad.phonePad(state || {}),
      // The pause card the controller's guide button opens, so a phone can put the same card over a
      // game and resume from it.
      'menu.toggle': () => menu.toggle(),
      // The bar's launcher button, so the phone can show or hide the launcher the same way.
      'launcher.toggle': () => {
        const open = !launcherOpen()
        toggleOverlay()
        return { open }
      },
      // What the computer is playing, for the media remote: the title, the artist, the app and the
      // key of the picture, which the page then asks for once at /now-art.
      'now.playing': () => nowPlaying.current(),
      'link.state': () => netstarRemote.state(),
    })
    netstarRemote.start()
    // In windowed mode Windows' own taskbar is left alone, so NetStar Launcher keeps a tray icon to reach the
    // launcher from its corner. createTray() also applies the kiosk state the startup read settled.
    if (WINDOWED) createTray()
    else startShell()
    const displayMoved = () => {
      layout()
      // Windows can forget a custom cursor when the DPI or the monitor layout changes; the files are
      // on disk, so putting them back is one helper call.
      cursor.reapply().catch(() => {})
    }
    screen.on('display-metrics-changed', displayMoved)
    screen.on('display-added', displayMoved)
    screen.on('display-removed', displayMoved)
    // Controllers are forwarded to a virtual Xbox pad for games; without one the bridge simply
    // has nothing to do.
    // Each pad brings its own saved light profile. The global values remain the fallback for a
    // controller that has not been configured yet.
    gamepad.onController((key) => {
      // A pad that has just been picked makes the views that need one usable again.
      syncStyle()
      leds
        .get(key)
        .then((setting) => {
          if (gamepad.status().key === key) gamepad.setLeds(setting)
        })
        .catch(() => {})
      triggers
        .get()
        .then((setting) => {
          if (gamepad.status().key === key) gamepad.setTriggers(setting)
        })
        .catch(() => {})
    })
    // A pad that goes away takes the views it alone can drive with it: the launcher drops back to the
    // desktop the moment it is unplugged, not the next time it is opened.
    gamepad.onDisconnect(() => syncStyle())
    // A restart while a game is open must not plug the pad in behind it — for a game that reads the
    // controller itself that is a second controller, if only for a moment. The bridge starts with
    // its pad unplugged and the pad-owner watch below decides, from the windows that are already
    // open, whether it belongs; a game that plays through it gets it within the first pass.
    gamepad.setBridgeSuspended(true)
    const bridge = gamepad.start()
    if (bridge.failure) console.warn(`Controller bridge off: ${bridge.failure}`)
    else console.log('Controller bridge ready')
    // NetStar Launcher is the only process that can read the pad, so it hands the samples on to the
    // programs that read it from here (pad-feed.js). Nothing listens most of the time, which costs a
    // sample a tick.
    padFeed.start()
    // A pad's own charge falls out of sight on the strip's corner, so the three low levels below say
    // so in a toast. A look every 30 seconds is enough for a meter that moves this slowly.
    watchPadCharge()
    // SDL has just started scanning, so the first look can find nothing yet; a pad that is already
    // low gets a second look once the list has filled in.
    setTimeout(watchPadCharge, 10000)
    padChargeTimer = setInterval(watchPadCharge, 30000)
    // The stick, triggers and shoulders drive the desktop mouse and shortcuts from the same pad
    // state (pointer.js). A fullscreen game in front, or the launcher's own switch, turns it off.
    const mapped = pointer.start({
      launcherOpen: () => Boolean(overlayWin && !overlayWin.isDestroyed() && overlayWin.isVisible()),
      // The keyboard owns the sticks and buttons while it is up, so the mouse mapping stands down.
      keyboardOpen: () => keyboard.isOpen(),
      // The guide card is a menu the pad drives with the same stick and face buttons. Its own poll is
      // what walks it, so the mouse mapping stands down while it is open rather than moving the
      // cursor underneath and clicking whatever is behind the card.
      panelOpen: () => menu.isOpen(),
      // L1/R1 move along the launcher's own tab strip while it is open; the page does the switching.
      onLauncherNav: (direction) => {
        if (overlayWin && !overlayWin.isDestroyed()) overlayWin.webContents.send('shell:tab-step', direction)
      },
      // L2/R2 move along the kind chips under whichever tab is showing: Stores, Standalone, Adult
      // and Web in Games, and the same row in Applications and Entertainment — and on into the Adult
      // sorts when that chip is the one pressed.
      onLauncherKind: (direction) => {
        if (overlayWin && !overlayWin.isDestroyed()) overlayWin.webContents.send('shell:kind-step', direction)
      },
    })
    if (mapped.failure) console.warn(`Controller pointer off: ${mapped.failure}`)
    else console.log('Controller pointer ready')
    // NetStar Launcher opens its launcher from the controller's Start/Menu button. The same edge-trigger
    // lives here, and is suppressed over a fullscreen game so the game keeps that button.
    controller.start({
      onStart: () => {
        const open = Boolean(overlayWin && !overlayWin.isDestroyed() && overlayWin.isVisible())
        if (!open && !WINDOWED && fullscreen.isFullscreenOnPrimary()) return
        toggleOverlay()
      },
      // The guide button is the pad's own key, and it opens the popup menu over whatever is
      // playing — a game, an emulator Play started, the desktop.
      // The same card the tray and the shortcut open: its first row leaves the game, one press
      // more than a bare quit, so nothing closes by accident mid-game.
      onGuide: guideCard,
    })
    console.log('Controller Start button ready')
    // Windows has no call that disconnects a paired Bluetooth device, but it can switch its radio off
    // and on again: a wireless pad loses the link in the gap and powers itself down, while every other
    // Bluetooth device reconnects on its own and the pad stays paired for its next PS button press.
    const powerOffPad = async () => {
      const off = await bluetooth.setRadio(false)
      if (!off.ok) return { ok: false, error: String(off.error || 'Bluetooth would not switch off.') }
      // Long enough for the pad to see the link go and turn itself off, rather than sit waiting for
      // the radio to come back.
      await new Promise((resolve) => setTimeout(resolve, 1500))
      let on = await bluetooth.setRadio(true)
      if (!on.ok) {
        // The radio manager refuses a switch made too soon after the last one.
        await new Promise((resolve) => setTimeout(resolve, 800))
        on = await bluetooth.setRadio(true)
      }
      return on.ok ? { ok: true } : { ok: false, error: String(on.error || 'Bluetooth did not come back on.') }
    }
    // The popup menu the guide opens. It leaves a game through the window helper, after hiding,
    // so Alt+F4 lands on the game rather than on the panel.
    menu.init({
      preload,
      page: page('menu', 'index.html'),
      gameInFront,
      exitGame: (hwnd) => windowList.exitGame(hwnd),
      endProcess: (pid) => windowList.endProcess(pid),
      pressKey: (hwnd, key) => windowList.pressKey(hwnd, key),
      retroArchStates: () => emulation.retroArchStates(),
      windows: () => windowList.windows(),
      // Whatever the panel needs in front — its own card on the way in, the game on the way out.
      // A game owns the keyboard and, for an emulator that pauses when it loses the focus, its
      // running state, so the handoff in both directions is the same call.
      bringFront: (hwnd) => foreground.bring(hwnd),
      setPanelOpen: (open) => padFeed.setPanelOpen(open),
      // The view the launcher is drawing, and the way the card picks another one.

      turnOffController: powerOffPad,
    })
    // While a pad owner has a window open — an emulator, or a PC game that asked for the guard — the
    // virtual pad stays unplugged and the pointer stands aside, wherever the focus
    // goes: alt-tabbing away from a game must not put a second pad back in its port list. The window list is a request to the helper that is already running, so a
    // poll costs nothing beyond the question.
    const PAD_OWNER_WATCH_MS = 700
    // A game lights the pad as it opens it — RetroArch reads the controller through its own SDL,
    // which paints that SDL's player-1 blue and a single dot over the colour chosen here — so the
    // saved lights are written again once the game has had its say, and once more for a slow start.
    const LIGHTS_AGAIN_MS = [1500, 4000, 8000]
    let padOwnerQuiet = false
    // Whether the bridge's pad is currently out of the way for a game that reads the controller.
    let padBridgeOut = false
    let padFeedOwner = false
    // Whether a window that owns the pad — Play, an emulator or a guarded game — has the front, which
    // is the answer the on-screen keyboard's L3 toggle refuses to open over.
    let padOwnerFront = false
    let padOwnerWatching = false
    const watchPadOwners = async () => {
      if (padOwnerWatching) return
      padOwnerWatching = true
      try {
        let quiet = false
        // Whether a program that opens the pad itself — an emulator, not the frontend — is open.
        let gameOpen = false
        let bridgeOut = false
        let elsewhere = padFeedOwner
        let owned = padOwnerFront
        try {
          const current = await windowList.windows()
          // A guarded PC game is held by the windows its launch put up, not by its name.
          padGuard.observe(current.items)
          const owners = current.items.filter((item) => isPadOwner(item) || padGuard.matches(item))
          quiet = owners.length > 0
          gameOpen = owners.length > 0
          // RetroArch is the one owner that plays from the bridge's pad, so its window must never
          // take it away.
          bridgeOut = owners.length > 0 && !owners.some((item) => readsVirtualPad(item))
          // An emulator left open behind another window is not reading the pad either: only an owner
          // that is the window in front takes the samples away, which is the one case where the same
          // stick would move two programs.
          // NetStar Launcher's own windows — the guide panel, the keyboard, a toast — take that focus for a
          // moment, and an owner behind one of them has not lost the front, so the launcher does not
          // read a panel's presses and start a second game.
          const front = fullscreen.foregroundWindow()
          const frontItem = current.items.find((item) => String(item.hwnd) === String(front))
          const frontIsNetStar =
            frontItem !== undefined && Number(frontItem.pid) === Number(process.pid)
          elsewhere = owners.some(
            (item) => String(item.hwnd) === String(front) || frontIsNetStar,
          )
          // An owner behind one of NetStar Launcher's own panels has not lost the front, but the keyboard is
          // not for it either: only the owner that really is in front keeps the stick click.
          owned = owners.some((item) => String(item.hwnd) === String(front))
        } catch {
          // The helper is busy: hold the answer rather than flicker the pad back. Every one of them is
          // held, not only the quiet flag — a pass that read the error as "no owner" would drop the
          // suspension and put the virtual pad back into a game that is still open, which is the one
          // thing the bridge must never do. The pads come back a pass later, when the helper answers.
          quiet = padOwnerQuiet
          gameOpen = padOwnerQuiet
          bridgeOut = padBridgeOut
          elsewhere = padFeedOwner
        }
        padOwnerFront = owned
        padFeedOwner = elsewhere
        padFeed.setPadOwner(elsewhere)
        // The keyboard holds L3 for the owner in front, and it cannot tell an emulator from the
        // launcher by the suspend flag: RetroArch plays through the bridge's own pad, so it never
        // suspends. It is told the same answer the feed is, on every pass.
        keyboard.setPadOwner(padOwnerFront)
        const opened = quiet !== padOwnerQuiet
        if (opened) padOwnerQuiet = quiet
        if (bridgeOut !== padBridgeOut) {
          padBridgeOut = bridgeOut
          console.log(
            bridgeOut
              ? 'Controller bridge: this game reads the controller itself, so the virtual pad is out'
              : 'Controller bridge: virtual pad back',
          )
        }
        // A game that opens the pad itself can paint over the lights chosen for it; one reading the
        // bridge's pad never touches them.
        if (opened && quiet && bridgeOut && gameOpen) {
          for (const delay of LIGHTS_AGAIN_MS) setTimeout(() => gamepad.relight(), delay)
        }
        // Asserted every pass rather than only on a change: the answer is cheap, and a bridge that
        // lost its pad to a driver hiccup gets it back on the next pass instead of never.
        gamepad.setBridgeSuspended(bridgeOut)
        pointer.setPadOwned(quiet)
      } finally {
        padOwnerWatching = false
      }
    }
    setInterval(() => {
      watchPadOwners().catch(() => {})
    }, PAD_OWNER_WATCH_MS)
    // The first pass runs at once: a launcher started beside an open game must not leave its pad
    // plugged in for a watch interval first.
    watchPadOwners().catch(() => {})
    // The on-screen keyboard types into whatever window has focus and never takes it, so the
    // launcher stays up with it: that is how its search box and its forms get typed into.
    keyboard.start()
    console.log('On-screen keyboard ready')
    player.start()
    console.log('Media player ready')
    if (!globalShortcut.register(TOGGLE_SHORTCUT, toggleOverlay)) {
      console.warn(`Could not register ${TOGGLE_SHORTCUT}; use the tray icon instead.`)
    }
    if (!globalShortcut.register(KEYBOARD_SHORTCUT, () => keyboard.toggle())) {
      console.warn(`Could not register ${KEYBOARD_SHORTCUT}; use L3 on the controller.`)
    }
    if (!globalShortcut.register(GUIDE_SHORTCUT, () => guideCard().catch(() => {}))) {
      console.warn(`Could not register ${GUIDE_SHORTCUT}; use the tray or the pad's guide button.`)
    }
    for (const [kind, accelerator] of Object.entries(STATUS_SHORTCUTS)) {
      if (!globalShortcut.register(accelerator, () => openStatusPanel(kind))) {
        console.warn(`Could not register ${accelerator} for ${kind} controls.`)
      }
    }
    // The pointer is an accent dot across the whole desktop, drawn from the startup accent and the
    // chosen size and motion. The same read already settled which display the shell lives on.
    cursor
      .start(startupPrefs.accent, cursorOptions(startupPrefs))
      .then((result) => {
        if (result && !result.ok) {
          console.warn(`Pointer dot off: ${result.error || 'the window helper would not take it'}`)
        }
      })
      .catch(() => {})
    // The Hubs shelves are NetStar Launcher's own copy of FMHY. It is read when the copy in the store is a day
    // old, behind the launcher rather than in front of it: a read that fails, or that comes back short,
    // changes nothing and the harvest checked into the repo keeps drawing the tab.
    fmhyLive
      .refreshIfStale()
      .then(async (result) => {
        if (!result || !result.ok) {
          console.warn(`Hubs: FMHY could not be read: ${(result && result.error) || 'no answer'}`)
          return
        }
        if (!result.changed) return
        console.log(`Hubs: ${result.count} sites from FMHY, fetched just now`)
        await appList.reloadSites()
      })
      .catch(() => {})
    console.log(`NetStar Launcher ready${WINDOWED ? ' (windowed mode)' : ''}`)
    sfx.play('startup')
  })

  app.on('before-quit', (event) => {
    // Kiosk mode holds against every way out, not just NetStar Launcher's own Exit: Alt+F4 on the last
    // window, a window closed from the taskbar, or an app.quit from anywhere else lands here. Only
    // the Settings switch clears the flag; a Windows logoff or shutdown sets sessionEnding first, so
    // it still goes through and the cleanup below still runs. The installer's handshake is the other
    // exception: quitRequested says the files are about to be replaced, and a shell that refused to
    // go would leave the setup waiting forever.
    if (kioskMode && !sessionEnding && !quitRequested) {
      event.preventDefault()
      return
    }
    quitting = true
    // Nothing may put the bar back while the quit is on its way: a bar window closed by Windows during
    // the pointer restore below would otherwise be recreated a second later, mid-shutdown.
    bar.stop()
    // The pointer is system-wide state and the helper is torn down with this process, so quitting
    // waits for the desktop's own cursor to be back rather than racing that teardown.
    if (pointerRestored || sessionEnding) return
    event.preventDefault()
    // Waiting on it forever would hold a sign-out open, which is worse than a pointer left behind:
    // Windows puts the desktop cursor back itself when the process goes.
    const giveUp = setTimeout(() => {
      if (pointerRestored) return
      pointerRestored = true
      app.quit()
    }, 1500)
    giveUp.unref?.()
    cursor
      .restore()
      .catch(() => {})
      .finally(() => {
        clearTimeout(giveUp)
        pointerRestored = true
        app.quit()
      })
  })

  // On Windows a closed last window quits the app. Kiosk mode keeps the bar up instead, so a window
  // closed out from under NetStar Launcher cannot take the shell with it; a session that is already ending
  // needs no quit of ours.
  app.on('window-all-closed', () => {
    if (kioskMode || sessionEnding) return
    app.quit()
  })

  // Windows is ending the session: nothing here may delay it, and Explorer should not be started on
  // the way out because the next sign-in brings its own.
  // A PC waking from sleep does not always give its always-on-top windows back on top, and the launcher
  // would then sit under whatever window came back in front of it. It is put back on top as it wakes.
  powerMonitor.on('resume', () => {
    if (WINDOWED || !overlayWin || overlayWin.isDestroyed()) return
    overlayWin.setAlwaysOnTop(true)
  })

  app.on('session-end', () => {
    sessionEnding = true
    pointerRestored = true
    // Windows can end the session without the app ever reaching will-quit, so the shell is taken down
    // here too: a bar left behind would be recreated into a session that is going away, and Explorer
    // remembers an auto-hidden taskbar, which would greet the next sign-in still hidden.
    bar.stop()
    releaseTaskbar()
    // Windows restores the desktop cursor itself when the process goes, but restore it here too so a
    // session end never leaves the custom pointer behind.
    cursor.restore().catch(() => {})
  })

  app.on('will-quit', () => {
    clearDesktopWatch()
    if (!sessionEnding) handDesktopBack()
    shellActive = false
    destroyTray()
    globalShortcut.unregisterAll()
    winkey.stop()
    nowPlaying.stop()
    desktopClick.stop()
    bar.stop()
    keyboard.stop()
    pointer.stop()
    controller.stop()
    padFeed.stop()
    clearInterval(padChargeTimer)
    padChargeTimer = null
    gamepad.stop()
    releaseTaskbar()
    windowList.stop()
    netstarRemote.stop()
    toast.clear()
    // The Escapes wallpaper host, the shipped programs and the extension apps run on this Electron
    // and detach from the launcher's life, so they are stopped here: no Electron process of ours is
    // left behind after the launcher exits. A session that is ending needs no sweep: Windows closes
    // every process in it, and starting PowerShell would only hold the sign-out up.
    if (!sessionEnding) netstarPrograms.stopPrograms()
    // A PC left pointing at a proxy that is no longer there would have no web at all, so the setting
    // is put back before the process goes. stopNow is the same restoring as stop, without the await
    // this last handler cannot use.
    adultProxy.stopNow()
  })

  // The paths that never reach will-quit — a closed console, a crash, a failed start — put the
  // setting back, give the taskbar back and stop the launcher's Electron programs too. A normal
  // quit has already done all of this in will-quit: the taskbar and stopNow calls do nothing twice,
  // and stopPrograms sweeps once. Releasing the taskbar also clears the state file, so the watchdog
  // sees a normal release and does not sweep a second time. A session that is ending skips the
  // sweep here as it does there, so sign-out is not held up.
  process.on('exit', () => {
    adultProxy.stopNow()
    if (sessionEnding) return
    releaseTaskbar()
    netstarPrograms.stopPrograms()
  })
}
