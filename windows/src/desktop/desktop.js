'use strict'

const api = window.netstar
const input = document.getElementById('search')
const gridEl = document.getElementById('grid')
const homeEl = document.querySelector('.home')
const homeTitleSection = document.getElementById('home-title-section')
const homeTitleTile = document.getElementById('home-title-tile')

// The console view names the plate under the pointer or the pad, as a line under the chips it belongs
// to. The plates on that screen carry no names of their own, so the name is read here.
function setHomeTitleTile(tile) {
  if (!homeTitleTile) return
  const name = tile && tile.querySelector ? tile.querySelector('.tile-name') : null
  // The line keeps its place when there is no name, so the grid never moves as the pointer passes
  // from one plate to the next: only the words under the chips change.
  homeTitleTile.textContent = name ? name.textContent.trim().replace(/\s+/g, ' ') : ''
}

// The dock of NetStar Shell's own programs sits over the bottom of the launcher, so the home screen gives up
// the room the dock takes: the shelves end above it and no plate is ever drawn behind it.
function syncDockSpace() {
  const bar = parseFloat(getComputedStyle(document.body).paddingBottom) || 0
  const room = programsEl && !programsEl.hidden ? window.innerHeight - bar - programsEl.getBoundingClientRect().top : 0
  document.documentElement.style.setProperty('--dock-space', Math.max(0, Math.round(room + 10)) + 'px')
}
const gridRuleEl = document.getElementById('grid-rule')
const webGamesGrid = document.getElementById('web-games-grid')
const webGridRuleEl = document.getElementById('web-grid-rule')
const gameFiltersEl = document.getElementById('game-filters')
const webFiltersEl = document.getElementById('web-filters')
const webKindButtons = Array.from(document.querySelectorAll('#web-filters .game-filter'))
const webSortsEl = document.getElementById('web-sorts')
const webSortListEl = document.getElementById('web-sort-list')
const gameCategoriesEl = document.getElementById('game-categories')
const appCategoriesEl = document.getElementById('app-categories')
const appsFiltersEl = document.getElementById('apps-filters')
const appsKindButtons = Array.from(document.querySelectorAll('#apps-filters .game-filter'))
const webXratedChip = document.querySelector('#web-filters .game-filter[data-kind="xrated"]')
const gameFilterButtons = Array.from(document.querySelectorAll('#game-filters .game-filter'))
const webCategoryEl = document.getElementById('web-category')
const webCategoryButton = document.getElementById('web-category-button')
const webCategoryMenu = document.getElementById('web-category-menu')
const webCategoryLabel = document.getElementById('web-category-label')
const defaultGridEl = document.getElementById('default-grid')
const programsEl = document.getElementById('programs')
const emptyEl = document.getElementById('empty')
const gamesNoteEl = document.getElementById('games-note')
const gameForm = document.getElementById('game-form')
const addPcGame = document.getElementById('add-pc-game')
const gameError = document.getElementById('game-error')
const editKindRow = document.getElementById('edit-kind-row')
const editCategoryRow = document.getElementById('edit-category-row')
const editCategorySelect = document.getElementById('edit-category')
const editSiteKind = document.getElementById('edit-site-kind')
const editXratedOption = editSiteKind.querySelector('option[value="xrated"]')
const editPlatformRow = document.getElementById('edit-platform-row')
const editPlatform = document.getElementById('edit-platform')
const powerButton = document.getElementById('power')
const powerMenu = document.getElementById('power-menu')
const addButton = document.getElementById('add')
const addWrap = addButton.parentElement
const addMenu = document.getElementById('add-menu')
const siteForm = document.getElementById('site-form')
const gameKinds = document.getElementById('game-kinds')
const gamePanel = document.getElementById('game-panel')
const gameBack = document.getElementById('game-back')
const gameWebForm = document.getElementById('game-web-form')
const gameWebUrl = document.getElementById('game-web-url')
const gameWebName = document.getElementById('game-web-name')
const gamePcForm = document.getElementById('game-pc-form')
const gameKindNote = document.getElementById('game-kind-note')
const addWebKind = document.getElementById('add-web-kind')
const artRow = document.getElementById('art-row')
const editArtLookup = document.getElementById('edit-art-lookup')
const editScrape = document.getElementById('edit-scrape')
const scrapePanel = document.getElementById('scrape-panel')
const scrapeQuery = document.getElementById('scrape-query')
const scrapeSearch = document.getElementById('scrape-search')
const scrapeNote = document.getElementById('scrape-note')
const scrapeResults = document.getElementById('scrape-results')
const artNote = document.getElementById('art-note')
const artNoteText = document.getElementById('art-note-text')
const artNoteButton = document.getElementById('art-note-button')
const appForm = document.getElementById('app-form')
const appKinds = document.getElementById('app-kinds')
const appPanel = document.getElementById('app-panel')
const appBack = document.getElementById('app-back')
const programForm = document.getElementById('program-form')
const addProgramKind = document.getElementById('add-program-kind')
const addWebappKind = document.getElementById('add-webapp-kind')
const appError = document.getElementById('app-error')
const appName = document.getElementById('app-name')
const webappForm = document.getElementById('webapp-form')
const webappUrl = document.getElementById('webapp-url')
const webappName = document.getElementById('webapp-name')
const webappError = document.getElementById('webapp-error')
const appCategorySelect = document.getElementById('app-category')
const webappCategorySelect = document.getElementById('webapp-category')
const siteUrl = document.getElementById('site-url')
const siteName = document.getElementById('site-name')
const siteKind = document.getElementById('site-kind')
const siteXratedOption = siteKind.querySelector('option[value="xrated"]')
const siteType = document.getElementById('site-type')
const editSiteType = document.getElementById('edit-site-type')
const siteError = document.getElementById('site-error')
const editForm = document.getElementById('edit-form')
const editTitle = document.getElementById('edit-title')
const editName = document.getElementById('edit-name')
const editUrl = document.getElementById('edit-url')
const editTargetRow = document.getElementById('edit-target-row')
const editGuardRow = document.getElementById('edit-guard-row')
const editPadGuard = document.getElementById('edit-pad-guard')
const editTarget = document.getElementById('edit-target')
const editBrowse = document.getElementById('edit-browse')
const editIconPreview = document.getElementById('edit-icon-preview')
const editIconChoose = document.getElementById('edit-icon-choose')
const editIconReset = document.getElementById('edit-icon-reset')
const editError = document.getElementById('edit-error')
const editRemove = document.getElementById('edit-remove')
const editCancel = document.getElementById('edit-cancel')
const tabApps = document.getElementById('tab-apps')
const tabExtensions = document.getElementById('tab-extensions')
const tabWeb = document.getElementById('tab-web')
const tabGaming = document.getElementById('tab-gaming')
const tabShop = document.getElementById('tab-shop')
const tabEmulation = document.getElementById('tab-emulation')
const tabMedia = document.getElementById('tab-media')
const shopFiltersEl = document.getElementById('shop-filters')
const emulationFiltersEl = document.getElementById('emulation-filters')
// The library's third column: the cover and the file facts of the game that is in focus.
const retroDetailsEl = document.getElementById('retro-details')
const settingsButton = document.getElementById('settings-button')
const explorerButton = document.getElementById('explorer-button')
const settingsView = document.getElementById('settings')
const settingsBack = document.getElementById('settings-back')
const settingsNav = settingsView.querySelector('.settings-nav')
// Only the Settings sheet's own tabs and panes: the Disc sheet reuses the same classes.
const settingsTabs = Array.from(settingsView.querySelectorAll('.settings-tab'))
const settingsPanes = Array.from(settingsView.querySelectorAll('.settings-pane'))
const settingsBody = document.querySelector('.settings-body')
const settingsHeading = document.getElementById('settings-heading')
const settingsSubtitle = document.getElementById('settings-subtitle')
// The Disc Loader / Disc Builder sheet, built into the launcher like Settings.
const discView = document.getElementById('disc')
const discBody = discView.querySelector('.disc-body')
const discTabs = Array.from(document.querySelectorAll('.disc-tab'))
const discPanes = Array.from(document.querySelectorAll('.disc-pane'))
const discBack = document.getElementById('disc-back')
const discHeading = document.getElementById('disc-heading')
const discSubtitle = document.getElementById('disc-subtitle')
const discList = document.getElementById('disc-list')
const discLoaderScroll = document.getElementById('disc-loader-scroll')
const discSearch = document.getElementById('disc-search')
const discSearchClear = document.getElementById('disc-search-clear')
const discNoMatch = document.getElementById('disc-nomatch')
const discEmpty = document.getElementById('disc-empty')
const discStatus = document.getElementById('disc-status')
const discRefresh = document.getElementById('disc-refresh')
const discLoaderSub = document.getElementById('disc-loader-sub')
const discNativeNote = document.getElementById('disc-native-note')
const discNativeEmulator = document.getElementById('disc-native-emulator')
const discNativeStart = document.getElementById('disc-native-start')
const discJob = document.getElementById('disc-job')
const discSource = document.getElementById('disc-source')
const discOutputRow = document.getElementById('disc-output-row')
const discOutput = document.getElementById('disc-output')
const discDriveRow = document.getElementById('disc-drive-row')
const discDrive = document.getElementById('disc-drive')
const discLabel = document.getElementById('disc-label')
const discRun = document.getElementById('disc-run')
const discForce = document.getElementById('disc-force')
const discConfirmRow = document.getElementById('disc-confirm-row')
const discConfirm = document.getElementById('disc-confirm')
const discToolsLine = document.getElementById('disc-tools')
const discGetTools = document.getElementById('disc-get-tools')
const discPickSource = document.getElementById('disc-pick-source')
const discPickOutput = document.getElementById('disc-pick-output')
const discBuilderStatus = document.getElementById('disc-builder-status')
const discBuilderGuide = document.getElementById('disc-builder-guide')
const discPlatformKeys = document.getElementById('disc-platform-keys')
const discLog = document.getElementById('disc-log')
const discCollectionDialog = document.getElementById('disc-collection-dialog')
const discCollectionTitle = document.getElementById('disc-collection-title')
const discCollectionNote = document.getElementById('disc-collection-note')
const discPickAll = document.getElementById('disc-pick-all')
const discPickCount = document.getElementById('disc-pick-count')
const discPickList = document.getElementById('disc-pick-list')
const discInstallSelected = document.getElementById('disc-install-selected')
const discInstallWhole = document.getElementById('disc-install-whole')
const discCollectionClose = document.getElementById('disc-collection-close')
const discReplaceDialog = document.getElementById('disc-replace-dialog')
const discReplaceTitle = document.getElementById('disc-replace-title')
const discReplaceNote = document.getElementById('disc-replace-note')
const discReplaceYes = document.getElementById('disc-replace-yes')
const discReplaceSkip = document.getElementById('disc-replace-skip')
const discReplaceCancel = document.getElementById('disc-replace-cancel')
const apiForm = document.getElementById('api-form')
const apiNote = document.getElementById('api-note')
const xratedChip = document.querySelector('.game-filter[data-filter="xrated"]')
const parentalEnabled = document.getElementById('parental-enabled')
const parentalPin = document.getElementById('parental-pin')
const parentalNewPin = document.getElementById('parental-new-pin')
const parentalPinEntry = document.getElementById('parental-pin-entry')
const parentalPinDots = document.getElementById('parental-pin-dots')
const parentalNewPinEntry = document.getElementById('parental-new-pin-entry')
const parentalNewPinDots = document.getElementById('parental-new-pin-dots')

// The PIN has no box: the row is a button that opens the digits pad, and the dots are all it shows. The
// field behind it is off screen and only takes the digits the pad sends, so a PIN is never drawn.
function renderPinRow(row, input, dots, empty) {
  const count = input.value.length
  dots.textContent = count ? '•'.repeat(count) : empty
  dots.classList.toggle('empty', !count)
  row.setAttribute('aria-label', count ? `${count} digits entered` : empty)
}

// The row lights while its pad is up, since the focus itself sits in the field that is off screen.
function focusPinPad(row, input) {
  for (const other of [parentalPinEntry, parentalNewPinEntry]) other.classList.remove('active')
  row.classList.add('active')
  input.focus()
  if (api && typeof api.showKeyboard === 'function') api.showKeyboard('pin')
}
const parentalNote = document.getElementById('parental-note')
const parentalStatus = document.getElementById('parental-status')
const parentalSave = document.getElementById('parental-save')
const parentalRemove = document.getElementById('parental-remove')
const apiIgdbId = document.getElementById('api-igdb-id')
const apiIgdbSecret = document.getElementById('api-igdb-secret')
const apiRealDebridToken = document.getElementById('api-real-debrid-token')
const apiRetroUsername = document.getElementById('api-retro-username')
const apiRetroKey = document.getElementById('api-retro-key')
const apiGithubToken = document.getElementById('api-github-token')
const apiTmdbKey = document.getElementById('api-tmdb-key')
const apiTmdbToken = document.getElementById('api-tmdb-token')
const apiTvdbKey = document.getElementById('api-tvdb-key')
const apiAnilistToken = document.getElementById('api-anilist-token')
const apiStashdbKey = document.getElementById('api-stashdb-key')
const apiTheporndbToken = document.getElementById('api-theporndb-token')
const linkDevices = document.getElementById('link-devices')
const linkRemoveAll = document.getElementById('link-remove-all')
const linkNote = document.getElementById('link-note')
const linkPing = document.getElementById('link-ping')
const linkClipNote = document.getElementById('link-clip-note')
const netAddress = document.getElementById('net-address')
const netCopy = document.getElementById('net-copy')
const netQr = document.getElementById('net-qr')
const netAppQr = document.getElementById('net-app-qr')
const netAppUrl = document.getElementById('net-app-url')
const netAppBuild = document.getElementById('net-app-build')
const netAppCheck = document.getElementById('net-app-check')
const netAppCopy = document.getElementById('net-app-copy')
const netCode = document.getElementById('net-code')
const netNewCode = document.getElementById('net-new-code')
const netLocalNote = document.getElementById('net-local-note')
const ledColourGrid = document.getElementById('led-colour-grid')
const ledColourValue = document.getElementById('led-colour-value')
const ledColourPreview = document.getElementById('led-colour-preview')
const ledRed = document.getElementById('led-red')
const ledGreen = document.getElementById('led-green')
const ledBlue = document.getElementById('led-blue')
const ledRedValue = document.getElementById('led-red-value')
const ledGreenValue = document.getElementById('led-green-value')
const ledBlueValue = document.getElementById('led-blue-value')
const ledDots = document.getElementById('led-dots')
const ledNote = document.getElementById('led-note')
const ledProfileNote = document.getElementById('led-profile-note')
const ledReset = document.getElementById('led-reset')
const pointerEnabled = document.getElementById('pointer-enabled')
const pointerSpeed = document.getElementById('pointer-speed')
const pointerSpeedValue = document.getElementById('pointer-speed-value')
const pointerDeadzone = document.getElementById('pointer-deadzone')
const pointerDeadzoneValue = document.getElementById('pointer-deadzone-value')
const pointerCurve = document.getElementById('pointer-curve')
const pointerCurveValue = document.getElementById('pointer-curve-value')
const pointerScroll = document.getElementById('pointer-scroll')
const pointerScrollValue = document.getElementById('pointer-scroll-value')
const pointerSpin = document.getElementById('pointer-spin')
const pointerSpinValue = document.getElementById('pointer-spin-value')
const triggerModeLeft = document.getElementById('trigger-mode-left')
const triggerStrengthLeft = document.getElementById('trigger-strength-left')
const triggerStrengthLeftValue = document.getElementById('trigger-strength-left-value')
const triggerModeRight = document.getElementById('trigger-mode-right')
const triggerStrengthRight = document.getElementById('trigger-strength-right')
const triggerStrengthRightValue = document.getElementById('trigger-strength-right-value')
const uiFontSelect = document.getElementById('ui-font')
const menuEl = document.getElementById('menu')
const menuStartEl = document.getElementById('menu-start')
const menuPanesEl = document.getElementById('menu-panes')
const menuBack = document.getElementById('menu-back')
const menuKindSelect = document.getElementById('menu-kind-select')
const menuCategorySelect = document.getElementById('menu-category-select')
const menuSortsEl = document.getElementById('menu-sorts')
const menuSortSelect = document.getElementById('menu-sort-select')
const menuEntriesEl = document.getElementById('menu-entries')
// The column the menu's entries scroll in: the menu view's shelf, where the grid view's .home is.
const menuBody = menuEntriesEl ? menuEntriesEl.closest('.menu-body') : null
const menuEmpty = document.getElementById('menu-empty')
// Theme → Theme colour: one hundred and twenty-eight swatches, each one colour blended through three
// tones of itself.
const paletteSwatches = document.getElementById('palette-swatches')
const paletteShades = document.getElementById('palette-shades')
const backdropDim = document.getElementById('backdrop-dim')
const backdropDimValue = document.getElementById('backdrop-dim-value')
const backdropImagePreview = document.getElementById('backdrop-image-preview')
const backdropImageName = document.getElementById('backdrop-image-name')
const backdropImageBrowse = document.getElementById('backdrop-image-browse')
const backdropImageClear = document.getElementById('backdrop-image-clear')
const backdropBlur = document.getElementById('backdrop-blur')
const backdropBlurValue = document.getElementById('backdrop-blur-value')
const controllerStatus = document.getElementById('controller-status')
const aboutVersion = document.getElementById('about-version')
const aboutElectron = document.getElementById('about-electron')
const gamingRomsRoot = document.getElementById('gaming-roms-root')
const gamingEmulatorsRoot = document.getElementById('gaming-emulators-root')
const gamingRomsChange = document.getElementById('gaming-roms-change')
const gamingEmulatorsChange = document.getElementById('gaming-emulators-change')
const gamingPools = document.getElementById('gaming-pools')
const emuBiosPath = document.getElementById('emu-bios-path')
const emuBiosChange = document.getElementById('emu-bios-change')
const emuNote = document.getElementById('emu-note')
const emuPlatforms = document.getElementById('emu-platforms')
const mediaFolderList = document.getElementById('media-folders')
const mediaAddFolder = document.getElementById('media-add-folder')
const mediaRescanButton = document.getElementById('media-rescan')
const retroForm = document.getElementById('retro-form')
const retroNote = document.getElementById('retro-note')
const gamingPoolAdd = document.getElementById('gaming-pool-add')
const gamingPathsNote = document.getElementById('gaming-paths-note')
const startIconsEl = document.getElementById('start-icons')
const startImagePreview = document.getElementById('start-image-preview')
const startImageName = document.getElementById('start-image-name')
const startImageBrowse = document.getElementById('start-image-browse')
const startImageClear = document.getElementById('start-image-clear')
const wifiStatus = document.getElementById('wifi-status')
const wifiDetail = document.getElementById('wifi-detail')
const wifiScan = document.getElementById('wifi-scan')
const wifiDisconnect = document.getElementById('wifi-disconnect')
const wifiRadio = document.getElementById('wifi-radio')
const wifiNote = document.getElementById('wifi-note')
const wifiNetworks = document.getElementById('wifi-networks')
const wifiPassword = document.getElementById('wifi-password')
const wifiPasswordTitle = document.getElementById('wifi-password-title')
const wifiPasswordInput = document.getElementById('wifi-password-input')
const wifiPasswordConnect = document.getElementById('wifi-password-connect')
const wifiPasswordCancel = document.getElementById('wifi-password-cancel')
const wifiPasswordError = document.getElementById('wifi-password-error')
const bluetoothStatus = document.getElementById('bluetooth-status')
const bluetoothDetail = document.getElementById('bluetooth-detail')
const bluetoothRadio = document.getElementById('bluetooth-radio')
const bluetoothScan = document.getElementById('bluetooth-scan')
const bluetoothNote = document.getElementById('bluetooth-note')
const bluetoothDevices = document.getElementById('bluetooth-devices')
const audioOutputStatus = document.getElementById('audio-output-status')
const audioInputStatus = document.getElementById('audio-input-status')
const audioOutputDevices = document.getElementById('audio-output-devices')
const audioInputDevices = document.getElementById('audio-input-devices')
const audioOutputVolume = document.getElementById('audio-output-volume')
const audioInputVolume = document.getElementById('audio-input-volume')
const audioOutputLevel = document.getElementById('audio-output-level')
const audioInputLevel = document.getElementById('audio-input-level')
const audioOutputMute = document.getElementById('audio-output-mute')
const audioInputMute = document.getElementById('audio-input-mute')
const displayStatus = document.getElementById('display-status')
const displayMonitors = document.getElementById('display-monitors')
const displayNote = document.getElementById('display-note')
const displayBrightness = document.getElementById('display-brightness')
const displayBrightnessValue = document.getElementById('display-brightness-value')
const displayBrightnessNote = document.getElementById('display-brightness-note')
const powerStatus = document.getElementById('power-status')
const powerDetail = document.getElementById('power-detail')
const powerPlans = document.getElementById('power-plans')
const powerActions = document.getElementById('power-actions')
const kioskToggle = document.getElementById('kiosk-toggle')
const kioskNote = document.getElementById('kiosk-note')
const soundsToggle = document.getElementById('sounds-toggle')
const forceViewSelect = document.getElementById('force-view')
const padBatteryEl = document.getElementById('pad-battery')
const netstarDisplay = document.getElementById('netstar-display')
const pointerSize = document.getElementById('pointer-size')
const pointerMotion = document.getElementById('pointer-motion')
const pointerShapes = document.getElementById('pointer-shapes')
const searchGrid = document.getElementById('search-grid')
const mediaGrid = document.getElementById('media-grid')
const pinDialog = document.getElementById('pin-dialog')
const pinForm = document.getElementById('pin-form')
const pinTitle = document.getElementById('pin-title')
const pinNote = document.getElementById('pin-note')
const pinInput = document.getElementById('pin-input')
const pinError = document.getElementById('pin-error')
const pinCancel = document.getElementById('pin-cancel')
const autostartToggle = document.getElementById('autostart-toggle')
const autostartNote = document.getElementById('autostart-note')
const profileExport = document.getElementById('profile-export')
const profileImport = document.getElementById('profile-import')
const profileNote = document.getElementById('profile-note')
const profileList = document.getElementById('profile-list')
const profileListNote = document.getElementById('profile-list-note')
const profileNewName = document.getElementById('profile-new-name')
const profileNewColor = document.getElementById('profile-new-color')
const profileNewIcon = document.getElementById('profile-new-icon')
const profileNewRole = document.getElementById('profile-new-role')
const profileNewPin = document.getElementById('profile-new-pin')
const profileNewAdd = document.getElementById('profile-new-add')
const profileAsk = document.getElementById('profiles-ask')
const aboutBuild = document.getElementById('about-build')
const aboutRamUsed = document.getElementById('about-ram-used')
const aboutRamFree = document.getElementById('about-ram-free')
const aboutRamTotal = document.getElementById('about-ram-total')
const aboutVramUsed = document.getElementById('about-vram-used')
const aboutVramPc = document.getElementById('about-vram-pc')
const aboutGpu = document.getElementById('about-gpu')
const aboutWindows = document.getElementById('about-windows')
const aboutUptime = document.getElementById('about-uptime')
const updateCheck = document.getElementById('update-check')
const updateOpen = document.getElementById('update-open')
const updatePage = document.getElementById('update-page')
const updateNote = document.getElementById('update-note')
const logsOpen = document.getElementById('logs-open')
const diagnosticsCopy = document.getElementById('diagnostics-copy')
const diagnosticsNote = document.getElementById('diagnostics-note')

let wifiState = {}
let bluetoothState = {}
let pendingWifi = null
let wifiScanning = false
let bluetoothScanning = false
let audioState = { output: { devices: [], level: 0, mute: false }, input: { devices: [], level: 0, mute: false } }
let powerState = { battery: null, plans: [], active: '' }
let powerActionsBuilt = false
let windowedMode = false
// The folders Games and the emulators are read from, as the Advanced pane last showed them.
let gamingPathsState = null

const POWER_ACTIONS = [
  { id: 'lock', label: 'Lock' },
  { id: 'sleep', label: 'Sleep' },
  { id: 'signout', label: 'Sign out' },
  { id: 'restart', label: 'Restart' },
  { id: 'shutdown', label: 'Shut down', danger: true },
]

// Closing NetStar Shell is safe now that Explorer is always the shell underneath: the bar hands the
// taskbar back and the desktop is still there, so the way out is offered whether or not there is a
// tray icon to quit from. Kiosk mode is the one thing that takes it away again.
function powerActionList() {
  if (prefs.kiosk) return POWER_ACTIONS
  return [...POWER_ACTIONS, { id: 'exit', label: 'Exit Launcher' }]
}

// Kiosk mode is the one preference that changes a menu rather than the look, so its switch says what
// it will do next and the power menus are rebuilt the moment it changes.
function renderKiosk() {
  if (!kioskToggle) return
  kioskToggle.textContent = prefs.kiosk ? 'Turn off kiosk mode' : 'Turn on kiosk mode'
  kioskNote.textContent = prefs.kiosk
    ? 'Kiosk mode is on: the power menu has no Exit Launcher, so the bar stays up until this switch is turned off.'
    : 'Kiosk mode hides Exit Launcher from the power menu, so the bar cannot be closed from the launcher itself. Everything else stays usable, and this switch turns it back off.'
}

function renderSounds() {
  if (!soundsToggle) return
  soundsToggle.textContent = prefs.sounds ? 'Turn sounds off' : 'Turn on sounds'
}

function renderForceView() {
  if (!forceViewSelect) return
  forceViewSelect.value = prefs.viewStyle || 'auto'
}

// Four controller slots at the header's top left corner: the charge each pad reports through SDL. A
// pad that reports nothing keeps its place with a dash, a cabled pad is marked, and a free slot stays
// faint. The four spots are always drawn, so the strip holds still as pads come and go.
const PAD_SLOTS = 4

function renderPadBattery(pads) {
  if (!padBatteryEl) return
  const list = Array.isArray(pads) ? pads.slice(0, PAD_SLOTS) : []
  padBatteryEl.textContent = ''
  padBatteryEl.hidden = false
  for (let index = 0; index < PAD_SLOTS; index += 1) {
    const pad = list[index]
    const slot = document.createElement('span')
    slot.className = 'pad-slot'
    slot.append(icon('sports_esports'))
    if (!pad) {
      slot.classList.add('empty')
      slot.setAttribute('aria-hidden', 'true')
    } else {
      const value = document.createElement('span')
      value.textContent = pad.percent === null || pad.percent === undefined ? '—' : `${Math.round(pad.percent)}%`
      slot.append(value)
      const words =
        pad.percent === null || pad.percent === undefined
          ? pad.state === 'wired'
            ? 'on the cable'
            : 'charge unknown'
          : `${Math.round(pad.percent)}%${pad.state === 'charging' ? ', charging' : pad.state === 'full' ? ', full' : ''}`
      slot.setAttribute('aria-label', `${pad.name}: ${words}`)
      if (pad.state === 'wired') slot.classList.add('wired')
      if (pad.percent !== null && pad.percent !== undefined && pad.percent <= 20 && pad.state !== 'charging') {
        slot.classList.add('low')
      }
    }
    padBatteryEl.append(slot)
  }
}

async function refreshPadBattery() {
  if (!padBatteryEl || !api || typeof api.controllerBattery !== 'function') return
  if (document.visibilityState !== 'visible') return
  try {
    renderPadBattery(await api.controllerBattery())
  } catch {
    // the last reading stands until the next look
  }
}

// A library result lands in one place, whether it came from a scan, an added folder or a removed one.
function setMediaResult(result) {
  mediaFolders = Array.isArray(result && result.folders) ? result.folders : mediaFolders
  mediaItems = Array.isArray(result && result.items) ? result.items : mediaItems
  mediaLoaded = true
  if (tab === 'media') render()
}

// The Media folders field: the folders the library reads, each with the way to take it out again.
async function renderMediaFolders() {
  if (!mediaFolderList) return
  if (!api) return
  if (!mediaLoaded) await loadMedia()
  mediaFolderList.textContent = ''
  if (mediaFolders.length === 0) {
    const row = document.createElement('li')
    row.className = 'emu-platform'
    const note = document.createElement('span')
    note.className = 'emu-platform-name'
    note.textContent = 'No media folders yet.'
    row.append(note)
    mediaFolderList.append(row)
    return
  }
  for (const folder of mediaFolders) {
    const row = document.createElement('li')
    row.className = 'emu-platform'
    const name = document.createElement('span')
    name.className = 'emu-platform-name'
    name.textContent = folder
    const remove = document.createElement('button')
    remove.type = 'button'
    remove.className = 'setting-button'
    remove.textContent = 'Remove'
    remove.addEventListener('click', async () => {
      setMediaResult(await api.mediaRemove(folder))
      renderMediaFolders()
    })
    row.append(name, remove)
    mediaFolderList.append(row)
  }
}

mediaAddFolder.addEventListener('click', async () => {
  if (!api || typeof api.mediaAdd !== 'function') return
  setMediaResult(await api.mediaAdd())
  renderMediaFolders()
})

mediaRescanButton.addEventListener('click', async () => {
  if (!api || typeof api.mediaRescan !== 'function') return
  setMediaResult(await api.mediaRescan())
  renderMediaFolders()
})

// Both places that draw the actions come from the same list, so both are rebuilt together.
function refreshPowerActions() {
  buildPowerMenu()
  powerActions.textContent = ''
  powerActionsBuilt = false
  buildPowerActions()
}

kioskToggle.addEventListener('click', async () => {
  const turningOn = !prefs.kiosk
  // With a parental PIN in use, the kiosk switch is behind the same PIN as the shelf: otherwise the
  // one control that hides Exit NetStar Launcher could be changed by the person it is meant to keep in.
  if (api && typeof api.parental === 'function') {
    let saved = null
    try {
      saved = await api.parental()
    } catch {
      saved = null
    }
    if (saved && saved.pinSet) {
      const ok = await askPin({
        title: turningOn ? 'Turn on kiosk mode' : 'Turn off kiosk mode',
        note: 'Enter the parental PIN to change kiosk mode. A opens the keypad.',
        mode: 'check',
      })
      if (!ok) return
    }
  }
  await savePrefs({ kiosk: turningOn })
  refreshPowerActions()
})

soundsToggle.addEventListener('click', async () => {
  await savePrefs({ sounds: !prefs.sounds })
})

// A forced view holds the launcher in the one picked; Automatic gives the choice back to the
// controller. The launcher asks the shell for its view on the next preferences broadcast, so a pick
// moves it straight away.
forceViewSelect.addEventListener('change', async () => {
  await savePrefs({ viewStyle: forceViewSelect.value })
})

let sites = []
let webApps = []
let apps = []
// The extensions people wrote, read from their own folder: they stand on the Extensions tab, not
// in the Applications list.
let extensions = []
let games = []
let defaultVisible = []
let webVisible = []
let addedVisible = []
let programsVisible = []
let webGames = []
let myGames = []
let platformChoices = null
let loaded = false
// The Media Center: the folders the user picked and the films found in them, read once per session
// and read again only when the folders change or the user asks.
let mediaItems = []
let mediaFolders = []
let mediaLoaded = false
let artLookupRunning = false
// The kind chip pressed on the Games tab: the stores, since there is no "everything" view.
let gameFilter = 'store'
// Whether the keyboard's global search is up: it is the only thing this screen shows while it is.
let searchOpen = false
// The category the Games category strip is showing, kept so a return to the strip comes back to the
// category it was left on.
let standaloneCategory = 'action'
// The chip pressed on the Hubs tab: video first, since that is most of what ships.
let webFilter = 'video'
// Which sort of the pressed Hubs kind the grid is showing, or '' for a kind that has no
// sorts (Social, Cloud). There is no "All": the drop-down is a choice of one, and this is it.
let webSort = ''
// The chip pressed on the Applications tab: the programs on this PC, not the web applications.
let appsFilter = 'native'
// The category each Applications chip is showing down its strip. They are kept apart so switching
// chip comes back to the category that chip was left on.
let nativeCategory = 'work'
let webAppsCategory = 'work'
// Whether the Adult section belongs on the Games tab at all: it is there only while a PIN is set and
// the switch in Settings is off.
let xratedVisible = false
// The chip being on the tab is not the same as the shelf being open: a session unlock, entered at
// the chip, lasts while the launcher is in use and is what actually shows the tiles.
let xratedUnlocked = false
// The gate the site and game lists were read under. Both are built without the Adult entries while
// it is shut, so a list can only be trusted for the state it was fetched in.
let listsGate = false
let displayChoices = []
let aboutInfo = null
let pinResolve = null
let pinSuccess = null
let pinBusy = false
let padFocus = null
let editing = null
let tab = 'gaming' // Games is the launcher's front page
// The menu's kind: empty on its first screen of kinds, then the kind whose panes are open.
let menuKind = ''

// The pad's lights: a lightbar colour and a five-bit dot pattern, matching electron/leds.js.
const DEFAULT_LEDS = { colour: '#0000ff', pattern: 0x04 }
// The lightbar picker is swatches and three sliders rather than an OS colour dialog, so a pad can
// work it. The presets cover the usual controller colours; the sliders give any value.
const LED_PRESETS = [
  '#ffffff',
  '#ff3b30',
  '#ff9500',
  '#ffd60a',
  '#a3e635',
  '#34c759',
  '#00e5d0',
  '#32ade6',
  '#0000ff',
  '#5856d6',
  '#af52de',
  '#ff2d55',
  '#ff5c8a',
  '#ffb3c7',
  '#8e8e93',
  '#000000',
]
let leds = { ...DEFAULT_LEDS }
let ledTimer = null
let ledsMirrored = false

// The controller pointer: the left stick and triggers driving the desktop mouse, and its feel.
// The mapping itself lives in electron/pointer.js; this only holds the saved choices.
let pointer = { enabled: true, speed: 18, deadzone: 0.15, curve: 1.3, scroll: 6, spin: 0.22 }
let pointerTimer = null

// The DualSense trigger motors use a fixed preset each; the virtual Xbox pad cannot forward game
// effects.
let triggerEffects = { left: { mode: 'off', strength: 60 }, right: { mode: 'off', strength: 60 } }
let triggerTimer = null

function matches(item, query) {
  // NetStar Shell's own programs ride on this tab too and have no address to search, so only their name
  // is looked at.
  if (tab === 'web') return item.name.toLowerCase().includes(query) || String(item.url || '').toLowerCase().includes(query)
  // A web game and a manually added game both carry an address worth searching.
  if (item.url) return item.name.toLowerCase().includes(query) || String(item.url).toLowerCase().includes(query)
  // A program's tile shows its shorter label, so searching for what is on the tile finds it.
  const label = String(item.label || '').toLowerCase()
  return item.name.toLowerCase().includes(query) || label.includes(query)
}

const nameCollator = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true })

function alphabetical(list) {
  return list.slice().sort((a, b) => nameCollator.compare(String(a.name || ''), String(b.name || '')))
}

function groupsForTab(view = tab) {
  // Extensions are the user's own programs, kept out of this repository: the tab lists every folder
  // the Extensions folder holds, and nothing else.
  if (view === 'extensions') return { defaults: extensionPrograms(), added: [] }
  if (view === 'web') {
    // The Shopping tab draws the shops the chip pressed names, and nothing else: no cost, no FMHY
    // section, just the kind of shop.
    if (tab === 'shop') {
      const here = (site) => (site.kind || '') === 'shopping' && sortOf(site) === shopFilter
      return {
        defaults: sites.filter((site) => site.builtin && here(site)),
        added: sites.filter((site) => !site.builtin && here(site)),
      }
    }
    // The Entertainment chips split the sites the way the Games chips split the games: a site has one
    // kind, and the chip that is pressed is the only one drawn. A site older stores wrote without a
    // kind is a video site.
    const kindOf = (site) => site.kind || 'video'
    // Inside Adult the type strip narrows it one more step, so a tube never sits beside a booru or
    // a studio. Web applications live on the Applications tab and never on this one.
    const here = (site) =>
      site.section !== 'apps' &&
      kindOf(site) === webFilter &&
      (!sortTable(webFilter).length || sortOf(site) === sortIn(webFilter))
    return {
      defaults: sites.filter((site) => site.builtin && here(site)),
      added: sites.filter((site) => !site.builtin && here(site)),
    }
  }
  if (view === 'apps') {
    // The Applications tab has two chips. Web is only the web applications; Native is the programs —
    // NetStar Shell's own in the rail beside the grid, the permanent ones, and whatever was picked off
    // this PC by hand. Each chip's grid holds one category of that list, chosen down its strip.
    const category = selectedAppCategory()
    const here = (item) => appCategoryOf(item) === category
    if (appsFilter === 'web') return { defaults: [], web: webApps.filter(here), added: [] }
    return {
      defaults: apps.filter((program) => program.permanent && !program.shipped && here(program)),
      added: apps.filter((program) => !program.permanent && here(program)),
    }
  }
  // Games is three groups in order: the launchers and shops NetStar Shell knows, the web games it ships,
  // and the games added by hand. Each group gets its own place in the grid.
  return { defaults: games, web: webGames, added: myGames }
}

// What the Games tab says with nothing to show, in the words of the category its strip is showing
// once the strip has drawn.
// The Emulation top level is the emulated library: a platform ribbon, and the games one platform
// holds. It was a program of its own once, so the library is read from the same files that program
// kept, and a game starts in the same emulator.
let emulation = { platforms: [], slug: '', loaded: false, busy: false }

// The Titles shelf holds every game this PC runs: the standalone ones added by hand, then all the
// emulated platforms the library was read from. "This PC" stands first, so a game that needs no
// emulator is found in the same list as the rest.
const PC_PLATFORM = { slug: 'pc', name: 'Windows', art: '../../assets/apps/windows.svg' }
// The web games are titles as well: they stand beside the emulated platforms and open in the browser.
const WEB_PLATFORM = { slug: 'web', name: 'Web', art: '../../assets/apps/html5.svg' }

// A–Z the way a shelf is read: the numbers of a title are compared as numbers, so 32 comes after 3-D
// rather than after 2.
function byTitle(a, b) {
  return String(a.title || '').localeCompare(String(b.title || ''), undefined, {
    numeric: true,
    sensitivity: 'base',
  })
}

function titlesPlatforms() {
  const pcGames = myGames
    .filter((game) => gameKind(game) === 'standalone')
    .map((game) => ({
      title: game.name || 'Untitled',
      file: String(game.path || '').replace(/^.*[\\/]/, ''),
      path: game.path || '',
      art: game.art || '',
      // The game itself rides along, so the list draws its own tile with its edit and remove pads.
      raw: game,
    }))
  const webTitles = [...webGames, ...myGames.filter((game) => gameKind(game) === 'web')]
    .filter((game) => !game.adult)
    .map((game) => ({
      title: game.name || game.url || 'Untitled',
      file: '',
      path: '',
      art: '',
      url: game.url || '',
      id: game.id,
      builtin: Boolean(game.builtin),
      icon: game.icon || '',
      kind: 'web',
    }))
  // Windows and Web stand first — they are this PC's own shelves — and the emulated platforms follow
  // in the order of their names.
  const platforms = [...emulation.platforms].sort((a, b) =>
    String(a.name || '').localeCompare(String(b.name || ''), undefined, { sensitivity: 'base' }),
  )
  return [
    { ...PC_PLATFORM, games: pcGames.sort(byTitle) },
    { ...WEB_PLATFORM, games: webTitles.sort(byTitle) },
    ...platforms,
  ]
}

function emulationPlatform() {
  const platforms = titlesPlatforms()
  if (!platforms.length) return null
  return platforms.find((platform) => platform.slug === emulation.slug) || platforms[0]
}

function emulationTiles() {
  const platform = emulationPlatform()
  if (!platform) return []
  return [...(platform.games || [])].sort(byTitle).map((game) => ({
    // A game keeps its own id: the launcher starts a web title by the id the catalog gave it, so one
    // the list made up is a game it cannot find.
    id: game.id || `${platform.slug}:${game.path || game.title}`,
    name: game.title || game.file || 'Untitled',
    slug: platform.slug,
    path: game.path || '',
    art: game.art || '',
    url: game.url || '',
    builtin: Boolean(game.builtin),
    icon: game.icon || '',
    raw: game.raw || null,
  }))
}

function emptyEmulationText() {
  if (!emulation.loaded) return emulation.busy ? 'Reading the library…' : 'The library has not been read yet.'
  if (!emulation.platforms.length) {
    return 'No games found. Point Settings → Advanced at the folder your games live in.'
  }
  const shelf = emulationPlatform()
  if (shelf && shelf.slug === PC_PLATFORM.slug) {
    return 'No standalone games on this PC yet. Use + to add one.'
  }
  if (shelf && shelf.slug === WEB_PLATFORM.slug) return 'No web games yet — add one with +'
  return 'That platform has no games on this machine.'
}

// The platform carousel: one card per platform the library holds, in alphabetical order, pressed on
// the one whose games are drawn. A card is the platform's own artwork from the library's set, because
// a column of names cannot be read from the couch.
function renderEmulationChips() {
  if (!emulationFiltersEl) return
  const platforms = titlesPlatforms()
  const signature = platforms.map((platform) => `${platform.slug}:${platform.art}`).join(',')
  if (emulationFiltersEl.dataset.signature !== signature) {
    emulationFiltersEl.textContent = ''
    for (const platform of platforms) {
      const card = document.createElement('button')
      card.className = 'platform-card'
      card.type = 'button'
      card.dataset.emulation = platform.slug
      card.setAttribute('aria-label', platform.name)
      card.title = platform.name
      const mark = () => {
        const logo = document.createElement('span')
        logo.className = 'platform-card-mark'
        const image = document.createElement('img')
        image.src = platform.art
        image.alt = ''
        image.draggable = false
        logo.append(image)
        return logo
      }
      if (platform.slug === PC_PLATFORM.slug) {
        // The PC card is the word Windows with the mark beside it, not a panel of artwork.
        card.classList.add('platform-card-labelled')
        const label = document.createElement('span')
        label.className = 'platform-card-title'
        label.textContent = platform.name
        card.append(label, mark())
      } else if (platform.slug === WEB_PLATFORM.slug) {
        // The web games card is their name over the HTML5 shield, in the words the user reads.
        card.classList.add('platform-card-stacked')
        const label = document.createElement('span')
        label.className = 'platform-card-title'
        label.textContent = 'Web Games'
        card.append(label, mark())
      } else if (platform.art) {
        const art = document.createElement('img')
        art.src = platform.art
        art.alt = ''
        art.draggable = false
        card.append(art)
      } else {
        // A platform the artwork set does not cover still has to be reachable: its name stands in.
        card.classList.add('platform-card-text')
        card.textContent = platform.name
      }
      card.addEventListener('click', () => {
        emulation.slug = platform.slug
        applyFilter()
        // A platform opens on its first game, not wherever the last one was left: 500 games scrolled
        // down to is the middle of a list nobody asked for.
        if (homeEl) homeEl.scrollTop = 0
      })
      // The card that takes focus is the middle of the three on screen, so there is always one above
      // and one below to move to and the list rolls under it.
      card.addEventListener('focus', () => rollPlatformCard(card))
      emulationFiltersEl.append(card)
    }
    emulationFiltersEl.dataset.signature = signature
  }
  const pressed = emulationPlatform()
  for (const card of emulationFiltersEl.querySelectorAll('.platform-card')) {
    card.setAttribute('aria-pressed', String(Boolean(pressed) && card.dataset.emulation === pressed.slug))
  }
  // The strip fades at an edge that has platforms past it, so a pad user sees there are more.
  syncSortCue(emulationFiltersEl)
}

// Three cards fill the band, and the card with focus is the middle one: the list moves as focus steps
// through it, or only the three on screen could ever be reached. The pointer does not move this list:
// the left stick drives the cursor, so a hand on the stick would walk the list by itself. The wheel
// still scrolls it, and so does the right stick.
function rollPlatformCard(card) {
  const strip = emulationFiltersEl
  if (!strip || strip.hidden || !card) return
  const middle = (strip.clientHeight - card.offsetHeight) / 2
  const most = Math.max(0, strip.scrollHeight - strip.clientHeight)
  const target = Math.max(0, Math.min(card.offsetTop - middle, most))
  if (Math.abs(strip.scrollTop - target) < 1) return
  strip.scrollTop = target
  syncSortCue(strip)
}

// A file's size in the words a person reads: one number and its unit, never a count of bytes.
function fileSize(bytes) {
  const size = Number(bytes)
  if (!Number.isFinite(size) || size <= 0) return '—'
  if (size < 1024) return `${Math.round(size)} B`
  const kilobytes = size / 1024
  if (kilobytes < 1024) return `${Math.round(kilobytes)} KB`
  return `${(kilobytes / 1024).toFixed(1)} MB`
}

function retroFact(label, value) {
  const row = document.createElement('div')
  const term = document.createElement('dt')
  term.textContent = label
  const detail = document.createElement('dd')
  detail.textContent = value
  row.append(term, detail)
  return row
}

// What the details column is showing, so a hover that lands on the tile it already shows costs
// nothing, and an answer about the file arrives only for the game still in the column.
let detailsKey = ''

function hideDetails() {
  if (!retroDetailsEl) return
  retroDetailsEl.hidden = true
  retroDetailsEl.textContent = ''
  detailsKey = ''
  document.body.classList.remove('has-details')
}

// The details column: the cover in IGDB's shape, the name, the platform, and the game's own facts —
// the file on this PC with its folder, size and date, or the address a web game opens.
function renderDetails(tile) {
  if (!retroDetailsEl) return
  const filePath = tile ? String(tile.dataset.path || '') : ''
  const address = tile ? String(tile.dataset.url || '') : ''
  const key = filePath || address
  if (!key) {
    hideDetails()
    return
  }
  document.body.classList.add('has-details')
  retroDetailsEl.hidden = false
  if (key === detailsKey) return
  detailsKey = key

  // A web title has no box: its address is all the launcher knows about it, so no cover is drawn.
  const art = String(tile.dataset.art || '')
  const box = address && !filePath ? null : document.createElement('div')
  if (box) {
    box.className = 'retro-cover'
    if (art) {
      const image = document.createElement('img')
      image.alt = ''
      image.decoding = 'async'
      image.src = art
      box.append(image)
    } else {
      // No cover yet: the name's first letter stands in for it, drawn at the plate's own size.
      box.append(nameInitial(String(tile.dataset.name || '?')))
    }
  }

  const title = document.createElement('p')
  title.className = 'retro-title'
  title.textContent = String(tile.dataset.name || '')

  const platform = document.createElement('p')
  platform.className = 'retro-platform'
  platform.textContent = platformLabel(String(tile.dataset.slug || ''))

  const facts = document.createElement('dl')
  facts.className = 'retro-facts'
  if (address && !filePath) {
    facts.append(retroFact('Address', address))
  } else {
    facts.append(
      retroFact('File', String(tile.dataset.name || '')),
      retroFact('Folder', filePath.replace(/[\\/][^\\/]*$/, '')),
      retroFact('Size', '—'),
      retroFact('Changed', '—'),
    )
  }

  retroDetailsEl.replaceChildren(...(box ? [box] : []), title, platform, facts)

  if (!filePath || !api || typeof api.emulationDetails !== 'function') return
  const wanted = filePath
  api
    .emulationDetails(filePath)
    .then((info) => {
      if (!info || detailsKey !== wanted) return
      facts.replaceChildren(
        retroFact('File', info.file || String(tile.dataset.name || '')),
        retroFact('Folder', info.folder || ''),
        retroFact('Size', fileSize(info.size)),
        retroFact('Changed', info.changed ? new Date(info.changed).toLocaleDateString() : '—'),
      )
    })
    .catch(() => {
      // The facts the tile already carries stay when the disk has nothing to add.
    })
}

// Whether the column is drawn at all: the library draws it beside the shelves whose tiles carry their
// own facts — the games added by hand, the adult games among them.
function detailsAllowed() {
  // The library draws its games as a list in the console view, so its column comes with it: the cover
  // and the facts sit on the right of the name the pointer or the pad is on.
  return tab === 'emulation' && consoleView()
}

// The game the column shows: the first one under the shelf on screen. A shelf of launchers and shops
// has no tiles with facts, so the column is not drawn there.
function syncDetailsColumn() {
  if (!retroDetailsEl) return
  if (!detailsAllowed()) {
    hideDetails()
    return
  }
  for (const shelf of [defaultGridEl, webGamesGrid, gridEl]) {
    if (!shelf || shelf.hidden) continue
    const tile = Array.from(shelf.querySelectorAll('.tile')).find(
      (item) => item.dataset && (item.dataset.path || item.dataset.url),
    )
    if (tile) {
      renderDetails(tile)
      return
    }
  }
  hideDetails()
}

async function loadEmulation() {
  if (!api || typeof api.emulation !== 'function') return
  emulation.busy = true
  let platforms = []
  try {
    const result = await api.emulation()
    platforms = Array.isArray(result && result.platforms) ? result.platforms : []
  } catch {
    platforms = []
  }
  emulation.busy = false
  emulation.loaded = true
  emulation.platforms = platforms
  if (emulation.slug !== PC_PLATFORM.slug && !platforms.some((platform) => platform.slug === emulation.slug)) {
    emulation.slug = PC_PLATFORM.slug
  }
  applyFilter()
}

// A game in the Emulation shelf: its cover when the launcher already has one, and its name either
// way — a poster like a site's, so the same grid lays it out. A click starts it.
function emulationTile(game) {
  const tile = tileShell(game, `${game.name} — ${platformLabel(game.slug)}`)
  // The details column reads these rather than looking the game up again.
  tile.dataset.name = game.name
  tile.dataset.slug = game.slug
  tile.dataset.path = game.path
  tile.dataset.art = game.art || ''
  const artWrap = document.createElement('span')
  artWrap.className = 'globe'
  if (game.art) {
    // A cover is drawn in IGDB's shape, three wide by four tall, rather than in a site's square.
    tile.classList.add('tile-cover')
    const image = document.createElement('img')
    image.className = 'tile-logo'
    image.alt = ''
    image.decoding = 'async'
    image.src = game.art
    image.addEventListener('error', () => artWrap.replaceChildren(nameInitial(game.name)))
    artWrap.append(image)
  } else {
    artWrap.append(nameInitial(game.name))
  }
  const name = document.createElement('span')
  name.className = 'tile-name'
  name.textContent = game.name
  tile.append(artWrap, name)
  tile.addEventListener('click', async () => {
    if (!api || typeof api.launchEmulation !== 'function') return
    showGamesNote('')
    const result = await api.launchEmulation(game.slug, game.path)
    if (result && result.ok === false) showGamesNote(result.error || `${game.name} could not start.`)
  })
  return tile
}

function emptyGamesText() {
  if (!gameCategoriesEl.hidden && gameCategoryMode()) {
    const label = gameCategoryLabel(selectedGameCategory())
    return `No ${label} games yet — add one with +`
  }
  return 'No games yet — add one with +'
}

// What the Hubs tab says with nothing to show, in the words of the chip pressed.
const WEB_KIND_WORDS = {
  video: 'video',
  music: 'music',
  social: 'social',
  cloud: 'cloud',
  books: 'book',
  xrated: 'Adult',
}

// The Shopping tab's chips: the kinds of shop the shipped sites are filed under, in the order it
// draws them. A shop whose type is none of these is Other, so it still has somewhere to be seen.
const SHOPPING_TYPES = [
  { type: 'marketplaces', label: 'Marketplaces' },
  { type: 'electronics', label: 'Electronics' },
  { type: 'computers', label: 'Computers' },
  { type: 'fashion', label: 'Fashion' },
  { type: 'home', label: 'Home' },
  { type: 'beauty', label: 'Beauty' },
  { type: 'groceries', label: 'Groceries' },
  { type: 'books', label: 'Books' },
  { type: 'music', label: 'Music' },
  { type: 'outdoors', label: 'Outdoors' },
  { type: 'hobbies', label: 'Hobbies' },
  { type: 'deals', label: 'Deals' },
  { type: 'gifts', label: 'Gifts' },
  { type: 'weird', label: 'Weird' },
  { type: 'alternative', label: 'Alternative' },
  { type: 'spiritual', label: 'Spiritual' },
  { type: 'occult', label: 'Occult' },
  { type: 'other', label: 'Other' },
]
// The shop the Shopping tab is narrowed to, and the chip that pressed it.
let shopFilter = 'marketplaces'
let shopChipButtons = []
let shopChipSignature = ''

// The Shopping tab's chips: one per kind of shop that has sites, with the count. Rebuilt only when
// the counts change, so pressing a chip does not pull it out from under the pointer.
function renderShopChips() {
  const counts = new Map()
  for (const site of sites) {
    if ((site.kind || '') !== 'shopping') continue
    const type = sortOf(site)
    counts.set(type, (counts.get(type) || 0) + 1)
  }
  const shown = SHOPPING_TYPES.filter((entry) => counts.get(entry.type))
  if (!shown.some((entry) => entry.type === shopFilter)) {
    shopFilter = shown.length ? shown[0].type : SHOPPING_TYPES[0].type
  }
  const signature = `${shown.map((entry) => `${entry.type}:${counts.get(entry.type)}`).join(',')}|${shopFilter}`
  if (signature === shopChipSignature) {
    for (const button of shopChipButtons) button.setAttribute('aria-pressed', String(button.dataset.shop === shopFilter))
    return
  }
  shopChipSignature = signature
  shopFiltersEl.textContent = ''
  // The row keeps its array: the controller's kind stepper holds onto it.
  shopChipButtons.length = 0
  for (const entry of shown) {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'game-filter'
    button.dataset.shop = entry.type
    button.setAttribute('aria-pressed', String(entry.type === shopFilter))
    button.textContent = entry.label
    button.addEventListener('click', () => {
      shopFilter = entry.type
      for (const chip of shopChipButtons) chip.setAttribute('aria-pressed', String(chip.dataset.shop === shopFilter))
      applyFilter()
    })
    shopFiltersEl.append(button)
    shopChipButtons.push(button)
  }
}

// The Adult grid is split by what each site is, down a strip on the left. There is no "All": the
// strip is a choice of one sort of site, and the grid under it holds only that. The order is the
// order the shipped list is grouped in.
const XRATED_TYPES = [
  { type: 'tube', label: 'Tubes' },
  { type: 'studio', label: 'Studios' },
  { type: 'cam', label: 'Cams' },
  { type: 'ai', label: 'AI' },
  { type: 'leak', label: 'Leaks' },
  { type: 'chat', label: 'Chat' },
  { type: 'vr', label: 'VR' },
  { type: 'hookup', label: 'Hookups' },
  { type: 'booru', label: 'Boorus' },
  { type: 'board', label: 'Boards' },
  { type: 'hentai', label: 'Hentai' },
  { type: 'korean', label: 'Korean' },
  { type: 'fetish', label: 'Fetish' },
  { type: 'furry', label: 'Furry' },
  { type: 'doujin', label: 'Doujin' },
  { type: 'interactive', label: 'Interactive' },
  { type: 'audio', label: 'Audio' },
  { type: 'books', label: 'Books' },
  // Where a hand-added site lands when it is not filed under one of the others. It only gets a tab
  // while something is in it, so a site can never end up with nowhere to be seen.
  { type: 'other', label: 'Other' },
]
// The sorts of the kinds whose shelves grew past a screenful. Their labels and order come with the
// harvest: electron/fmhy-sites.js lists every FMHY section it found rows in, the main process sends
// that table with the sites, and the sorts below are built from it. No section name is repeated here,
// so a section FMHY renames is renamed on the shelf too, and a section whose rows all left stops being
// a sort instead of leaving an empty one behind. Only the two sorts NetStar Shell adds itself are written
// down: Services, which holds the sites it ships and anything added by hand, and Other, which catches
// a type the harvest never mentioned.
let fmhySorts = {}
const sortTables = new Map()
function sortTable(kind) {
  if (kind === 'xrated') return XRATED_TYPES
  if (kind === 'shopping') return SHOPPING_TYPES
  if (sortTables.has(kind)) return sortTables.get(kind)
  const sections = fmhySorts[kind] || []
  const table = sections.length
    ? [
        { type: 'services', label: 'Services' },
        ...sections.map((entry) => ({ type: entry.type, label: entry.label })),
        { type: 'other', label: 'Other' },
      ]
    : []
  sortTables.set(kind, table)
  return table
}

// Which sort a site belongs to: the section the harvest filed it under when the table knows it,
// Services for the shipped and hand-added sites that carry no type, and Other for a type the table
// has never heard of.
function sortOf(site) {
  const kind = site.kind || 'video'
  const table = sortTable(kind)
  if (!table.length) return ''
  const type = site.type || ''
  if (!type) return kind === 'xrated' || kind === 'shopping' ? 'other' : 'services'
  return table.some((entry) => entry.type === type) ? type : 'other'
}

// The sort the grid is narrowed to, or '' for a kind that is not split.
function sortIn(kind) {
  const table = sortTable(kind)
  if (!table.length) return ''
  return table.some((entry) => entry.type === webSort) ? webSort : table[0].type
}

// A site's cost, as the corner badge on its plate reads it: paid, or free with a paid tier above it.
// Anything a store, or a site added by hand, did not record is free rather than being given a price.
function tierOf(site) {
  const tier = site && site.tier
  return tier === 'premium' || tier === 'freemium' ? tier : 'free'
}

// The sorts of a split shelf in a drop-down under the cost tabs: the entrance names the sort in view,
// and the checklist under it is the strip of sorts, each with a tick on the one showing. It closes on a
// choice, on Escape, on a click anywhere else, and whenever the shelf that had it stops being pressed.
let webSortsOpen = false
function setWebSorts(open) {
  // The entrance only exists on a shelf that has sorts, so the caller says whether that shelf is still
  // there: the render passes that with the open flag, and a choice, Escape or a click outside does
  // not. Without it the shelf could be shut while the checklist stayed out.
  const next = Boolean(open)
  const wasOpen = webSortsOpen
  webSortsOpen = next
  if (webCategoryMenu) webCategoryMenu.hidden = !next
  if (webCategoryButton) webCategoryButton.setAttribute('aria-expanded', String(next))
  if (webSortListEl) webSortListEl.hidden = !next
  if (webCategoryLabel) {
    const entry = sortTable(webFilter).find((item) => item.type === sortIn(webFilter))
    webCategoryLabel.textContent = entry ? entry.label : 'Sorts'
  }
  // The sorts fill most of the column, so opening brings the entrance and its list into the band
  // instead of leaving the opening below the fold where it cannot be seen.
  if (next && !wasOpen) {
    revealSort(webSortsEl, webCategoryButton)
    syncSortCue(webSortsEl)
  }
}

// The Games strip's categories, in the order it draws them. Standalone and Web use the same list
// and the same words as the add and edit forms; a category with no tiles in the chip in view gets
// no tab. The shipped web games are filed in electron/gaming.js, and a hand-added game carries the
// category it was added with.
const GAME_CATEGORIES = [
  { id: 'action', label: 'Action' },
  { id: 'adventure', label: 'Adventure' },
  { id: 'arcade', label: 'Arcade' },
  { id: 'rpg', label: 'RPG' },
  { id: 'strategy', label: 'Strategy' },
  { id: 'simulation', label: 'Simulation' },
  { id: 'sports', label: 'Sports & Racing' },
  { id: 'puzzle', label: 'Puzzle' },
  { id: 'tabletop', label: 'Party & Tabletop' },
  { id: 'shooter', label: 'Shooter' },
  { id: 'fighting', label: 'Fighting' },
  { id: 'platformer', label: 'Platformer' },
  { id: 'beat-em-up', label: "Beat 'Em Up" },
  { id: 'hack-and-slash', label: 'Hack & Slash' },
  { id: 'stealth', label: 'Stealth' },
  { id: 'survival', label: 'Survival' },
  { id: 'horror', label: 'Horror' },
  { id: 'roguelike', label: 'Roguelike' },
  { id: 'metroidvania', label: 'Metroidvania' },
  { id: 'battle-royale', label: 'Battle Royale' },
  { id: 'bullet-hell', label: 'Bullet Hell' },
  { id: 'shoot-em-up', label: "Shoot 'Em Up" },
  { id: 'sandbox', label: 'Sandbox' },
  { id: 'open-world', label: 'Open World' },
  { id: 'mmo', label: 'MMO' },
  { id: 'moba', label: 'MOBA' },
  { id: 'rts', label: 'RTS' },
  { id: 'turn-based', label: 'Turn-Based' },
  { id: 'tactics', label: 'Tactics' },
  { id: 'four-x', label: '4X' },
  { id: 'tower-defense', label: 'Tower Defense' },
  { id: 'auto-battler', label: 'Auto Battler' },
  { id: 'deckbuilder', label: 'Deckbuilder' },
  { id: 'card', label: 'Card Games' },
  { id: 'casino', label: 'Casino' },
  { id: 'management', label: 'Management' },
  { id: 'tycoon', label: 'Tycoon' },
  { id: 'building', label: 'Building' },
  { id: 'farming', label: 'Farming' },
  { id: 'life-sim', label: 'Life Sim' },
  { id: 'flight', label: 'Flight & Space' },
  { id: 'trivia', label: 'Trivia' },
  { id: 'word', label: 'Word Games' },
  { id: 'educational', label: 'Educational' },
  { id: 'idle', label: 'Idle & Clicker' },
  { id: 'escape-room', label: 'Escape Room' },
  { id: 'hidden-object', label: 'Hidden Object' },
  { id: 'physics', label: 'Physics' },
  { id: 'rhythm', label: 'Rhythm' },
  { id: 'music', label: 'Music' },
  { id: 'creative', label: 'Art & Creative' },
  { id: 'visual-novel', label: 'Visual Novel' },
  { id: 'point-and-click', label: 'Point & Click' },
  { id: 'casual', label: 'Casual' },
  { id: 'retro', label: 'Retro' },
  { id: 'endless-runner', label: 'Endless Runner' },
  { id: 'match-3', label: 'Match-3' },
  { id: 'typing', label: 'Typing' },
  { id: 'coding', label: 'Coding' },
  { id: 'fitness', label: 'Fitness' },
  { id: 'other', label: 'Other' },
]
const GAME_CATEGORY_IDS = new Set(GAME_CATEGORIES.map((entry) => entry.id))
const GAME_CATEGORY_LABEL = new Map(GAME_CATEGORIES.map((entry) => [entry.id, entry.label]))

// The shops that sell adult games are stores rather than games, so Stores is a category of the Adult
// shelves alone: it is not one of the genres above, and the add and edit pickers never offer it. A
// shelf draws it where it has shops, just before Other.
const ADULT_STORES_CATEGORY = { id: 'stores', label: 'Stores' }

function gameCategoryLabel(id) {
  if (id === ADULT_STORES_CATEGORY.id) return ADULT_STORES_CATEGORY.label
  return GAME_CATEGORY_LABEL.get(id) || 'Other'
}

// The categories a shelf's strip can draw, in the order it draws them: the genres, then Stores on a
// shelf that holds shops, then Other.
function gameCategoryTable(counts) {
  const entries = GAME_CATEGORIES.slice()
  if (counts && counts.get(ADULT_STORES_CATEGORY.id)) {
    const at = entries.findIndex((entry) => entry.id === 'other')
    entries.splice(at < 0 ? entries.length : at, 0, ADULT_STORES_CATEGORY)
  }
  return entries
}

function gameCategoryOf(item) {
  const category = item && item.category
  if (category === ADULT_STORES_CATEGORY.id) return ADULT_STORES_CATEGORY.id
  return GAME_CATEGORY_IDS.has(category) ? category : 'other'
}

// The Games chips the strip files. Stores keeps its single run of tiles; the Adult chip is filed by
// category, because that shelf is long enough to need narrowing before it can be read.
function gameCategoryMode() {
  // The Adult chip is the one Games shelf long enough to need narrowing: it is filed by category.
  return tab === 'gaming' && gameFilter === 'xrated'
}

// The tiles the Games strip is counting under the Adult chip. Adult counts its own shops, which are
// not elsewhere in the list: while the section is shut there are none to count, so it gets no strip.
function gameCategoryItems() {
  return webGames.filter((game) => game.adult)
}

function selectedGameCategory() {
  return standaloneCategory
}


function setSelectedGameCategory(category) {
  standaloneCategory = category
}

function gameCategoryCounts() {
  const counts = new Map()
  for (const item of gameCategoryItems()) {
    const category = gameCategoryOf(item)
    counts.set(category, (counts.get(category) || 0) + 1)
  }
  return counts
}

function firstGameCategory(counts) {
  const table = gameCategoryTable(counts)
  const first = table.find((entry) => counts.get(entry.id))
  return first ? first.id : GAME_CATEGORIES[0].id
}

// A category can lose its last tile, so the strip follows the tiles instead of pointing at a
// category that is no longer drawn.
function syncGameCategory() {
  const counts = gameCategoryCounts()
  if (!counts.get(selectedGameCategory())) setSelectedGameCategory(firstGameCategory(counts))
}

// The Applications strip's categories, in the order it draws them. Both chips use the same list and
// the same words as the add forms; a category with no tiles in the chip in view gets no tab. The
// shipped category for each program and web application comes from electron/programs.js and
// electron/apps.js; one added by hand carries the category it was added with.
const APP_CATEGORIES = [
  { id: 'work', label: 'Work' },
  { id: 'communication', label: 'Communication' },
  { id: 'media', label: 'Media' },
  { id: 'creative', label: 'Creative' },
  { id: 'development', label: 'Development' },
  { id: 'ai', label: 'AI' },
  { id: 'learning', label: 'Learning' },
  { id: 'utilities', label: 'Utilities' },
  { id: 'internet', label: 'Internet' },
  { id: 'other', label: 'Other' },
]
const APP_CATEGORY_IDS = new Set(APP_CATEGORIES.map((entry) => entry.id))
const APP_CATEGORY_LABEL = new Map(APP_CATEGORIES.map((entry) => [entry.id, entry.label]))

function appCategoryOf(item) {
  const category = item && item.category
  return APP_CATEGORY_IDS.has(category) ? category : 'other'
}

// The tiles the current chip's strip is counting: the web applications under Web, and the installed
// programs plus the ones added by hand under Native. NetStar Shell's own programs stay in the rail and
// are not part of this list.
function appCategoryItems() {
  if (appsFilter === 'web') return webApps
  return [
    ...apps.filter((program) => program.permanent && !program.shipped),
    ...apps.filter((program) => !program.permanent),
  ]
}

// The extensions people wrote, A to Z, as the Extensions tab's tiles. Their ids carry a prefix, so a
// program and an extension can never share one.
function extensionPrograms() {
  return extensions
    .map((extension) => ({
      id: `extension:${extension.id}`,
      name: extension.name,
      target: extension.folder,
      description: extension.description,
      glyph: extension.glyph || 'extension',
      tint: extension.tint,
      // The folder is the extension: there is nothing to rename or close from the launcher.
      permanent: true,
    }))
    .sort((a, b) => String(a.name).localeCompare(String(b.name), undefined, { sensitivity: 'base' }))
}

// What the tab says with no extension folder to show.
function emptyExtensionsText() {
  return `No extensions yet. Put a folder with an extension.json in your Extensions folder.`
}

function selectedAppCategory() {
  return appsFilter === 'web' ? webAppsCategory : nativeCategory
}

function setSelectedAppCategory(category) {
  if (appsFilter === 'web') webAppsCategory = category
  else nativeCategory = category
}

function appCategoryCounts() {
  const counts = new Map()
  for (const item of appCategoryItems()) {
    const category = appCategoryOf(item)
    counts.set(category, (counts.get(category) || 0) + 1)
  }
  return counts
}

function firstAppCategory(counts) {
  const first = APP_CATEGORIES.find((entry) => counts.get(entry.id))
  return first ? first.id : APP_CATEGORIES[0].id
}

// A category can lose its last tile, so the strip follows the tiles instead of pointing at a
// category that is no longer drawn.
function syncAppCategory() {
  const counts = appCategoryCounts()
  if (!counts.get(selectedAppCategory())) setSelectedAppCategory(firstAppCategory(counts))
}

// What the Shopping tab says with nothing to show: the chip pressed, in its own words.
function emptyShopText() {
  const entry = SHOPPING_TYPES.find((item) => item.type === shopFilter)
  return `No ${(entry ? entry.label : 'other').toLowerCase()} shops yet`
}

function emptyWebText() {
  // A split shelf names the sort that is empty, since the kind has tiles elsewhere.
  const entry = sortTable(webFilter).find((item) => item.type === sortIn(webFilter))
  if (entry) return `No sites in ${entry.label} yet — add one with +`
  return `No ${WEB_KIND_WORDS[webFilter] || 'services'} sites yet — add one with +`
}

// What the Applications tab says with nothing to show, in the words of the chip pressed and, once
// the strip has drawn, the category it is showing.
function emptyAppsText() {
  if (appCategoriesEl.hidden) {
    return appsFilter === 'web'
      ? 'No web applications yet — add one with +'
      : 'No applications yet — add a program with +'
  }
  const label = APP_CATEGORY_LABEL.get(selectedAppCategory()) || 'Other'
  return appsFilter === 'web'
    ? `No ${label} web apps yet — add one with +`
    : `No ${label} apps yet — add one with +`
}

// A launcher in the catalog carries no kind of its own, so Stores is what it counts as; a game added
// by hand is a standalone game, and the adult shops have a chip of their own.
function gameKind(item) {
  if (item.adult) return 'xrated'
  if (item.kind === 'pc') return 'standalone'
  return item.kind || 'store'
}

// Where the launcher stands: the tab, the strips' chips, the platform and the category. A change of
// it draws another list, and another list opens at its top; a redraw in the same place — an icon
// arriving, the library finishing its read — keeps the scroll the reader set.
let shelfPlace = ''

function settleShelfScroll() {
  const slug = emulationFiltersEl.hidden ? PC_PLATFORM.slug : emulation.slug
  const place = [
    tab,
    webFilter,
    gameFilter,
    appsFilter,
    shopFilter,
    slug,
    selectedGameCategory(),
    nativeCategory,
    webAppsCategory,
    webSort,
    // A search is a list of its own, and each thing typed into it is another one.
    input ? input.value.trim() : '',
  ].join('|')
  if (place === shelfPlace) return
  shelfPlace = place
  if (homeEl) homeEl.scrollTop = 0
  // The Start 7 menu draws the same shelf in a column of its own, so that column is set back too.
  if (menuBody) menuBody.scrollTop = 0
}

function applyFilter() {
  // The Adult chip comes off its strip when the gate closes, so a menu pane or a launcher tab left on
  // that shelf falls back to its first category before the lists are grouped.
  if (prefs.menuStyle === 'menu' && menuKind && menuFilter(menuKind) === 'xrated' && !(xratedVisible && xratedUnlocked)) {
    const first = menuCategoryOptions(menuKind)[0]
    if (first) setMenuFilter(menuKind, first.value)
  }
  // The launcher's own tabs reset whenever it is the one drawing: a style left for the list or the
  // grid must not keep the menu's Adult shelf pressed with no chip on the strip to show it.
  if (prefs.menuStyle !== 'menu' && menuFilter(tab) === 'xrated' && !(xratedVisible && xratedUnlocked)) {
    const first = menuCategoryOptions(tab)[0]
    if (first) setMenuFilter(tab, first.value)
  }
  // The tab buttons carry the tab that is drawn, whether it was clicked, chosen by the menu's kind or
  // put back by the gate.
  renderTabs()
  const view = viewTab()
  // The Emulation top level is its own shelf: a platform ribbon, and the games that platform holds,
  // read from the library rather than from a tab's lists.
  if (view === 'emulation') {
    if (!emulation.loaded && !emulation.busy) loadEmulation()
    // Titles opens on Windows: the PC's own games, not a platform left over from last time.
    if (emulationFiltersEl.hidden) emulation.slug = PC_PLATFORM.slug
    defaultVisible = emulationTiles()
    webVisible = []
    addedVisible = []
    programsVisible = []
    settleShelfScroll()
    render()
    // The column follows the list: the game under the pointer, or nothing when the shelf is empty.
    syncDetailsColumn()
    return
  }
  // A strip's choice narrows its grid before it is grouped, so a category with no tile under the
  // chip in view is never left pressed while another one is drawn.
  if (view === 'apps') syncAppCategory()
  else if (view === 'gaming' && gameCategoryMode()) syncGameCategory()
  const query = input.value.trim().toLowerCase()
  const groups = groupsForTab(view)
  const pick = (list) => (query ? list.filter((item) => matches(item, query)) : list)
  // The kind chips narrow the Games tab to one sort of tile; a chip is always pressed. Under
  // Standalone and Web the category strip narrows it one more step.
  const narrow = (list) =>
    view === 'gaming'
      ? list.filter(
          (item) =>
            gameKind(item) === gameFilter &&
            (!gameCategoryMode() || gameCategoryOf(item) === selectedGameCategory()),
        )
      : list
  // The stores ride in their own run at the top of the Adult shelf, and the strip never narrows
  // them away: they are not games and carry no category, so the one pressed is about the shelf.
  const narrowStores = (list) =>
    view === 'gaming' && gameFilter === 'xrated'
      ? list.filter(
          (item) =>
            gameKind(item) === 'xrated' &&
            (!gameCategoryMode() || gameCategoryOf(item) === selectedGameCategory()),
        )
      : narrow(list)
  // The Hubs tab's built-in sites and the gaming roster read A to Z; the Apps tab keeps its
  // shipped order, and user-added tiles are alphabetical on every tab.
  const sortDefaults = view === 'web' || view === 'gaming'
  defaultVisible = sortDefaults
    ? alphabetical(narrowStores(pick(groups.defaults)))
    : narrowStores(pick(groups.defaults))
  webVisible = alphabetical(narrowStores(pick(groups.web || [])))
  addedVisible = alphabetical(narrowStores(pick(groups.added)))
  // NetStar Shell's own programs ride in the fixed rail on every tab, clear of the tile groups — except
  // under the Web chip, which is only about web applications.
  programsVisible =
    view === 'apps' && appsFilter === 'web' ? [] : pick(apps.filter((program) => program.shipped))
  settleShelfScroll()
  render()
}

function icon(name) {
  const glyph = document.createElement('span')
  glyph.className = 'icon'
  glyph.textContent = name
  return glyph
}

// The site's own logo, via Google's favicon service; a globe glyph stands in when there is no
// address to ask about or the image cannot be fetched.
function logoUrl(url) {
  try {
    return `https://www.google.com/s2/favicons?sz=128&domain=${encodeURIComponent(new URL(url).hostname)}`
  } catch {
    return ''
  }
}

// A tile with no artwork of its own gets a colour rather than a grey plate. The hue comes from its
// name, so the same site or game is the same colour every time the grid is drawn.
function tintGlobe(globe, seed, tint) {
  let hue = 0
  for (const char of String(seed || '')) hue = (hue * 31 + char.codePointAt(0)) % 360
  // A program can name its own hue — Downloads does — and everything else keeps the hashed one.
  if (Number.isFinite(tint)) hue = tint
  globe.style.background = `linear-gradient(145deg, hsl(${hue} 72% 56%), hsl(${(hue + 34) % 360} 68% 38%))`
  globe.style.color = '#ffffff'
  return globe
}

function iconNode(site) {
  const globe = document.createElement('span')
  globe.className = 'globe'
  // The icon NetStar Shell already fetched for this site; the favicon service is the live fallback
  // while that first fetch is still running, and a globe glyph covers the sites that have neither.
  const src = (site && site.icon) || (site ? logoUrl(site.url) : '')
  const seed = (site && (site.name || site.url)) || ''
  if (!src) {
    tintGlobe(globe, seed)
    globe.append(icon('public'))
    return globe
  }
  const logo = document.createElement('img')
  logo.className = 'tile-logo'
  logo.alt = ''
  logo.decoding = 'async'
  logo.src = src
  logo.addEventListener('error', () => {
    tintGlobe(globe, seed)
    globe.replaceChildren(icon('public'))
  })
  globe.append(logo)
  return globe
}

function tileFor(item) {
  if (tab === 'emulation') {
    // A standalone game keeps the tile it had under Standalone, so its edit and remove pads come back
    // with it.
    if (item.raw) return myGameTile(item.raw)
    // A web title in the list opens in the browser, the way it did under Games → Web.
    if (!item.url) return emulationTile(item)
    const tile = item.builtin ? webGameTile(item) : myGameTile(item)
    // The details column reads these rather than looking the title up again.
    tile.dataset.name = item.name
    tile.dataset.slug = WEB_PLATFORM.slug
    tile.dataset.url = item.url
    tile.dataset.art = item.art || ''
    return tile
  }
  // Shopping draws the Entertainment shelf's kind of tile: a shop is a website with an address. It
  // fell through to the program tile before, so a press asked the program list to start a shop.
  if (tab === 'web' || tab === 'shop') return siteTile(item)
  // A web application is a tile with an address, so it opens the same way a website does.
  if (tab === 'apps' && item.url) return siteTile(item)
  if (tab === 'gaming') {
    // A shipped web game is permanent; a web game added by hand is the user's to edit and remove.
    if (item.kind === 'web') return item.builtin ? webGameTile(item) : myGameTile(item)
    if (item.kind === 'pc' || item.kind === 'rom') return myGameTile(item)
    return gameTile(item)
  }
  return appTile(item)
}

// --- Search across every tab, and what was opened lately -------------------------------------------

function searchText(item) {
  return [item && item.name, item && item.label, item && item.url]
    .filter(Boolean)
    .join(' ')
    .toLowerCase()
}

/**
 * One list for the whole launcher. The chips still belong to the tab they are drawn on, but a search
 * is not a tab: a title typed here should find a program, a site and a game without first choosing
 * which shelf it is on.
 */
function allSearchRows(query) {
  const q = String(query || '').trim().toLowerCase()
  if (!q) return []
  const rows = []
  const seen = new Set()
  const add = (kind, item, source, adult) => {
    if (!item || !item.id || !item.name) return
    if (adult && !xratedUnlocked) return
    if (!searchText(item).includes(q)) return
    const key = `${kind}:${item.id}`
    if (seen.has(key)) return
    seen.add(key)
    rows.push({ kind, item, source })
  }
  for (const program of apps) add('program', program, 'Apps')
  for (const site of webApps) add('site', site, 'Apps', site.kind === 'xrated')
  for (const site of sites) {
    if (site.section === 'apps') continue
    if (site.kind === 'xrated' && !xratedVisible) continue
    add('site', site, 'Web', site.kind === 'xrated')
  }
  for (const game of games) add('game', game, 'Games', game.adult)
  for (const game of webGames) add('webgame', game, 'Games', game.adult)
  for (const game of myGames) add('mygame', game, 'Games', game.adult)
  // The library's own titles are everywhere too. Its web shelf is left out because those games are
  // the catalog's list above, under the same names.
  for (const platform of emulation.platforms) {
    if (platform.slug === WEB_PLATFORM.slug || platform.slug === PC_PLATFORM.slug) continue
    for (const game of platform.games || []) {
      const name = game.title || game.file || ''
      add(
        'rom',
        {
          id: `${platform.slug}:${game.path || name}`,
          name,
          slug: platform.slug,
          path: game.path || '',
          art: game.art || '',
        },
        platform.name || 'Titles',
      )
    }
  }
  // A name that starts with what was typed comes first, so a short query still reaches the library's
  // titles past the shipped lists, and every shelf is read A to Z after that.
  const rank = (row) => (String(row.item.name || '').toLowerCase().startsWith(q) ? 0 : 1)
  rows.sort((a, b) => rank(a) - rank(b) || String(a.item.name).localeCompare(String(b.item.name)))
  return rows.slice(0, 80)
}

// The result is the same tile it would be on its own tab, with a small label saying which shelf it
// came from. Building it through the ordinary tile functions means a search result opens, edits and
// removes exactly like the tile it stands for.
function searchTile(row) {
  const build =
    row.kind === 'site'
      ? siteTile
      : row.kind === 'program'
        ? appTile
        : row.kind === 'game'
          ? gameTile
          : row.kind === 'webgame'
            ? webGameTile
            : row.kind === 'rom'
              ? emulationTile
              : myGameTile
  const tile = build(row.item)
  const source = document.createElement('span')
  source.className = 'tile-source'
  source.textContent = row.source
  tile.append(source)
  return tile
}

function renderSearch(query) {
  document.body.classList.add('searching')
  document.body.classList.remove(
    'has-web-sorts',
    'has-game-categories',
    'has-app-categories',
    'has-emulation-platforms',
    'has-programs',
    'library-list',
  )
  webSortsEl.hidden = true
  defaultGridEl.hidden = true
  webGamesGrid.hidden = true
  gridEl.hidden = true
  programsEl.hidden = true
  webGridRuleEl.hidden = true
  gridRuleEl.hidden = true
  gameFiltersEl.hidden = true
  appsFiltersEl.hidden = true
  webFiltersEl.hidden = true
  webSortListEl.hidden = true
  gameCategoriesEl.hidden = true
  appCategoriesEl.hidden = true
  emulationFiltersEl.hidden = true
  searchGrid.textContent = ''
  searchGrid.hidden = true
  if (!api) {
    emptyEl.hidden = false
    emptyEl.textContent = 'This window only works inside the launcher. Start it with npm start.'
    return
  }
  if (!loaded) {
    emptyEl.hidden = false
    emptyEl.textContent = 'Loading…'
    return
  }
  // The search is the only thing this screen shows while the keyboard is up, so with nothing typed
  // it asks for the words rather than drawing a shelf under them.
  if (!query) {
    emptyEl.hidden = false
    emptyEl.textContent = 'Please enter your search terms'
    return
  }
  const rows = allSearchRows(query)
  if (!rows.length) {
    emptyEl.hidden = false
    emptyEl.textContent = `No matches for “${query}”`
    return
  }
  emptyEl.hidden = true
  const fragment = document.createDocumentFragment()
  for (const row of rows) fragment.append(searchTile(row))
  searchGrid.append(fragment)
  searchGrid.hidden = false
  scheduleFitNames()
}

// The global search belongs to the keyboard: its well and its results are on screen while the
// on-screen keyboard is up, or a key has just been pressed, and the shelves fill the screen at every
// other time. A sheet or a PIN card keeps the keyboard for its own field.
function openSearch() {
  if (document.body.classList.contains('closing')) return
  // A sheet, a PIN card or a form of the launcher's own keeps the keyboard for its own field: the
  // keys belong there, and the search must not take the screen behind it.
  if (settingsVisible || discVisible || !pinDialog.hidden) return
  const active = document.activeElement
  if (active && active !== input && active.closest && active.closest('input, textarea, select')) return
  if (!searchOpen) {
    searchOpen = true
    document.body.classList.add('search-open')
    // The library is read for the search as well as for its own shelf, so its titles are found even
    // when Titles has never been opened. It draws the results again when it is in.
    if (!emulation.loaded && !emulation.busy) loadEmulation()
    applyFilter()
  }
  input.focus()
}

function closeSearch() {
  if (!searchOpen) return
  searchOpen = false
  document.body.classList.remove('search-open')
  if (input.value) input.value = ''
  input.blur()
  applyFilter()
}

function tileShell(item, label) {
  const tile = document.createElement('button')
  tile.type = 'button'
  tile.className = 'tile'
  tile.setAttribute('role', 'option')
  return tile
}

// Every name on a tile is one line, and one too long for the width its tile gives it is shrunk until
// the words reach that width; only at the floor does the ellipsis cut them. The width the words take
// at the tile's own size is the whole measurement: the size that makes them fit is that width's
// proportion of the room they have, so each name is read once and written once. A range is measured
// rather than scrollWidth, because a centred label spills onto both of its sides and scrollWidth
// only counts the right-hand one.
function fitSize(name) {
  const style = getComputedStyle(name)
  const base = parseFloat(style.fontSize)
  if (!(base > 0)) return 0
  const room = name.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)
  if (!(room > 0)) return 0
  const range = document.createRange()
  range.selectNodeContents(name)
  const words = range.getBoundingClientRect().width
  if (words <= room) return 0
  const floor = Math.max(10, base * 0.35)
  // A hair under the proportion: a size that lands exactly on the width can round over it.
  return Math.max(floor, base * (room / words) * 0.99)
}

// Names are refitted after every render, every resize and the webfonts arriving, and the fit is two
// passes: every name is measured at the size its tile gives it, and only then are any of them
// resized, so the page is laid out for the measurements rather than once per name.
let fitNamesFrame = 0
function fitNames() {
  fitNamesFrame = 0
  // The library's rows keep one size whatever their length: a name too long for its row slides
  // sideways while the row is lit, instead of being shrunk to fit it. fitSize skips them, so the
  // names it does fit are the only ones measured.
  const inLibrary = document.body.classList.contains('has-emulation-platforms')
  const names = [...document.querySelectorAll('.tile-name')].filter(
    (name) => !(inLibrary && name.closest('.grid, .menu-entries')),
  )
  // Only what a previous fit shrank has to go back to its own size before it can be measured again.
  for (const name of names) if (name.style.fontSize) name.style.fontSize = ''
  const sizes = names.map(fitSize)
  for (let index = 0; index < names.length; index += 1) {
    if (sizes[index]) names[index].style.fontSize = `${sizes[index].toFixed(2)}px`
  }
}
function scheduleFitNames() {
  if (fitNamesFrame) return
  fitNamesFrame = requestAnimationFrame(fitNames)
}

function tileRemove(item, onRemove) {
  const remove = document.createElement('span')
  remove.className = 'tile-remove'
  remove.setAttribute('role', 'button')
  remove.setAttribute('aria-label', `Remove ${item.name}`)
  remove.append(icon('close'))
  remove.addEventListener('click', async (event) => {
    event.stopPropagation()
    if (api) await onRemove()
  })
  return remove
}

function tileEdit(item, onEdit) {
  const edit = document.createElement('span')
  edit.className = 'tile-edit'
  edit.setAttribute('role', 'button')
  edit.setAttribute('aria-label', `Edit ${item.name}`)
  edit.append(icon('edit'))
  edit.addEventListener('click', (event) => {
    event.stopPropagation()
    onEdit()
  })
  return edit
}

function siteTile(site) {
  const tile = tileShell(site, `${site.name} — ${site.url}`)

  const iconWrap = document.createElement('span')
  iconWrap.className = 'tile-icon'
  iconWrap.append(iconNode(site))

  const name = document.createElement('span')
  name.className = 'tile-name'
  name.textContent = site.name

  tile.append(iconWrap, name)
  // The cost, in the corner: $ for a site that is paid, ? for one with a paid tier above a free one.
  // Web applications keep their own tab and are not priced here.
  const tier = site.section === 'apps' ? 'free' : tierOf(site)
  if (tier !== 'free') {
    const badge = document.createElement('span')
    badge.className = 'tile-tier'
    badge.dataset.tier = tier
    badge.setAttribute('aria-hidden', 'true')
    badge.textContent = tier === 'premium' ? '$' : '?'
    tile.append(badge)
  }
  if (!site.builtin) {
    tile.append(
      tileEdit(site, () => openEdit('site', site)),
      tileRemove(site, async () => {
        const result = await api.removeSite(site.id)
        if (result && result.ok) setSites(result)
      }),
    )
  }
  tile.addEventListener('click', () => launchSite(site))
  return tile
}

// The icon Windows gave the program when it was added; a glyph stands in when there is none.
function appIconNode(program) {
  const wrap = document.createElement('span')
  wrap.className = 'globe'
  if (program.icon) {
    const image = document.createElement('img')
    image.className = 'app-icon'
    image.alt = ''
    image.src = program.icon
    wrap.append(image)
  } else {
    // A program with no icon of its own draws its glyph, which NetStar Shell's own programs set, on a plate
    // tinted from its name rather than a grey one.
    tintGlobe(wrap, program.name || program.id, program.tint)
    wrap.append(icon(program.glyph || 'apps'))
  }
  return wrap
}

function appTile(program) {
  // NetStar Shell's own programs carry a short label for the tile; the full name is kept for messages.
  const label = program.label || program.name
  // Faded means the Store can install it, so its tooltip says that rather than "not on this PC".
  const status = program.missing
    ? program.installable
      ? `${label} — not installed`
      : `${label} — not on this PC`
    : label
  const tile = tileShell(program, status)
  if (program.missing) tile.classList.add('missing')

  const iconWrap = document.createElement('span')
  iconWrap.className = 'tile-icon'
  iconWrap.append(appIconNode(program))

  const name = document.createElement('span')
  name.className = 'tile-name'
  name.textContent = label

  tile.append(iconWrap, name)
  if (!program.permanent) {
    tile.append(tileEdit(program, () => openEdit('app', program)))
    const remove = tileRemove(program, async () => {
      const result = await api.removeProgram(program.id)
      if (result && result.ok) setApps(result)
    })
    tile.append(remove)
  }
  tile.addEventListener('click', async () => {
    // A program whose file is gone cannot start. The family's own three are installed from the
    // Store, so a faded one opens the Store; anything else says what is wrong. The tile can be older
    // than the folder — the Store installs a program while the launcher waits behind it — so a faded
    // tile looks once more before it gives up on the program.
    const entry = program.missing ? (await readProgram(program.id)) || program : program
    if (entry.missing) {
      const name = entry.label || entry.name
      if (entry.installable) {
        showGamesNote(`${name} is not installed — the Store installs it.`)
        launchProgram({ id: 'netstar-store', name: 'Store', label: 'Store' })
        return
      }
      showGamesNote(
        entry.permanent
          ? `${name} is not on this PC.`
          : `${name} is not on this PC any more — use Edit to point it at the program.`,
      )
      return
    }
    launchProgram(entry)
  })
  return tile
}

// A game tile's picture: the launcher's own icon when it is on this PC, its initial when it is not.
function gameIconNode(game) {
  const wrap = document.createElement('span')
  wrap.className = 'globe'
  if (game.icon) {
    const image = document.createElement('img')
    image.className = 'app-icon'
    image.alt = ''
    image.src = game.icon
    wrap.append(image)
  } else {
    tintGlobe(wrap, game.name)
    wrap.append(nameInitial(game.name))
  }
  return wrap
}

// A launcher on the Gaming tab. The set is fixed, so there is nothing to remove; one that is not on
// this PC yet is dimmed and does nothing until it is installed.
function gameTile(game) {
  // A shop with an address is still worth a click without its client installed: the tile opens the
  // shop, and only a launcher with neither an exe nor an address is dimmed.
  const missing = !game.target && !game.url
  const tile = tileShell(game, missing ? `${game.name} — not on this PC` : game.name)
  if (missing) tile.classList.add('missing')

  const iconWrap = document.createElement('span')
  iconWrap.className = 'tile-icon'
  iconWrap.append(gameIconNode(game))

  const name = document.createElement('span')
  name.className = 'tile-name'
  name.textContent = game.name

  tile.append(iconWrap, name)
  tile.addEventListener('click', () => {
    if (missing) {
      showGamesNote(`${game.name} is not installed here.`)
      return
    }
    showGamesNote('')
    launchGame(game)
  })
  return tile
}

// The Media Center's films: each file in the folders the user picked, as a plate. A plate plays the
// file in NetStar Shell's own player rather than handing it to another program.
function mediaTile(item) {
  // The plate is the film's name and a film glyph: its size is in the tooltip, where a row has no
  // room for a third line.
  const tile = tileShell(item, `${item.title} — ${mediaSize(item.size)}`)
  const iconWrap = document.createElement('span')
  iconWrap.className = 'tile-icon'
  const globe = document.createElement('span')
  globe.className = 'globe'
  // A film has no picture of its own yet, so its globe wears its initial, the way a game with no
  // cover does.
  tintGlobe(globe, item.title)
  globe.append(nameInitial(item.title))
  iconWrap.append(globe)

  const name = document.createElement('span')
  name.className = 'tile-name'
  name.textContent = item.title

  tile.append(iconWrap, name)
  tile.addEventListener('click', () => playMedia(item))
  return tile
}

function mediaSize(bytes) {
  const gb = bytes / 1073741824
  if (gb >= 1) return `${gb.toFixed(1)} GB`
  return `${Math.max(1, Math.round(bytes / 1048576))} MB`
}

async function playMedia(item) {
  if (!api || typeof api.mediaPlay !== 'function') return
  const result = await api.mediaPlay(item.path)
  if (result && result.ok === false) showGamesNote(result.error || 'That film cannot be played.')
}

async function loadMedia(force) {
  if (!api || typeof api.media !== 'function') return
  try {
    const result = force ? await api.mediaRescan() : await api.media()
    mediaFolders = Array.isArray(result && result.folders) ? result.folders : []
    mediaItems = Array.isArray(result && result.items) ? result.items : []
  } catch {
    mediaFolders = []
    mediaItems = []
  }
  mediaLoaded = true
  if (tab === 'media') render()
}

// The Media tab draws one grid of films and nothing else: no chips, no rail, no sorts. An empty
// shelf says why it is empty, and that is either no folder yet or no film in the folders there are.
function renderMedia() {
  document.body.classList.remove(
    'searching',
    'has-web-sorts',
    'has-game-categories',
    'has-app-categories',
    'has-emulation-platforms',
    'has-programs',
    'library-list',
  )
  searchGrid.hidden = true
  searchGrid.textContent = ''
  defaultGridEl.hidden = true
  defaultGridEl.textContent = ''
  webGamesGrid.hidden = true
  webGamesGrid.textContent = ''
  gridEl.hidden = true
  gridEl.textContent = ''
  programsEl.hidden = true
  programsEl.textContent = ''
  webGridRuleEl.hidden = true
  gridRuleEl.hidden = true
  gameFiltersEl.hidden = true
  appsFiltersEl.hidden = true
  webFiltersEl.hidden = true
  shopFiltersEl.hidden = true
  emulationFiltersEl.hidden = true
  webSortsEl.hidden = true
  gameCategoriesEl.hidden = true
  appCategoriesEl.hidden = true
  addWrap.hidden = true
  renderArtNote()

  if (!api) {
    emptyEl.hidden = false
    emptyEl.textContent = 'This window only works inside the launcher. Start it with npm start.'
    return
  }
  if (!mediaLoaded) {
    emptyEl.hidden = false
    emptyEl.textContent = 'Reading the media folders…'
    loadMedia()
    return
  }
  const query = input.value.trim().toLowerCase()
  const rows = mediaItems.filter((item) => !query || item.title.toLowerCase().includes(query))
  mediaGrid.textContent = ''
  if (rows.length === 0) {
    mediaGrid.hidden = true
    emptyEl.hidden = false
    if (query) emptyEl.textContent = 'No matching films'
    else if (mediaFolders.length === 0)
      emptyEl.textContent = 'Add a media folder in Settings → Advanced and its films appear here.'
    else emptyEl.textContent = 'No films in the media folders. Add another folder in Settings → Advanced.'
    return
  }
  emptyEl.hidden = true
  const fragment = document.createDocumentFragment()
  for (const item of rows) fragment.append(mediaTile(item))
  mediaGrid.append(fragment)
  mediaGrid.hidden = false
  syncDockSpace()
  scheduleFitNames()
  setHomeTitleTile(null)
  syncDetailsColumn()
}

function render() {
  // A query searches every shelf, so the regular tab render is not what is on screen. Clearing the
  // box comes straight back through here into the ordinary grid, and the keyboard's own search asks
  // for words before any of that is drawn.
  const query = input.value.trim()
  if (query || searchOpen) {
    renderSearch(query)
    return
  }
  if (tab === 'media') {
    renderMenu()
    renderMedia()
    return
  }
  document.body.classList.remove('searching')
  renderMenu()
  searchGrid.hidden = true
  searchGrid.textContent = ''
  mediaGrid.hidden = true
  mediaGrid.textContent = ''
  renderArtNote()
  defaultGridEl.textContent = ''
  webGamesGrid.textContent = ''
  gridEl.textContent = ''
  programsEl.textContent = ''
  defaultGridEl.hidden = true
  webGamesGrid.hidden = true
  gridEl.hidden = true
  webGridRuleEl.hidden = true
  gridRuleEl.hidden = true
  // The Games row stays while the library is drawn: its Emulation chip is what opened it.
  gameFiltersEl.hidden = tab !== 'gaming' && tab !== 'emulation'
  appsFiltersEl.hidden = tab !== 'apps'
  webFiltersEl.hidden = tab !== 'web'
  // The Shopping chips are one per kind of shop, drawn from the shops the launcher holds, so a kind
  // with none of them gets no chip.
  shopFiltersEl.hidden = tab !== 'shop'
  if (tab === 'shop') renderShopChips()
  addWrap.hidden = !addAllowed()
  // The library's games are a list in the console view, with the cover and the facts on the right.
  document.body.classList.toggle('library-list', tab === 'emulation' && consoleView())
  // The platforms are the library's own carousel down the left, so the grid steps aside for it.
  const libraryWasHidden = emulationFiltersEl.hidden
  emulationFiltersEl.hidden = tab !== 'emulation'
  document.body.classList.toggle('has-emulation-platforms', tab === 'emulation')
  if (tab === 'emulation') {
    renderEmulationChips()
    // The library opens on the pressed platform in the middle of the band, not wherever the last
    // pointer left the list rolled.
    if (libraryWasHidden) {
      const shown = emulationFiltersEl.querySelector('.platform-card[aria-pressed="true"]')
      if (shown) rollPlatformCard(shown)
    }
  }
  // The sorts are the left column's own control on every chip that has them: Video, Music and Books,
  // where the FMHY sections split the shelf, and Adult while the parental section is open. Gone the
  // moment a chip without sorts is pressed, or the section is shut.
  const webShelf = tab === 'web'
  // The column is the shelf's sorts, and every site of the chip and sort stands in the one grid
  // whatever it costs: there is no cost strip to narrow it.
  const showWebSorts = webShelf && sortTable(webFilter).length > 0 && (webFilter !== 'xrated' || xratedVisible)
  if (showWebSorts) {
    // The sorts differ from kind to kind, so the list is the render's to rebuild, not setSites'.
    renderWebSorts()
  }
  webSortsEl.hidden = !showWebSorts
  // The sorts are a drop-down: it is there on Adult while the shelf is open, its entrance names the
  // sort showing, and both go when the shelf does.
  if (webCategoryEl) webCategoryEl.hidden = !showWebSorts
  setWebSorts(webSortsOpen && showWebSorts)
  document.body.classList.toggle('has-web-sorts', showWebSorts)
  // The column scrolls once the checklist is longer than the band holds, and its entrance is the one
  // worth seeing: it opens on that, or on the pressed sort while the checklist is out.
  if (showWebSorts) {
    const target = webSortsOpen
      ? webSortsEl.querySelector('.xrated-type[aria-selected="true"]')
      : webCategoryButton
    if (target) revealSort(webSortsEl, target)
    syncSortCue(webSortsEl)
  }
  // The Games strip is the same column on Standalone and Web: it files the hand-added games and the
  // shipped web games by category, and the grid beside it holds the one pressed.
  if (tab === 'gaming' && gameCategoryMode()) renderGameCategories()
  const showGameCategories =
    tab === 'gaming' && gameCategoryMode() && gameCategoryButtons.length > 0
  gameCategoriesEl.hidden = !showGameCategories
  document.body.classList.toggle('has-game-categories', showGameCategories)
  if (showGameCategories) {
    revealSort(gameCategoriesEl, gameCategoriesEl.querySelector('.xrated-type[aria-selected="true"]'))
    syncSortCue(gameCategoriesEl)
  }
  // The Applications strip is the same column on both chips: it files the Native programs and the
  // Web applications by category, and the grid beside it holds the one pressed.
  if (tab === 'apps') renderAppCategories()
  const showAppCategories = tab === 'apps' && appCategoryButtons.length > 0
  appCategoriesEl.hidden = !showAppCategories
  document.body.classList.toggle('has-app-categories', showAppCategories)
  if (showAppCategories) {
    revealSort(appCategoriesEl, appCategoriesEl.querySelector('.xrated-type[aria-selected="true"]'))
    syncSortCue(appCategoriesEl)
  }
  programsEl.hidden = true
  document.body.classList.remove('has-programs')

  if (!api) {
    emptyEl.hidden = false
    emptyEl.textContent = 'This window only works inside the launcher. Start it with npm start.'
    return
  }

  if (!loaded) {
    emptyEl.hidden = false
    emptyEl.textContent = 'Loading…'
    return
  }

  // On the Games tab the pressed chip can be empty while the rail of NetStar Shell's own programs is
  // still drawn, so the note waits on the tiles alone. The Hubs tab is the same: a chip and a
  // cost can hold nothing between them, and the note is what says so. Every other tab still waits
  // for the rail.
  const noTiles = !defaultVisible.length && !webVisible.length && !addedVisible.length
  if (
    noTiles &&
    (tab === 'gaming' || tab === 'web' || tab === 'shop' || tab === 'extensions' || !programsVisible.length)
  ) {
    emptyEl.hidden = false
    if (input.value.trim()) {
      const what =
        tab === 'web'
          ? 'services'
          : tab === 'shop'
            ? 'shopping'
            : tab === 'gaming'
            ? 'games'
            : tab === 'emulation'
              ? 'games'
              : tab === 'extensions'
                ? 'extensions'
                : 'applications'
      emptyEl.textContent = `No matching ${what}`
    } else {
      emptyEl.textContent =
        tab === 'web'
          ? emptyWebText()
          : tab === 'shop'
            ? emptyShopText()
            : tab === 'gaming'
            ? emptyGamesText()
            : tab === 'emulation'
              ? emptyEmulationText()
              : tab === 'extensions'
                ? emptyExtensionsText()
                : emptyAppsText()
    }
    // The Games tab goes on to draw its programs rail under the note; no other tab has more to add.
    if (tab !== 'gaming') return
  } else {
    emptyEl.hidden = true
  }
  const appendTiles = (items, target, build = tileFor) => {
    if (!items.length) return
    target.hidden = false
    const fragment = document.createDocumentFragment()
    items.forEach((item) => fragment.append(build(item)))
    target.append(fragment)
  }
  appendTiles(defaultVisible, defaultGridEl)
  webGamesGrid.setAttribute('aria-label', tab === 'apps' ? 'Web applications' : 'Web games')
  appendTiles(webVisible, webGamesGrid)
  appendTiles(addedVisible, gridEl)
  // One line between the launchers and the web games, one before the user's own. Applications and
  // Entertainment keep their line even before anything has been added; Games draws it only when
  // there is something below it.
  webGridRuleEl.hidden = !(defaultVisible.length && webVisible.length)
  gridRuleEl.hidden =
    defaultVisible.length + webVisible.length === 0 || (addedVisible.length === 0 && tab === 'gaming')
  // The rail holds NetStar Shell's own programs on every tab, so it always draws the program tile.
  appendTiles(programsVisible, programsEl, appTile)
  // The grid keeps clear of the rail: it sits in the right margin, outside the scrolling area.
  document.body.classList.toggle('has-programs', !programsEl.hidden)
  syncDockSpace()
  // The plates were just redrawn, so no name is under the pointer any more.
  setHomeTitleTile(null)
  scheduleFitNames()
  // The column follows what the shelf on screen holds, whichever tab or style drew it.
  syncDetailsColumn()
}

// A tile with no icon of its own wears the name's first letter, the way a launcher that is not
// installed here does.
function nameInitial(title) {
  const initial = document.createElement('span')
  initial.className = 'tile-initial'
  initial.textContent = (String(title || '').trim().charAt(0) || '?').toUpperCase()
  return initial
}

// One program as the shell sees it at this moment, with the rail redrawn if it changed, or null when
// the list cannot be read. A faded tile asks this before it sends the click to the Store.
async function readProgram(id) {
  try {
    const result = await api.programs()
    const list = Array.isArray(result && result.programs) ? result.programs : []
    const found = list.find((entry) => entry.id === id) || null
    if (found) setApps(result)
    return found
  } catch {
    return null
  }
}

async function launchProgram(program) {
  if (!api) return
  showGamesNote('')
  // The built-in Disc tile opens the disc sheet in this page at once, with no main-process round trip
  // and no window resize.
  if (program && program.builtin) {
    openDisc(program.builtin === 'builder' ? 'builder' : 'loader')
    input.value = ''
    applyFilter()
    return
  }
  const result = await api.launchProgram(program.id)
  if (result && result.ok === false) {
    showGamesNote(result.error || `${program.label || program.name} could not start.`)
  }
  input.value = ''
  applyFilter()
}

// A web game on the Games tab: the same site icon a Web tile wears, opened by Brave in app mode.
function webGameTile(game) {
  const tile = tileShell(game, `${game.name} — ${game.url}`)
  // The tile names itself, so an icon that lands later is put on this tile without a redraw.
  tile.dataset.id = String(game.id)

  const iconWrap = document.createElement('span')
  iconWrap.className = 'tile-icon'
  iconWrap.append(iconNode({ icon: game.icon, url: game.url }))

  const name = document.createElement('span')
  name.className = 'tile-name'
  name.textContent = game.name

  tile.append(iconWrap, name)
  tile.addEventListener('click', () => launchGame(game))
  return tile
}

function platformLabel(slug) {
  // The titles list's first shelves are the PC itself and the web games, neither of which is one of
  // the emulator's platforms.
  if (slug === PC_PLATFORM.slug) return PC_PLATFORM.name
  if (slug === WEB_PLATFORM.slug) return WEB_PLATFORM.name
  const known = (platformChoices || []).find((platform) => platform.slug === slug)
  return known ? known.name : String(slug || '')
}

function showGamesNote(message) {
  gamesNoteEl.hidden = !message
  gamesNoteEl.textContent = message || ''
}

// How many games still have no cover, with one button to retry them all: this is the way
// back for a library added before IGDB was set up.
function renderArtNote() {
  // The note belongs to the Titles shelf, which is where the hand-added games are drawn; Stores is
  // a shelf of launchers and web games that carry no box art of their own.
  const onTitles = tab === 'emulation' || (tab === 'gaming' && gameFilter === 'titles')
  const missing = onTitles && loaded ? myGames.filter((game) => game.kind !== 'web' && !game.art).length : 0
  artNote.hidden = missing === 0
  if (missing === 0) return
  artNoteText.textContent = missing === 1 ? '1 game has no box art.' : `${missing} games have no box art.`
  artNoteButton.disabled = artLookupRunning
  artNoteButton.textContent = artLookupRunning ? 'Looking…' : 'Look up box art'
}

// A game added by hand: its own icon when the file or the site has one, its initial until art
// lands, and the edit and remove buttons every entry the user made carries.
async function launchMyGame(game) {
  if (!api) return
  showGamesNote('')
  const result = await api.launchMyGame(game.id)
  if (result && result.ok === false) {
    showGamesNote(result.error || `${game.name} could not start.`)
  } else {
    input.value = ''
    applyFilter()
  }
}

function myGameTile(game) {
  const detail = game.kind === 'rom' ? platformLabel(game.platform) : game.kind === 'web' ? game.url : game.target
  const tile = tileShell(game, `${game.name} — ${detail}`)
  // The details column reads these rather than looking the game up again.
  tile.dataset.name = game.name
  tile.dataset.slug = game.kind === 'rom' ? String(game.platform || '') : ''
  tile.dataset.path = game.kind === 'web' ? '' : String(game.target || '')
  tile.dataset.url = game.kind === 'web' ? String(game.url || game.target || '') : ''
  tile.dataset.art = (game.art && game.art.image) || ''

  const iconWrap = document.createElement('span')
  iconWrap.className = 'tile-icon'
  if (game.art && game.art.image) {
    // The box art IGDB found, so one game looks the same wherever it is listed. It is drawn in the
    // shape a cover has, three wide by four tall.
    tile.classList.add('tile-cover')
    const cover = document.createElement('img')
    cover.className = 'tile-art'
    cover.alt = ''
    cover.src = game.art.image
    iconWrap.append(cover)
  } else {
    iconWrap.append(gameIconNode(game))
  }

  const name = document.createElement('span')
  name.className = 'tile-name'
  name.textContent = game.name

  tile.append(iconWrap, name)
  tile.append(tileEdit(game, () => openEdit('game', game)))
  tile.append(
    tileRemove(game, async () => {
      const result = await api.removeGame(game.id)
      if (result && result.ok) setMyGames(result)
    }),
  )
  tile.addEventListener('click', () => launchMyGame(game))
  return tile
}

function setMyGames(result) {
  myGames = Array.isArray(result && result.entries) ? result.entries : []
  loaded = true
  applyFilter()
}

async function loadMyGames() {
  if (!api || typeof api.myGames !== 'function') return
  try {
    setMyGames(await api.myGames())
  } catch {
    // the tab keeps whatever it already had; the next open asks again
  }
}

async function loadPlatformChoices() {
  if (platformChoices !== null || !api || typeof api.gamePlatforms !== 'function') return platformChoices || []
  try {
    platformChoices = await api.gamePlatforms()
  } catch {
    platformChoices = []
  }
  return platformChoices
}

function fillPlatformOptions(select, selected) {
  select.textContent = ''
  for (const platform of platformChoices || []) {
    const option = document.createElement('option')
    option.value = platform.slug
    option.textContent = platform.name
    if (platform.slug === selected) option.selected = true
    select.append(option)
  }
  if (platformChoices === null) loadPlatformChoices().then(() => fillPlatformOptions(select, selected))
}

async function launchGame(game) {
  if (!api) return
  const result = await api.launchGame(game.id)
  if (!result || result.ok !== false) {
    input.value = ''
    applyFilter()
  }
}

async function launchSite(site) {
  if (!api) return
  showGamesNote('')
  const result = await api.launch(site.id)
  // Without Brave there is no site window; the note says why rather than the click doing nothing.
  if (result && result.ok === false) {
    showGamesNote(result.error || `${site.name} could not open.`)
  }
  input.value = ''
  applyFilter()
  input.focus()
}

function buildPowerMenu() {
  powerMenu.textContent = ''
  for (const action of powerActionList()) {
    const item = document.createElement('button')
    item.type = 'button'
    item.className = action.danger ? 'power-item danger' : 'power-item'
    item.textContent = action.label
    item.addEventListener('click', async () => {
      powerMenu.hidden = true
      if (api) await api.action(action.id).catch(() => {})
    })
    powerMenu.append(item)
  }
}

function setSites(result) {
  const all = Array.isArray(result && result.sites) ? result.sites : []
  const defaults = Array.isArray(result && result.defaults) ? result.defaults : all.filter((site) => site.builtin)
  const added = Array.isArray(result && result.added)
    ? result.added
    : all.filter((site) => !site.builtin && site.section !== 'apps')
  const webAppsList = Array.isArray(result && result.webApps)
    ? result.webApps
    : all.filter((site) => !site.builtin && site.section === 'apps')
  // The Entertainment tab draws from `sites`; the Applications tab's web applications are kept
  // apart so they do not turn up in both grids.
  sites = [...defaults, ...added]
  webApps = webAppsList
  // The sections the harvest found, each with its label: the sorts are built from these, not from a
  // list kept here.
  fmhySorts = (result && result.sorts) || {}
  sortTables.clear()
  loaded = true
  renderWebSorts()
  applyFilter()
}

// The sorts in the drop-down: one tab per sort of site that has any, with how many sites it holds. The
// counts are totals, not the search's results, so the list never moves under someone's fingers while
// they type. The list is rebuilt only when the kind or the counts change, so pressing a sort does not
// pull the button out from under the pointer that pressed it.
let webSortButtons = []
let webSortSignature = ''

/**
 * Keeps a sort in the strip's view. Eleven sorts are taller than the band between the header and the
 * bar, so the strip scrolls; whatever was just pressed is brought into the band instead of being
 * left below it. Only the strip scrolls.
 */
function revealSort(strip, button) {
  if (!button || strip.hidden) return
  const frame = strip.getBoundingClientRect()
  if (frame.height <= 0) return
  const box = button.getBoundingClientRect()
  if (box.top < frame.top) strip.scrollTop += box.top - frame.top - 8
  else if (box.bottom > frame.bottom) strip.scrollTop += box.bottom - frame.bottom + 8
  syncSortCue(strip)
}

/**
 * Says which edges of the strip have sorts past them. The cue is the strip's own mask — the pill at
 * that edge fades out instead of being cut square — so nothing is added to the layout and nothing
 * sits over the tiles. Each fade goes as soon as there is nothing beyond its edge.
 */
function syncSortCue(strip) {
  const shown = !strip.hidden
  const more = shown && strip.scrollTop + strip.clientHeight < strip.scrollHeight - 1
  const above = shown && strip.scrollTop > 1
  strip.classList.toggle('has-more', more)
  strip.classList.toggle('has-more-above', above)
}

// The strips scroll with the pad's wheel, and the band grows or shrinks with the window, so each
// cue is worked out again whenever either changes.
webSortListEl.addEventListener('scroll', () => syncSortCue(webSortListEl))
webSortsEl.addEventListener('scroll', () => syncSortCue(webSortsEl))
gameCategoriesEl.addEventListener('scroll', () => syncSortCue(gameCategoriesEl))
appCategoriesEl.addEventListener('scroll', () => syncSortCue(appCategoriesEl))
emulationFiltersEl.addEventListener('scroll', () => syncSortCue(emulationFiltersEl))
window.addEventListener('resize', () => {
  syncSortCue(webSortsEl)
  syncSortCue(webSortListEl)
  syncSortCue(gameCategoriesEl)
  syncSortCue(appCategoriesEl)
  syncSortCue(emulationFiltersEl)
  // The dock's room is read from the screen, so it is measured again when the screen changes.
  syncDockSpace()
  // The tiles have changed width, so the names are measured against the width they have now.
  scheduleFitNames()
})

// A webfont is wider or narrower than the fallback it replaced, so the names are fitted again once
// the theme's fonts have landed.
if (document.fonts && document.fonts.ready) document.fonts.ready.then(scheduleFitNames)

// The plate under the pointer, or the one the pad stands on, is the one named under the chips.
document.addEventListener('pointerover', (event) => {
  const tile = event.target && event.target.closest ? event.target.closest('.grid .tile') : null
  if (tile) setHomeTitleTile(tile)
})
document.addEventListener('focusin', (event) => {
  const tile = event.target && event.target.closest ? event.target.closest('.grid .tile') : null
  if (tile) setHomeTitleTile(tile)
})

// How many sites each sort of the pressed kind holds, whatever they cost: the count is what pressing
// the sort would show before a cost narrows it again.
function sortCounts() {
  const counts = new Map()
  for (const site of sites) {
    if (site.section === 'apps' || (site.kind || 'video') !== webFilter) continue
    const sort = sortOf(site)
    counts.set(sort, (counts.get(sort) || 0) + 1)
  }
  return counts
}

// The sort a shelf opens on: the first one that holds anything, so a chip never lands on an empty
// shelf when a sort of it has tiles.
function firstWebSort() {
  const table = sortTable(webFilter)
  if (!table.length) return ''
  const counts = sortCounts()
  const first = table.find((entry) => counts.get(entry.type))
  return first ? first.type : table[0].type
}

function renderWebSorts() {
  const counts = sortCounts()
  const table = sortTable(webFilter)
  // A sort with nothing in it gets no tab, so the list is never a column of dead ends.
  const shown = table.filter((entry) => counts.get(entry.type))
  if (!shown.some((entry) => entry.type === webSort)) {
    webSort = shown.length ? shown[0].type : table.length ? table[0].type : ''
  }
  // The label is part of the signature: a section FMHY renames has the same type and the same rows, and
  // the button has to be redrawn for the new name.
  const signature = `${webFilter}|${shown.map((entry) => entry.type + ':' + (counts.get(entry.type) || 0) + ':' + entry.label).join(',')}`
  const rebuild = signature !== webSortSignature
  webSortSignature = signature
  if (rebuild) {
    webSortListEl.textContent = ''
    webSortButtons = []
  }
  if (rebuild) for (const entry of shown) {
    const tabButton = document.createElement('button')
    tabButton.type = 'button'
    tabButton.className = 'xrated-type'
    tabButton.setAttribute('role', 'tab')
    tabButton.setAttribute('aria-selected', String(entry.type === webSort))
    tabButton.dataset.type = entry.type
    const label = document.createElement('span')
    label.textContent = entry.label
    const count = document.createElement('span')
    count.className = 'xrated-type-count'
    count.textContent = String(counts.get(entry.type) || 0)
    tabButton.append(label, count)
    tabButton.addEventListener('click', () => {
      webSort = entry.type
      for (const button of webSortButtons) {
        button.setAttribute('aria-selected', String(button.dataset.type === webSort))
      }
      // A choice closes the drop-down, so the grid it changed is not left behind an open menu.
      setWebSorts(false)
      // render() brings the pressed sort into the strip's band on its way through applyFilter.
      applyFilter()
    })
    webSortListEl.append(tabButton)
    webSortButtons.push(tabButton)
  }
  for (const button of webSortButtons) {
    button.setAttribute('aria-selected', String(button.dataset.type === webSort))
  }
}

// The category strip down the left of the Games grids: one tab per category that has tiles in the
// chip in view, with how many. Rebuilt only when the chip or the counts change, so pressing a
// category does not pull the button out from under the pointer (or the keyboard) that pressed it.
let gameCategoryButtons = []
let gameCategorySignature = ''

function renderGameCategories() {
  const counts = gameCategoryCounts()
  // A category with nothing in it gets no tab, so the strip is never a column of dead ends.
  const shown = gameCategoryTable(counts).filter((entry) => counts.get(entry.id))
  if (!shown.some((entry) => entry.id === selectedGameCategory())) {
    setSelectedGameCategory(firstGameCategory(counts))
  }
  const signature = `${tab}|${gameFilter}|${shown.map((entry) => `${entry.id}:${counts.get(entry.id)}`).join(',')}`
  if (signature !== gameCategorySignature) {
    gameCategorySignature = signature
    gameCategoriesEl.textContent = ''
    gameCategoryButtons = []
    for (const entry of shown) {
      const tabButton = document.createElement('button')
      tabButton.type = 'button'
      tabButton.className = 'xrated-type'
      tabButton.setAttribute('role', 'tab')
      tabButton.setAttribute('aria-selected', String(entry.id === selectedGameCategory()))
      tabButton.dataset.category = entry.id
      const label = document.createElement('span')
      label.textContent = entry.label
      const count = document.createElement('span')
      count.className = 'xrated-type-count'
      count.textContent = String(counts.get(entry.id) || 0)
      tabButton.append(label, count)
      tabButton.addEventListener('click', () => {
        setSelectedGameCategory(entry.id)
        for (const button of gameCategoryButtons) {
          button.setAttribute('aria-selected', String(button.dataset.category === entry.id))
        }
        // render() brings the pressed category into the strip's band on its way through applyFilter.
        applyFilter()
      })
      gameCategoriesEl.append(tabButton)
      gameCategoryButtons.push(tabButton)
    }
  }
  for (const button of gameCategoryButtons) {
    button.setAttribute('aria-selected', String(button.dataset.category === selectedGameCategory()))
  }
}

// The category strip down the left of the Applications grids: one tab per category that has tiles
// in the chip in view, with how many. Rebuilt only when the chip or the counts change, so pressing
// a category does not pull the button out from under the pointer (or the keyboard) that pressed it.
let appCategoryButtons = []
let appCategorySignature = ''

function renderAppCategories() {
  const counts = appCategoryCounts()
  // A category with nothing in it gets no tab, so the strip is never a column of dead ends.
  const shown = APP_CATEGORIES.filter((entry) => counts.get(entry.id))
  if (!shown.some((entry) => entry.id === selectedAppCategory())) {
    setSelectedAppCategory(firstAppCategory(counts))
  }
  const signature = `${appsFilter}|${shown.map((entry) => `${entry.id}:${counts.get(entry.id)}`).join(',')}`
  if (signature !== appCategorySignature) {
    appCategorySignature = signature
    appCategoriesEl.textContent = ''
    appCategoryButtons = []
    for (const entry of shown) {
      const tabButton = document.createElement('button')
      tabButton.type = 'button'
      tabButton.className = 'xrated-type'
      tabButton.setAttribute('role', 'tab')
      tabButton.setAttribute('aria-selected', String(entry.id === selectedAppCategory()))
      tabButton.dataset.category = entry.id
      const label = document.createElement('span')
      label.textContent = entry.label
      const count = document.createElement('span')
      count.className = 'xrated-type-count'
      count.textContent = String(counts.get(entry.id) || 0)
      tabButton.append(label, count)
      tabButton.addEventListener('click', () => {
        setSelectedAppCategory(entry.id)
        for (const button of appCategoryButtons) {
          button.setAttribute('aria-selected', String(button.dataset.category === entry.id))
        }
        // render() brings the pressed category into the strip's band on its way through applyFilter.
        applyFilter()
      })
      appCategoriesEl.append(tabButton)
      appCategoryButtons.push(tabButton)
    }
  }
  for (const button of appCategoryButtons) {
    button.setAttribute('aria-selected', String(button.dataset.category === selectedAppCategory()))
  }
}

function setApps(result) {
  apps = Array.isArray(result && result.programs) ? result.programs : []
  loaded = true
  applyFilter()
}

async function loadPrograms() {
  if (!api) return
  // The two lists are read apart. The extensions come from the user's own folder, and a folder that
  // cannot be read must not empty Applications; a program list that cannot be read must not empty
  // the Extensions tab either.
  extensions = await readExtensions()
  try {
    setApps(await api.programs())
  } catch {
    setApps({ programs: [] })
  }
}

// The extensions in their own folder, or the ones already on screen when that read fails.
async function readExtensions() {
  if (!api || typeof api.extensions !== 'function') return extensions
  try {
    const rows = await api.extensions()
    return Array.isArray(rows) ? rows : []
  } catch {
    return extensions
  }
}

/**
 * The Store installs a program while the launcher waits behind it, so the rail is read again when
 * the launcher comes back to the front. It is not polled: a re-read rebuilds the grid, and doing that
 * on a timer would move the focus out from under whoever is browsing. Nothing changed, nothing is
 * redrawn.
 */
async function refreshProgramsIfChanged() {
  if (!api) return
  // A folder dropped into the Extensions folder while the launcher was behind something shows up on
  // this same focus, without a restart. Its read is apart from the programs' one, so neither can
  // empty the other.
  const installed = await readExtensions()
  const extensionKey = (list) =>
    list
      .map((extension) => `${extension.id}:${extension.name}:${extension.kind}:${extension.glyph}`)
      .sort()
      .join('|')
  if (extensionKey(installed) !== extensionKey(extensions)) {
    extensions = installed
    applyFilter()
  }
  try {
    const result = await api.programs()
    const next = Array.isArray(result && result.programs) ? result.programs : []
    // The missing flag belongs in the key: when the Store installs a program the list keeps the same
    // ids, and only the flag turns from missing to present. Comparing ids alone left Escapes faded
    // and sent its click to the Store long after it was installed.
    const key = (list) =>
      list
        .map((program) => `${program.id}:${program.missing ? 'missing' : 'here'}`)
        .sort()
        .join('|')
    if (key(next) !== key(apps)) setApps(result)
  } catch {
    // the rail keeps what it has; the next focus tries again
  }
}

window.addEventListener('focus', refreshProgramsIfChanged)

async function loadGames() {
  if (!api) return
  loadPlatformChoices()
  loadMyGames()
  let result
  try {
    result = await api.gaming()
  } catch {
    return // keep what is on screen; the next open tries again
  }
  const next = Array.isArray(result && result.games) ? result.games : []
  const nextWeb = Array.isArray(result && result.webGames) ? result.webGames : []
  // A launcher installed while NetStar Shell ran turns up on the next open; when nothing changed the tab
  // is left as it is, so an open list is not rebuilt.
  if (JSON.stringify(next) === JSON.stringify(games) && JSON.stringify(nextWeb) === JSON.stringify(webGames)) return
  games = next
  webGames = nextWeb
  loaded = true
  applyFilter()
}

// An icon that was still being fetched when the list arrived: swap it in without disturbing the
// text being searched for.
function mergeIcons(result) {
  const list = Array.isArray(result && result.sites) ? result.sites : []
  if (!list.length) return
  const byId = new Map(list.map((site) => [site.id, site]))
  let changed = false
  const merged = (entries) =>
    entries.map((site) => {
      const next = byId.get(site.id)
      if (next && next.icon && next.icon !== site.icon) {
        changed = true
        return { ...site, icon: next.icon }
      }
      return site
    })
  sites = merged(sites)
  webApps = merged(webApps)
  if (!changed || (tab !== 'web' && tab !== 'apps')) return
  applyFilter()
}

// A web game's icon that was still being fetched when the list arrived: swap it in the same way
// the sites' are, so unlocking the Adult section fills its tiles without a restart.
function mergeGameIcons(result) {
  const list = Array.isArray(result) ? result : []
  if (!list.length) return
  const byId = new Map(list.map((game) => [String(game.id), game]))
  let changed = false
  webGames = webGames.map((game) => {
    const next = byId.get(String(game.id))
    if (next && next.icon && next.icon !== game.icon) {
      changed = true
      return { ...game, icon: next.icon }
    }
    return game
  })
  if (!changed || tab !== 'gaming') return
  paintGameIcons(list)
}

// An icon that landed after the grid was drawn goes straight onto its tile: redrawing the whole
// shelf once per batch of icons would flicker the rows and rasterise every tile again for a handful
// of images. A tile that is not on screen — another chip is open — is left for its next draw.
function paintGameIcons(list) {
  for (const game of list) {
    const icon = String(game.icon || '')
    if (!icon || icon.startsWith('data:image/svg')) continue
    const tile = webGamesGrid.querySelector(`[data-id="${CSS.escape(String(game.id))}"]`)
    const logo = tile && tile.querySelector('img.tile-logo')
    if (logo) logo.src = icon
  }
}

async function loadSites() {
  if (!api) {
    render()
    return
  }
  try {
    setSites(await api.sites())
  } catch {
    setSites({ sites: [] })
  }
}

// Newer DualSense revisions wire the outer two LEDs together and the inner two together, so only
// symmetrical patterns can light. Mirroring a mask shows what the pad will actually do.
function mirroredBits(pattern) {
  return (
    ((pattern & 0x01) << 4) |
    ((pattern & 0x10) >> 4) |
    ((pattern & 0x02) << 2) |
    ((pattern & 0x08) >> 2) |
    (pattern & 0x04)
  )
}

// The pad decides which selections are possible, so its capabilities are read with the settings.
async function syncLedCaps() {
  if (api) {
    try {
      const caps = await api.ledCaps()
      ledsMirrored = Boolean(caps && caps.mirrored)
    } catch {
      ledsMirrored = false
    }
  }
  ledNote.hidden = !ledsMirrored
  ledNote.textContent = ledsMirrored ? 'This pad lights its dots in mirror pairs, so patterns stay symmetrical.' : ''
  if (ledsMirrored) {
    const mirrored = mirroredBits(leds.pattern)
    if (mirrored !== leds.pattern) {
      leds.pattern = mirrored
      await applyLeds()
      return
    }
  }
  renderLeds()
}

function buildLeds() {
  for (let bit = 0; bit < 5; bit += 1) {
    const dot = document.createElement('button')
    dot.type = 'button'
    dot.className = 'led-dot'
    dot.dataset.bit = String(bit)
    dot.setAttribute('aria-pressed', 'false')
    dot.setAttribute('aria-label', `Player dot ${bit + 1}`)
    dot.addEventListener('click', () => {
      // On a mirrored pad a click picks the pair, since an odd selection could never be shown.
      leds.pattern ^= ledsMirrored ? (1 << bit) | (1 << (4 - bit)) : 1 << bit
      renderLeds()
      applyLeds()
    })
    ledDots.append(dot)
  }
}

function rgbParts(colour) {
  const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(String(colour || ''))
  return match ? [parseInt(match[1], 16), parseInt(match[2], 16), parseInt(match[3], 16)] : null
}

function rgbHex(parts) {
  return `#${parts
    .map((value) => Math.max(0, Math.min(255, Math.round(value))).toString(16).padStart(2, '0'))
    .join('')}`
}

function buildLedColours() {
  if (!ledColourGrid || ledColourGrid.children.length) return
  for (const colour of LED_PRESETS) {
    const swatch = document.createElement('button')
    swatch.type = 'button'
    swatch.className = 'led-swatch'
    swatch.dataset.colour = colour
    swatch.style.setProperty('--swatch', colour)
    swatch.setAttribute('aria-label', `Lightbar colour ${colour}`)
    swatch.setAttribute('aria-pressed', 'false')
    swatch.addEventListener('click', () => setLedColour(colour))
    ledColourGrid.append(swatch)
  }
}

function renderLeds() {
  const colour = String(leds.colour || DEFAULT_LEDS.colour).toLowerCase()
  const parts = rgbParts(colour) || rgbParts(DEFAULT_LEDS.colour)
  if (ledColourValue) ledColourValue.textContent = colour
  if (ledColourPreview) ledColourPreview.style.setProperty('--led-colour', colour)
  if (ledColourGrid) {
    for (const swatch of ledColourGrid.querySelectorAll('.led-swatch')) {
      swatch.setAttribute('aria-pressed', String(swatch.dataset.colour === colour))
    }
  }
  for (const [input, label, index] of [
    [ledRed, ledRedValue, 0],
    [ledGreen, ledGreenValue, 1],
    [ledBlue, ledBlueValue, 2],
  ]) {
    if (!input) continue
    input.value = String(parts[index])
    if (label) label.textContent = String(parts[index])
  }
  ledDots.querySelectorAll('.led-dot').forEach((dot) => {
    dot.setAttribute('aria-pressed', String(Boolean(leds.pattern & (1 << Number(dot.dataset.bit)))))
  })
}

function setLedColour(colour) {
  leds.colour = colour
  renderLeds()
  applyLedsSoon()
}

async function applyLeds() {
  clearTimeout(ledTimer)
  if (!api) return
  const saved = await api.setLeds({ colour: leds.colour, pattern: leds.pattern })
  if (saved) leds = { colour: saved.colour, pattern: saved.pattern }
  renderLeds()
}

// The colour sliders fire on every step of a drag; the pad only needs the settled value.
function applyLedsSoon() {
  clearTimeout(ledTimer)
  ledTimer = setTimeout(applyLeds, 150)
}

// A different controller has its own saved values, so they are read whenever the Controller pane
// is opened rather than only once at start-up.
async function refreshLeds() {
  if (api) {
    try {
      const saved = await api.leds()
      if (saved) leds = { colour: saved.colour, pattern: saved.pattern }
    } catch {
      // keep the current values
    }
  }
  await syncLedCaps()
}

async function loadLeds() {
  buildLeds()
  buildLedColours()
  renderLeds()
  await refreshLeds()
}

function renderPointerAppearance() {
  if (!pointerSize) return
  pointerSize.value = String(prefs.pointerSize || 32)
  pointerMotion.value = prefs.pointerMotion || 'spin'
  pointerShapes.checked = prefs.pointerShapes !== 'arrow'
}

function renderPointer() {
  pointerEnabled.checked = pointer.enabled
  pointerSpeed.value = String(pointer.speed)
  pointerSpeed.disabled = !pointer.enabled
  pointerSpeedValue.textContent = String(pointer.speed)
  pointerDeadzone.value = String(Math.round(pointer.deadzone * 100))
  pointerDeadzone.disabled = !pointer.enabled
  pointerDeadzoneValue.textContent = `${Math.round(pointer.deadzone * 100)}%`
  pointerCurve.value = String(pointer.curve)
  pointerCurve.disabled = !pointer.enabled
  pointerCurveValue.textContent = `${Number(pointer.curve).toFixed(2)}×`
  pointerScroll.value = String(pointer.scroll)
  pointerScroll.disabled = !pointer.enabled
  pointerScrollValue.textContent = String(pointer.scroll)
  pointerSpin.value = String(Math.round(pointer.spin * 100))
  pointerSpin.disabled = !pointer.enabled
  pointerSpinValue.textContent = `${Math.round(pointer.spin * 100)}%`
}

async function applyPointer() {
  if (!api) return
  // The values here are what was asked for; the reply is only the store's clamped copy, so it is
  // not written back over a change made while the request was in flight.
  await api.setPointer({
    enabled: pointer.enabled,
    speed: pointer.speed,
    deadzone: pointer.deadzone,
    curve: pointer.curve,
    scroll: pointer.scroll,
    spin: pointer.spin,
  })
  renderPointer()
}

// A slider fires on every step of a drag; the mapping only needs the settled value.
function applyPointerSoon() {
  clearTimeout(pointerTimer)
  pointerTimer = setTimeout(applyPointer, 150)
}

async function loadPointer() {
  renderPointer()
  if (!api) return
  try {
    const saved = await api.pointer()
    if (saved) pointer = { ...pointer, ...saved }
  } catch {
    // keep the defaults
  }
  renderPointer()
}

function renderTriggerEffects() {
  for (const [mode, strength, label, effect] of [
    [triggerModeLeft, triggerStrengthLeft, triggerStrengthLeftValue, triggerEffects.left],
    [triggerModeRight, triggerStrengthRight, triggerStrengthRightValue, triggerEffects.right],
  ]) {
    mode.value = effect.mode
    strength.value = String(effect.strength)
    label.textContent = `${effect.strength}%`
    strength.disabled = effect.mode === 'off'
  }
}

async function applyTriggerEffects() {
  if (!api) return
  const saved = await api.setTriggers({ left: triggerEffects.left, right: triggerEffects.right })
  if (saved && saved.left && saved.right) {
    triggerEffects = { left: { ...saved.left }, right: { ...saved.right } }
  }
  renderTriggerEffects()
}

// The slider fires on every step of a drag; the saved preset only needs the settled value.
function applyTriggerEffectsSoon() {
  clearTimeout(triggerTimer)
  triggerTimer = setTimeout(applyTriggerEffects, 150)
}

async function loadTriggerEffects() {
  renderTriggerEffects()
  if (!api) return
  try {
    const saved = await api.triggers()
    if (saved && saved.left && saved.right) {
      triggerEffects = { left: { ...saved.left }, right: { ...saved.right } }
    }
  } catch {
    // keep the defaults
  }
  renderTriggerEffects()
}

pointerEnabled.addEventListener('change', () => {
  pointer.enabled = pointerEnabled.checked
  renderPointer()
  applyPointer()
})

pointerSpeed.addEventListener('input', () => {
  pointer.speed = Number(pointerSpeed.value)
  pointerSpeedValue.textContent = String(pointer.speed)
  applyPointerSoon()
})

pointerDeadzone.addEventListener('input', () => {
  pointer.deadzone = Number(pointerDeadzone.value) / 100
  pointerDeadzoneValue.textContent = `${Math.round(pointer.deadzone * 100)}%`
  applyPointerSoon()
})

pointerCurve.addEventListener('input', () => {
  pointer.curve = Number(pointerCurve.value)
  pointerCurveValue.textContent = `${Number(pointer.curve).toFixed(2)}×`
  applyPointerSoon()
})

pointerScroll.addEventListener('input', () => {
  pointer.scroll = Number(pointerScroll.value)
  pointerScrollValue.textContent = String(pointer.scroll)
  applyPointerSoon()
})

pointerSpin.addEventListener('input', () => {
  pointer.spin = Number(pointerSpin.value) / 100
  pointerSpinValue.textContent = `${Math.round(pointer.spin * 100)}%`
  applyPointerSoon()
})

for (const [side, mode] of [
  ['left', triggerModeLeft],
  ['right', triggerModeRight],
]) {
  mode.addEventListener('change', () => {
    triggerEffects[side].mode = mode.value
    renderTriggerEffects()
    applyTriggerEffects()
  })
}

for (const [side, strength, label] of [
  ['left', triggerStrengthLeft, triggerStrengthLeftValue],
  ['right', triggerStrengthRight, triggerStrengthRightValue],
]) {
  strength.addEventListener('input', () => {
    triggerEffects[side].strength = Number(strength.value)
    label.textContent = `${triggerEffects[side].strength}%`
    applyTriggerEffectsSoon()
  })
}

// The settings sheet's sections. Only the title and subtitle change with the section; the
// controls stay in the page, so their ids keep working with the code that already knows them.
const SYSTEM_PANES = new Set(['audio', 'wifi', 'bluetooth'])
const SECTIONS = {
  input: { title: 'Input', subtitle: 'How the controller drives the desktop, and its triggers and lights.' },
  theme: { title: 'Theme', subtitle: 'Font, accent colour, start button and backdrop dimming.' },
  wifi: { title: 'Wi-Fi', subtitle: 'Wireless networks, radio and saved profiles.' },
  bluetooth: { title: 'Bluetooth', subtitle: 'Radio, paired devices and pairing.' },
  audio: { title: 'Audio', subtitle: 'Output, input, volume and mute.' },
      display: { title: 'Display', subtitle: 'The screen the launcher uses, plus monitors and the primary display.' },
  power: { title: 'Power', subtitle: 'Battery, power plans and shut down actions.' },
  family: {
    title: 'Family Management',
    subtitle: 'The PIN, and the Adult section it unlocks.',
  },
  profiles: {
    title: 'Profiles',
    subtitle: 'Each person gets their own tiles, settings, history and game saves.',
  },
  emulation: {
    title: 'Emulation',
    subtitle: 'The library folders, its BIOS and which emulator each platform opens in.',
  },
  devices: { title: 'Devices', subtitle: 'The Remote phone app, and the phones paired with this computer.' },
  credentials: {
    title: 'API',
    subtitle: 'The keys for the services the launcher talks to.',
  },
  advanced: {
    title: 'Advanced',
    subtitle: 'Where games and emulators live.',
  },
  about: { title: 'About', subtitle: 'Version and shortcuts.' },
}
let settingsVisible = false
let section = 'input'
let settingsOrigin = 'launcher'
let settingsStage = 'nav'

// The saved look: NetStar Shell's UI font choice, an accent colour, backdrop dimming, and the
// NetStar Shell-style start button glyph or custom image.
const DEFAULT_PREFS = {
  kiosk: false,
  sounds: true,
  viewStyle: 'auto',
  uiFont: 'gaming',
  menuStyle: 'menu',
  palette: '',
  accent: '#38bdf8',
  secondary: '',
  dim: 0.9,
  backdropImage: '',
  backdropImageName: '',
  backdropBlur: 0,
  displayId: '',
  pointerSize: 32,
  pointerMotion: 'spin',
  pointerShapes: 'all',
  startIcon: 'grid_view',
  startIconImage: '',
  startIconImageName: '',
}
let prefs = { ...DEFAULT_PREFS }
let prefsTimer = null

function showSection(name) {
  if (!SECTIONS[name]) return
  section = name
  for (const tab of settingsTabs) tab.setAttribute('aria-selected', String(tab.dataset.section === name))
  for (const pane of settingsPanes) pane.hidden = pane.dataset.pane !== name
  // A section opens at its top: About is long, and its heading is what says where the reader is.
  if (settingsBody) settingsBody.scrollTop = 0
  settingsHeading.textContent = SECTIONS[name].title
  settingsSubtitle.textContent = SECTIONS[name].subtitle
  const closeLauncher = settingsOrigin === 'bar' && SYSTEM_PANES.has(name)
  const backLabel = closeLauncher ? 'Close the launcher' : 'Back to the launcher'
  settingsBack.setAttribute('aria-label', backLabel)
  if (name === 'input') {
    // A different pad may be attached since the settings were last opened, with its own lights.
    refreshLeds()
    refreshController()
  }
  if (name === 'wifi') {
    refreshWifi().then(() => {
      if (wifiState.radioOn && !wifiScanning) scanNetworks()
    })
  }
  if (name === 'bluetooth') refreshBluetooth()
  if (name === 'audio') refreshAudio()
  if (name === 'display') {
    refreshDisplay()
    refreshDisplays()
  }
  if (name === 'power') refreshPower()
  if (name === 'credentials') refreshApiKeys()
  if (name === 'family') refreshParental()
  if (name === 'profiles') refreshProfiles()
  if (name === 'advanced') {
    refreshGamingPaths()
    refreshAutostart()
  }
  if (name === 'emulation') {
    // The folders are the same ones Advanced edits, so the same editor fills them here, together
    // with the BIOS, the RetroAchievements pair and the platforms' wiring.
    refreshGamingPaths()
    refreshApiKeys()
    refreshEmulationManage()
  }
  if (name === 'about') {
    renderAbout()
    startAboutStats()
  } else {
    stopAboutStats()
  }
}

// The keys live in the profile (api-keys.js); the fields are the only way in or out.
async function refreshApiKeys() {
  if (!api || typeof api.apiKeys !== 'function') return
  try {
    const keys = await api.apiKeys()
    apiIgdbId.value = (keys.igdb && keys.igdb.clientId) || ''
    apiIgdbSecret.value = (keys.igdb && keys.igdb.clientSecret) || ''
    apiRealDebridToken.value = (keys.realdebrid && keys.realdebrid.token) || ''
    apiRetroUsername.value = (keys.retroachievements && keys.retroachievements.username) || ''
    apiRetroKey.value = (keys.retroachievements && keys.retroachievements.key) || ''
    apiGithubToken.value = (keys.github && keys.github.token) || ''
    apiTmdbKey.value = (keys.tmdb && keys.tmdb.key) || ''
    apiTmdbToken.value = (keys.tmdb && keys.tmdb.token) || ''
    apiTvdbKey.value = (keys.tvdb && keys.tvdb.key) || ''
    apiAnilistToken.value = (keys.anilist && keys.anilist.token) || ''
    apiStashdbKey.value = (keys.stashdb && keys.stashdb.key) || ''
    apiTheporndbToken.value = (keys.theporndb && keys.theporndb.token) || ''
    apiNote.hidden = true
  } catch {
    // the fields keep whatever is in them; saving still reports its own failure
  }
}

// --- Controller navigation for Settings ----------------------------------------------------------

function setPadFocus(element) {
  if (!element) return
  if (settingsNav && settingsNav.contains(element)) settingsStage = 'nav'
  else if (settingsPanes.some((pane) => pane.contains(element))) settingsStage = 'pane'
  syncSettingsBackLabel()
  if (element === padFocus) return
  if (padFocus) padFocus.classList.remove('pad-focus')
  padFocus = element
  padFocus.classList.add('pad-focus')
  padFocus.focus({ preventScroll: false })
}

// The sheet is two levels: the section list on the left, then the section's controls on the
// right. Back is the only way between them, and only the left level closes the sheet.
function syncSettingsBackLabel() {
  if (!settingsBack) return
  let label = settingsStage === 'pane' ? 'Back to the sections' : 'Back to the launcher'
  if (settingsStage !== 'pane' && settingsOrigin === 'bar' && SYSTEM_PANES.has(section)) {
    label = 'Close the launcher'
  }
  settingsBack.setAttribute('aria-label', label)
}

function focusSettingsNav() {
  settingsStage = 'nav'
  const tab = settingsTabs.find(
    (node) => node.dataset.section === section && node.offsetParent !== null,
  )
  setPadFocus(tab || settingsTabs[0] || null)
}

function settingsPaneFocusables() {
  const pane = settingsPanes.find((node) => node.dataset.pane === section && !node.hidden)
  if (!pane) return []
  return Array.from(
    pane.querySelectorAll('button, input, select, textarea, [tabindex]:not([tabindex="-1"])'),
  ).filter(
    (node) =>
      !node.disabled &&
      node.offsetParent !== null &&
      node.getAttribute('aria-hidden') !== 'true' &&
      getComputedStyle(node).visibility !== 'hidden',
  )
}

function focusSettingsPane() {
  settingsStage = 'pane'
  const focusables = settingsPaneFocusables()
  setPadFocus(focusables[0] || settingsBack)
}

function selectSettingsSection(name) {
  showSection(name)
  focusSettingsPane()
  // The pane's first control is focused for the pad, and focusing it scrolls it into view. The
  // section still opens on its heading.
  if (settingsBody) settingsBody.scrollTop = 0
}

function settingsBackStep() {
  if (!settingsVisible) return
  // A Wi-Fi password prompt is a layer of its own, so Back cancels it before leaving the section.
  if (section === 'wifi' && !wifiPassword.hidden) {
    closeWifiPassword()
    return
  }
  if (settingsStage === 'pane') {
    focusSettingsNav()
    return
  }
  leaveSettings()
}

function openSettings(name, origin = 'launcher') {
  powerMenu.hidden = true
  closeAddMenu()
  settingsOrigin = origin
  settingsVisible = true
  document.body.classList.add('settings-open')
  settingsView.hidden = false
  showSection(name || section)
  // The folder list is read when Settings opens, so a folder added outside it is still shown.
  renderMediaFolders()
  focusSettingsNav()
  if (api && typeof api.setSettingsVisible === 'function') api.setSettingsVisible(true)
}

function closeSettings() {
  if (!settingsVisible) return
  if (pinDialog && !pinDialog.hidden) closePin(false)
  stopAboutStats()
  settingsVisible = false
  settingsStage = 'nav'
  if (padFocus) padFocus.classList.remove('pad-focus')
  padFocus = null
  settingsView.hidden = true
  document.body.classList.remove('settings-open')
  if (api && typeof api.setSettingsVisible === 'function') api.setSettingsVisible(false)
  input.focus()
}

// --- Disc Loader and Disc Builder: built-in tools, in the same kind of sheet as Settings -------------

const DISC_TOOLS = {
  loader: {
    title: 'Disc Loader',
    subtitle: 'Discs in your drives, started in the emulator each platform asks for.',
  },
  builder: {
    title: 'Disc Builder',
    subtitle: 'Pick a job, a source and an output folder.',
  },
}
// One line under the heading for each builder job, as the SkyDisc Creator describes its jobs.
const DISC_BUILDER_HINTS = {
  'loader-folder': 'Pick the folder that holds your platform folders, with each game inside its platform folder. The guide below shows the layout.',
  'loader-iso': 'Pick the folder that holds your platform folders, with each game inside its platform folder. The guide below shows the layout.',
  iso: 'Pick any folder. The result is an ISO 9660 + Joliet image.',
  chd: 'Pick a .cue, .gdi or .iso image. It becomes a .chd file.',
  'chd-to-iso': 'Pick a DVD .chd file. It becomes an .iso file.',
  'chd-to-cue': 'Pick a CD .chd file. It becomes a .cue file with its track files.',
  xiso: 'Pick an Xbox game folder. It becomes a .iso (XISO).',
  'xiso-image': 'Pick a full Xbox disc image. It is rewritten in place as a XISO, and the old image is kept as .old.',
  'xiso-extract': 'Pick an Xbox .iso (XISO). It unpacks into a folder named after the image.',
  burn: 'Pick an .iso file, name the optical drive (such as E:) and tick the box to confirm.',
}

let discVisible = false
let discTool = 'loader'
let discBusy = false
let discFound = []
let discEmulators = 0
let discNatives = []
let discNativeChoices = []
let discNativeBusy = false
let discInstallBusy = false
let discCollectionGroup = null
let discCollectionOpener = null
let discReplaceAnswer = null
const discBuilder = { jobs: [], tools: {}, platformKeys: [], running: false, getting: false }

function discSay(element, text, kind = '') {
  element.textContent = text
  element.className = `setting-note disc-status ${kind}`.trim()
  element.hidden = text.length === 0
}

function openDisc(tool = 'loader') {
  powerMenu.hidden = true
  closeAddMenu()
  if (settingsVisible) closeSettings()
  discVisible = true
  document.body.classList.add('disc-open')
  discView.hidden = false
  showDiscTool(tool)
  discBack.focus()
}

function showDiscTool(name) {
  discTool = DISC_TOOLS[name] ? name : 'loader'
  for (const tab of discTabs) tab.setAttribute('aria-selected', String(tab.dataset.disc === discTool))
  for (const pane of discPanes) pane.hidden = pane.id !== `disc-${discTool}-pane`
  discBody.classList.toggle('disc-loader-on', discTool === 'loader')
  discHeading.textContent = DISC_TOOLS[discTool].title
  discSubtitle.textContent = DISC_TOOLS[discTool].subtitle
  if (discTool === 'loader') refreshDiscs()
  else refreshDiscBuilder()
}

function closeDisc() {
  if (!discVisible) return
  if (!discCollectionDialog.hidden) closeDiscCollectionDialog(false)
  if (discReplaceAnswer) discReplaceAnswer(null)
  discVisible = false
  // The next visit starts at the top of the full list again, not at the last search. This
  // runs before the sheet is hidden, because a hidden list cannot be scrolled.
  if (discSearch.value) discClearSearch()
  else discLoaderScroll.scrollTop = 0
  discView.hidden = true
  document.body.classList.remove('disc-open')
  input.focus()
}

// --- Disc Loader ---------------------------------------------------------------------------------

// Draws every disc the scan found, under the collection folder that holds it, and starts or
// installs a disc that has no problem. A disc that cannot start says why on its own card.

function discCanInstall(disc) {
  return Boolean(disc && !disc.error && disc.slug && disc.folder && disc.romPath)
}

function discRef(disc) {
  return {
    folder: disc.folder,
    file: disc.skyset || disc.plain ? disc.rom : '',
    plain: Boolean(disc.plain),
  }
}

function discGroupLabel(group) {
  return [group.drive === 'Folder' ? '' : group.drive, group.name, group.set].filter(Boolean).join(' / ')
}

function discGroupDiscs(group) {
  return discFound.filter(
    (disc) => disc.drive === group.drive && disc.collection === group.name && disc.skyset === group.set,
  )
}

/** A single-game disc sits directly on the drive, not in a collection or SkySet folder. */
function discIsSingleGame(disc) {
  return Boolean(disc && !disc.collection && !disc.skyset)
}

/** The optional box art image, shown beside a collection entry or as a large tile for one game. */
function discBoxartNode(disc, large) {
  if (!disc || !disc.boxart) return null
  const figure = document.createElement('figure')
  figure.className = `disc-boxart${large ? ' disc-boxart-large' : ''}`
  const image = document.createElement('img')
  image.src = disc.boxart
  image.alt = `${disc.name || disc.rom || 'Game'} box art`
  image.loading = 'lazy'
  image.decoding = 'async'
  image.draggable = false
  figure.append(image)
  return figure
}

function discCard(disc) {
  const card = document.createElement('article')
  const single = discIsSingleGame(disc)
  card.className = `disc-card${single ? ' disc-card-single' : ''}`
  const boxart = discBoxartNode(disc, single)
  if (boxart) {
    card.classList.add('has-boxart')
    card.append(boxart)
  }

  const info = document.createElement('div')
  info.className = 'disc-card-info'

  const head = document.createElement('div')
  head.className = 'disc-card-head'
  const drive = document.createElement('span')
  drive.className = 'disc-drive'
  const place = disc.collection ? `${disc.drive} / ${disc.collection}` : disc.drive
  drive.textContent = disc.label ? `${place} · ${disc.label}` : place
  head.append(drive)
  if (disc.emulator) {
    const chip = document.createElement('span')
    chip.className = 'disc-chip'
    chip.textContent = disc.emulator
    head.append(chip)
  }
  info.append(head)

  const title = document.createElement('h3')
  title.textContent = disc.name || disc.rom || 'No rom named'
  info.append(title)

  const line = document.createElement('p')
  line.className = 'disc-meta'
  const platformText = disc.platform ? `${disc.platform} (${disc.key})` : disc.key ? `Unknown key: ${disc.key}` : 'No emu file'
  line.textContent = disc.rom ? `${platformText} · ${disc.rom}` : platformText
  info.append(line)

  if (disc.warning) {
    const warning = document.createElement('p')
    warning.className = 'disc-meta disc-warning'
    warning.textContent = `Note: ${disc.warning}`
    info.append(warning)
  }

  if (disc.error) {
    const problem = document.createElement('p')
    problem.className = 'disc-problem'
    problem.textContent = disc.error
    info.append(problem)
  }

  const actions = document.createElement('div')
  actions.className = 'disc-card-actions'

  const button = document.createElement('button')
  button.className = 'setting-button primary'
  button.type = 'button'
  button.textContent = 'Start'
  button.disabled = Boolean(disc.error)
  button.addEventListener('click', async () => {
    if (discBusy || discInstallBusy || !api || typeof api.discStart !== 'function') return
    discBusy = true
    button.disabled = true
    discSay(discStatus, `Starting ${disc.name || disc.rom}…`)
    const result = await api.discStart({ folder: disc.folder, file: disc.skyset || disc.plain ? disc.rom : '', plain: Boolean(disc.plain) })
    discBusy = false
    if (result && result.ok) {
      const bios = result.bios ? ` Copied ${result.bios} BIOS file${result.bios === 1 ? '' : 's'} for this game.` : ''
      discSay(discStatus, `Started ${disc.name || disc.rom} in ${result.emulator}.${bios}`, 'good')
    } else {
      discSay(discStatus, (result && result.error) || 'That disc could not start.', 'bad')
      button.disabled = false
    }
  })

  const install = document.createElement('button')
  install.className = 'setting-button disc-install-button'
  install.type = 'button'
  install.textContent = 'Install'
  const canInstall = discCanInstall(disc)
  install.dataset.blocked = canInstall ? '0' : '1'
  install.disabled = !canInstall || discInstallBusy
  install.addEventListener('click', () => {
    if (!canInstall) return
    discInstallGames([disc], disc.name || disc.rom)
  })

  actions.append(button, install)
  info.append(actions)
  card.append(info)
  return card
}

/** A heading per collection folder and per SkySet folder, in the order the discs were found. */
function discSections(discs) {
  const groups = new Map()
  for (const disc of discs) {
    const key = `${disc.drive}\u0000${disc.collection}\u0000${disc.skyset}`
    if (!groups.has(key)) {
      groups.set(key, { drive: disc.drive, name: disc.collection, set: disc.skyset, discs: [] })
    }
    groups.get(key).discs.push(disc)
  }

  const nodes = []
  for (const group of groups.values()) {
    if (group.name || group.set) {
      const row = document.createElement('div')
      row.className = 'disc-collection-row'
      const heading = document.createElement('h2')
      heading.className = 'disc-collection'
      heading.textContent = discGroupLabel(group)
      const install = document.createElement('button')
      install.className = 'setting-button disc-install-button disc-install-collection'
      install.type = 'button'
      install.textContent = 'Install'
      const canInstall = discGroupDiscs(group).some(discCanInstall)
      install.dataset.blocked = canInstall ? '0' : '1'
      install.disabled = !canInstall || discInstallBusy
      install.setAttribute('aria-label', `Install games from ${heading.textContent}`)
      install.addEventListener('click', () => openDiscCollectionDialog(group))
      row.append(heading, install)
      nodes.push(row)
    }
    for (const disc of group.discs) nodes.push(discCard(disc))
  }
  return nodes
}

function openDiscCollectionDialog(group) {
  if (discInstallBusy || !group) return
  const games = discGroupDiscs(group).filter(discCanInstall)
  if (games.length === 0) return
  discCollectionGroup = { group, games }
  discCollectionOpener = document.activeElement && typeof document.activeElement.focus === 'function' ? document.activeElement : null
  const where = discGroupLabel(group)
  discCollectionTitle.textContent = where ? `Install from ${where}` : 'Install games'
  discCollectionNote.textContent = `${games.length} game${games.length === 1 ? '' : 's'} can be installed. Tick the games to install, or install the whole collection.`
  discPickAll.checked = false
  discPickAll.indeterminate = false
  const rows = games.map((disc, index) => {
    const label = document.createElement('label')
    label.className = 'disc-check disc-pick'
    const box = document.createElement('input')
    box.type = 'checkbox'
    box.className = 'disc-pick-box'
    box.dataset.index = String(index)
    box.addEventListener('change', discSyncPick)
    const text = document.createElement('span')
    text.className = 'disc-pick-text'
    const title = document.createElement('strong')
    title.textContent = disc.name || disc.rom || 'No name'
    const detail = document.createElement('small')
    detail.textContent = disc.rom ? `${disc.platform || disc.slug} · ${disc.rom}` : disc.platform || disc.slug
    text.append(title, detail)
    if (disc.boxart) {
      const art = document.createElement('span')
      art.className = 'disc-pick-art'
      const image = document.createElement('img')
      image.src = disc.boxart
      image.alt = ''
      image.loading = 'lazy'
      image.decoding = 'async'
      art.append(image)
      label.classList.add('has-boxart')
      label.append(box, art, text)
    } else {
      label.append(box, text)
    }
    return label
  })
  discPickList.replaceChildren(...rows)
  discPickList.scrollTop = 0
  discCollectionDialog.hidden = false
  discSyncPick()
  const first = discPickList.querySelector('.disc-pick-box')
  if (first) first.focus()
}

function closeDiscCollectionDialog(restoreFocus = true) {
  if (discCollectionDialog.hidden) return
  discCollectionDialog.hidden = true
  discCollectionGroup = null
  discPickList.replaceChildren()
  if (restoreFocus && discCollectionOpener && discCollectionOpener.isConnected) discCollectionOpener.focus()
  discCollectionOpener = null
}

function discSyncPick() {
  const boxes = Array.from(discPickList.querySelectorAll('.disc-pick-box'))
  const selected = boxes.filter((box) => box.checked).length
  discPickAll.checked = boxes.length > 0 && selected === boxes.length
  discPickAll.indeterminate = selected > 0 && selected < boxes.length
  discPickCount.textContent = `${selected} selected`
  discInstallSelected.disabled = selected === 0 || discInstallBusy
  discInstallSelected.textContent = selected ? `Install selected (${selected})` : 'Install selected'
  discInstallWhole.disabled = discInstallBusy || !discCollectionGroup || discCollectionGroup.games.length === 0
}

function discUpdateInstallButtons() {
  for (const button of document.querySelectorAll('.disc-install-button')) {
    if (button.dataset.blocked === '1') {
      button.disabled = true
      continue
    }
    button.disabled = discInstallBusy
  }
  if (!discCollectionDialog.hidden) discSyncPick()
}

function discAskReplace(conflicts) {
  const list = Array.isArray(conflicts) ? conflicts : []
  const names = list.map((item) => (item && item.name) || 'Game')
  if (list.length === 1) {
    const only = list[0] || {}
    const platform = only.platform ? ` (${only.platform})` : ''
    discReplaceTitle.textContent = 'Game already installed'
    discReplaceNote.textContent = `${only.name || 'This game'}${platform} is already in your games folder. Replace it, or keep the existing copy.`
    discReplaceYes.textContent = 'Replace'
    discReplaceSkip.textContent = 'Keep existing'
  } else {
    const shown = names.slice(0, 6).join(', ')
    const more = names.length > 6 ? ` and ${names.length - 6} more` : ''
    discReplaceTitle.textContent = 'Games already installed'
    discReplaceNote.textContent = `${names.length} games are already in your games folder: ${shown}${more}. Replace them, or keep the existing copies and install the rest.`
    discReplaceYes.textContent = 'Replace existing'
    discReplaceSkip.textContent = 'Skip existing'
  }
  return new Promise((resolve) => {
    discReplaceAnswer = (choice) => {
      if (!discReplaceAnswer) return
      discReplaceAnswer = null
      discReplaceDialog.hidden = true
      resolve(choice)
    }
    discReplaceDialog.hidden = false
    discReplaceSkip.focus()
  })
}

function discReportInstall(result) {
  if (!result) {
    discSay(discStatus, 'Those games could not be installed.', 'bad')
    return
  }
  if (!result.ok) {
    discSay(discStatus, result.error || 'Those games could not be installed.', 'bad')
    return
  }
  const installed = Array.isArray(result.installed) ? result.installed : []
  const skipped = Array.isArray(result.skipped) ? result.skipped : []
  const failed = Array.isArray(result.failed) ? result.failed : []
  const parts = []
  if (installed.length === 1) parts.push(`Installed ${installed[0]}`)
  else if (installed.length > 1) parts.push(`Installed ${installed.length} games`)
  if (skipped.length === 1) parts.push(`kept ${skipped[0]}`)
  else if (skipped.length > 1) parts.push(`kept ${skipped.length} existing`)
  if (failed.length) parts.push(`${failed.length} could not be installed`)
  if (parts.length === 0) {
    discSay(discStatus, 'No games were installed.')
    return
  }
  let text = `${parts.join(' · ')}.`
  if (installed.length > 0) text += ' In your games folder.'
  if (failed.length > 0) {
    const first = failed[0] || {}
    text += ` ${first.name ? `${first.name}: ` : ''}${first.error || 'Unknown error'}`
  }
  discSay(discStatus, text, failed.length > 0 ? 'bad' : installed.length > 0 ? 'good' : '')
}

async function discInstallGames(discs, label) {
  if (discInstallBusy || !Array.isArray(discs) || discs.length === 0) return
  if (!api || typeof api.discInstall !== 'function') {
    discSay(discStatus, 'Installing is not available in this window.', 'bad')
    return
  }
  const refs = discs.map(discRef)
  const what = discs.length === 1 ? label || discs[0].name || discs[0].rom || 'the game' : `${discs.length} games`
  if (!discCollectionDialog.hidden) closeDiscCollectionDialog(false)
  discInstallBusy = true
  discUpdateInstallButtons()
  discSay(discStatus, `Installing ${what}…`)
  try {
    let result = await api.discInstall({ games: refs, existing: 'ask' })
    if (result && result.needsDecision) {
      const decision = await discAskReplace(result.conflicts || [])
      if (!decision) {
        discSay(discStatus, 'Install cancelled.')
        return
      }
      discSay(discStatus, `Installing ${what}…`)
      result = await api.discInstall({ games: refs, existing: decision })
    }
    discReportInstall(result)
  } catch (error) {
    discSay(discStatus, String((error && error.message) || error), 'bad')
  } finally {
    discInstallBusy = false
    discUpdateInstallButtons()
  }
}

// The search box filters the cards on show by the title each card shows. Each word typed has to be
// part of the title, and the case does not matter, so "sonic 2" finds "Sonic the Hedgehog 2".
function discMatches(disc, words) {
  const title = (disc.name || disc.rom || '').toLowerCase()
  return words.every((word) => title.includes(word))
}

/** Empties the search box and shows the full list again. */
function discClearSearch() {
  discSearch.value = ''
  discDrawList()
  discLoaderScroll.scrollTop = 0
}

/** Draws the found discs again, with only the games the search box asks for. */
function discDrawList() {
  const query = discSearch.value.trim()
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const filtering = words.length > 0
  const shown = filtering ? discFound.filter((disc) => discMatches(disc, words)) : discFound

  discList.replaceChildren(...discSections(shown))
  discSearchClear.hidden = discSearch.value.length === 0
  discEmpty.hidden = discFound.length > 0
  discNoMatch.hidden = !(filtering && discFound.length > 0 && shown.length === 0)
  discNoMatch.textContent = discNoMatch.hidden ? '' : `No game matches “${query}”.`

  const emulators = `${discEmulators} emulator${discEmulators === 1 ? '' : 's'} installed`
  if (discFound.length === 0) discLoaderSub.textContent = 'No disc found'
  else if (filtering) {
    discLoaderSub.textContent = `${shown.length} of ${discFound.length} game${discFound.length === 1 ? '' : 's'} shown · ${emulators}`
  } else {
    discLoaderSub.textContent = `${discFound.length} game${discFound.length === 1 ? '' : 's'} found · ${emulators}`
  }
}

/** Draws the native game disc row: the disc in an optical drive and the emulators that can boot it. */
function discDrawNative() {
  const choices = discNativeChoices
  const previous = discNativeEmulator.value
  const options = choices.map((emulator) => {
    const option = document.createElement('option')
    option.value = emulator.id
    option.textContent = emulator.console ? `${emulator.name} (${emulator.console})` : emulator.name
    return option
  })
  discNativeEmulator.replaceChildren(...options)
  if (choices.some((emulator) => emulator.id === previous)) discNativeEmulator.value = previous

  const disc = discNatives[0] || null
  discNativeEmulator.disabled = choices.length === 0
  discNativeStart.disabled = !disc || choices.length === 0 || discNativeBusy

  const where = disc
    ? `Game disc in ${disc.drive}${disc.label ? ` · ${disc.label}` : ''}.`
    : 'No game disc found in a disc drive.'
  const selected = choices.find((emulator) => emulator.id === discNativeEmulator.value) || choices[0] || null
  const hint = selected && selected.hint ? ` ${selected.hint}` : ''
  discNativeNote.textContent =
    choices.length === 0
      ? `${where} No emulator that can play a game disc is installed: install PCSX2 (PS2), DuckStation (PS1), RPCS3 (PS3) or xbased (Xbox).`
      : `${where}${hint}`
}

async function refreshDiscs(quiet = false) {
  if (!api || typeof api.discScan !== 'function' || discBusy || discInstallBusy) return
  if (!quiet) discSay(discStatus, 'Reading the drives…')
  let state = null
  try {
    state = await api.discScan()
  } catch {
    state = null
  }
  if (!discVisible || discTool !== 'loader') return
  if (!state) {
    discSay(discStatus, 'The drives could not be read.', 'bad')
    discNativeNote.textContent = 'The drives could not be read.'
    discNativeStart.disabled = true
    return
  }
  discFound = state.discs || []
  discEmulators = state.emulators || 0
  discNatives = state.native || []
  discNativeChoices = state.discEmulators || []
  discDrawList()
  discDrawNative()
  if (!quiet) discSay(discStatus, '')
}

// --- Disc Builder --------------------------------------------------------------------------------

function discCurrentJob() {
  return discBuilder.jobs.find((job) => job.id === discJob.value)
}

function discMissingTools() {
  return Object.entries(discBuilder.tools).filter(([, value]) => !value).map(([name]) => name)
}

function discDescribeTools() {
  const job = discCurrentJob()
  const missing = discMissingTools()
  if (missing.length === 0) {
    discGetTools.disabled = true
    discGetTools.textContent = 'All tools ready'
  } else {
    discGetTools.disabled = discBuilder.getting || discBuilder.running
    discGetTools.textContent = discBuilder.getting ? 'Getting…' : 'Get tools'
  }
  if (job && job.id === 'loader-folder' && missing.length) return 'This job needs no tool.'
  if (missing.length === 0) return 'All the tools are ready.'
  return `Missing: ${missing.join(', ')}. Press Get tools, or put each one on the PATH.`
}

function discSetBuilderHint() {
  const job = discCurrentJob()
  discSubtitle.textContent = (job && DISC_BUILDER_HINTS[job.id]) || 'Pick a job, a source and an output folder.'
}

/** The rows one job needs: Output, Drive and the erase confirmation. */
function discApplyJobRows() {
  const job = discCurrentJob()
  const id = job ? job.id : ''
  const loaderJob = id === 'loader-folder' || id === 'loader-iso'
  discBuilderGuide.hidden = !loaderJob
  discOutputRow.hidden = !job || job.output === 'burn' || job.output === 'inplace'
  discDriveRow.hidden = id !== 'burn'
  discConfirmRow.hidden = id !== 'burn'
  discRun.textContent = id === 'burn' ? 'Burn' : 'Build'
  if (!job) discSource.placeholder = 'Choose a folder or a disc image'
  else if (id === 'xiso') discSource.placeholder = 'Choose the Xbox game folder'
  else discSource.placeholder = job.kind === 'folder' ? 'Choose a folder' : 'Choose a disc image'
}

function discShowSourcePlan() {
  const job = discCurrentJob()
  if (!job || !job.id.startsWith('loader') || !discSource.value || !api || typeof api.discBuilderPlan !== 'function') return
  api.discBuilderPlan(discSource.value).then((plan) => {
    if (!plan || !plan.ok) {
      discSay(discBuilderStatus, (plan && plan.error) || 'That folder could not be read.', 'bad')
      return
    }
    if (plan.discs === 0) {
      discSay(discBuilderStatus, 'That folder holds no game files inside a platform folder.', 'bad')
      return
    }
    const bios = plan.bios ? ` ${plan.bios} BIOS file${plan.bios === 1 ? ' goes' : 's go'} to bios/.` : ''
    const art = plan.boxart ? ` ${plan.boxart} box art image${plan.boxart === 1 ? '' : 's'} found.` : ''
    discSay(
      discBuilderStatus,
      `${plan.discs} game${plan.discs === 1 ? '' : 's'} on ${plan.platforms.length} platform${plan.platforms.length === 1 ? '' : 's'}: ${plan.platforms.join(', ')}.${bios}${art}`,
    )
  }).catch(() => {})
}

async function refreshDiscBuilder() {
  if (!api || typeof api.discBuilderState !== 'function') return
  let state = null
  try {
    state = await api.discBuilderState()
  } catch {
    state = null
  }
  if (!state) return
  discBuilder.jobs = state.jobs || []
  discBuilder.tools = state.tools || {}
  discBuilder.platformKeys = state.platformKeys || []
  discPlatformKeys.textContent = discBuilder.platformKeys.join(', ')
  discBuilder.running = Boolean(state.running)
  const previous = discJob.value
  discJob.replaceChildren(
    ...discBuilder.jobs.map((job) => {
      const option = document.createElement('option')
      option.value = job.id
      option.textContent = job.label
      return option
    }),
  )
  if (previous && discBuilder.jobs.some((job) => job.id === previous)) discJob.value = previous
  discToolsLine.textContent = discDescribeTools()
  discSetBuilderHint()
  discOutput.value = state.output || discOutput.value || ''
  if (state.label && !discLabel.value) discLabel.value = state.label
  discRun.disabled = discBuilder.running
  discApplyJobRows()
}

function discAppendLog(text) {
  discLog.textContent += text
  discLog.scrollTop = discLog.scrollHeight
}

discBack.addEventListener('click', () => closeDisc())
for (const tab of discTabs) tab.addEventListener('click', () => showDiscTool(tab.dataset.disc))
discRefresh.addEventListener('click', () => refreshDiscs())
discNativeEmulator.addEventListener('change', () => discDrawNative())
discNativeStart.addEventListener('click', async () => {
  const disc = discNatives[0]
  const emulator = discNativeEmulator.value
  if (discNativeBusy || !disc || !emulator || !api || typeof api.discStartNative !== 'function') return
  const selected = discNativeEmulator.selectedOptions[0]
  const name = selected ? selected.textContent : 'the emulator'
  discNativeBusy = true
  discDrawNative()
  discSay(discStatus, `Starting the game disc in ${name}…`)
  const result = await api.discStartNative({ drive: disc.drive, emulator })
  discNativeBusy = false
  if (result && result.ok) {
    discSay(discStatus, `Started the game disc in ${result.emulator}.`, 'good')
  } else {
    discSay(discStatus, (result && result.error) || 'That game disc could not start.', 'bad')
  }
  discDrawNative()
})
discSearch.addEventListener('input', () => {
  discDrawList()
  discLoaderScroll.scrollTop = 0
})
discSearchClear.addEventListener('click', () => {
  discClearSearch()
  discSearch.focus()
})
discPickAll.addEventListener('change', () => {
  for (const box of discPickList.querySelectorAll('.disc-pick-box')) box.checked = discPickAll.checked
  discSyncPick()
})
discInstallSelected.addEventListener('click', () => {
  if (!discCollectionGroup) return
  const chosen = Array.from(discPickList.querySelectorAll('.disc-pick-box:checked'))
    .map((box) => discCollectionGroup && discCollectionGroup.games[Number(box.dataset.index)])
    .filter(Boolean)
  if (chosen.length === 0) return
  discInstallGames(chosen, null)
})
discInstallWhole.addEventListener('click', () => {
  if (!discCollectionGroup) return
  discInstallGames(discCollectionGroup.games.slice(), null)
})
discCollectionClose.addEventListener('click', () => closeDiscCollectionDialog())
discCollectionDialog.addEventListener('click', (event) => {
  if (event.target === discCollectionDialog) closeDiscCollectionDialog()
})
discReplaceYes.addEventListener('click', () => {
  if (discReplaceAnswer) discReplaceAnswer('replace')
})
discReplaceSkip.addEventListener('click', () => {
  if (discReplaceAnswer) discReplaceAnswer('skip')
})
discReplaceCancel.addEventListener('click', () => {
  if (discReplaceAnswer) discReplaceAnswer(null)
})
discReplaceDialog.addEventListener('click', (event) => {
  if (event.target === discReplaceDialog && discReplaceAnswer) discReplaceAnswer(null)
})

// Esc closes the disc sheet, as Back does. It is caught before the launcher's own keys see it. In
// the loader, the first Esc clears the search box and leaves the full list up. An open install
// dialog takes the first Esc: it closes or cancels that, and leaves the sheet where it is.
document.addEventListener(
  'keydown',
  (event) => {
    if (!discVisible) return
    if (!discReplaceDialog.hidden) {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      if (discReplaceAnswer) discReplaceAnswer(null)
      return
    }
    if (!discCollectionDialog.hidden) {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      closeDiscCollectionDialog()
      return
    }
    if (event.key !== 'Escape') return
    event.preventDefault()
    event.stopPropagation()
    if (discTool === 'loader' && discSearch.value) {
      discClearSearch()
      return
    }
    closeDisc()
  },
  true,
)

// A drive coming or going is the only thing that rescans on its own; the rest is the button and
// the launcher window getting the focus, so a big drive is not walked every few seconds.
window.addEventListener('focus', () => {
  if (discVisible && discTool === 'loader' && !discBusy) refreshDiscs(true)
})
if (api && typeof api.onDiscChanged === 'function') {
  api.onDiscChanged(() => {
    if (discVisible && discTool === 'loader' && !discBusy) refreshDiscs(true)
  })
}
if (api && typeof api.onOpenDisc === 'function') {
  api.onOpenDisc((tool) => openDisc(tool || 'loader'))
}

discJob.addEventListener('change', () => {
  discSource.value = ''
  discConfirm.checked = false
  discSay(discBuilderStatus, '')
  discToolsLine.textContent = discDescribeTools()
  discApplyJobRows()
  discSetBuilderHint()
})

discPickSource.addEventListener('click', async () => {
  if (!api || typeof api.discBuilderPickSource !== 'function') return
  const result = await api.discBuilderPickSource(discJob.value)
  if (result && result.ok) {
    discSource.value = result.path
    discSay(discBuilderStatus, '')
    discShowSourcePlan()
  } else if (result && !result.cancelled) {
    discSay(discBuilderStatus, result.error || 'That source could not be used.', 'bad')
  }
})

discPickOutput.addEventListener('click', async () => {
  if (!api || typeof api.discBuilderPickOutput !== 'function') return
  const result = await api.discBuilderPickOutput()
  if (result && result.ok) discOutput.value = result.path
  else if (result && !result.cancelled) discSay(discBuilderStatus, result.error || 'That folder could not be used.', 'bad')
})

discRun.addEventListener('click', async () => {
  if (discBuilder.running || !api || typeof api.discBuilderRun !== 'function') return
  discLog.textContent = ''
  discSay(discBuilderStatus, '')
  const result = await api.discBuilderRun({
    job: discJob.value,
    source: discSource.value,
    output: discOutput.value,
    label: discLabel.value,
    force: discForce.checked,
    device: discDrive.value,
    yes: discConfirm.checked,
  })
  if (result && !result.ok) discSay(discBuilderStatus, result.error || 'That build could not start.', 'bad')
})

discGetTools.addEventListener('click', async () => {
  if (discBuilder.getting || discBuilder.running || !api || typeof api.discBuilderDownload !== 'function') return
  discBuilder.getting = true
  discLog.textContent = ''
  discSay(discBuilderStatus, 'Getting the tools…')
  discToolsLine.textContent = discDescribeTools()
  try {
    const result = await api.discBuilderDownload()
    if (result && result.tools) discBuilder.tools = result.tools
    if (result && result.ok) {
      const names = (result.got || []).join(' and ')
      discSay(discBuilderStatus, names ? `Got ${names}.` : 'All the tools were already here.', 'good')
    } else {
      discSay(discBuilderStatus, (result && result.error) || 'A tool could not be fetched.', 'bad')
    }
  } catch (error) {
    discSay(discBuilderStatus, String((error && error.message) || error), 'bad')
  } finally {
    discBuilder.getting = false
    discToolsLine.textContent = discDescribeTools()
  }
})

if (api && typeof api.onDiscBuilderTools === 'function') {
  api.onDiscBuilderTools((value) => {
    discBuilder.tools = (value && value.tools) || value || {}
    discToolsLine.textContent = discDescribeTools()
  })
}
if (api && typeof api.onDiscBuilderLog === 'function') {
  api.onDiscBuilderLog((text) => discAppendLog(text))
}
if (api && typeof api.onDiscBuilderRunning === 'function') {
  api.onDiscBuilderRunning(() => {
    discBuilder.running = true
    discRun.disabled = true
    discSay(discBuilderStatus, 'Building…')
  })
}
if (api && typeof api.onDiscBuilderDone === 'function') {
  api.onDiscBuilderDone((result) => {
    discBuilder.running = false
    discRun.disabled = false
    if (result && result.ok && result.burned) {
      discSay(discBuilderStatus, `Burn finished on ${result.device}.`, 'good')
    } else if (result && result.ok && result.inPlace) {
      const name = String(result.result || '').split(/[\\/]/).pop()
      discSay(discBuilderStatus, `Rewrote ${result.result} as an Xbox ISO. The old image is kept as ${name}.old.`, 'good')
    } else if (result && result.ok && result.folder && result.discs !== undefined) {
      const bios = result.bios ? ` and ${result.bios} BIOS file${result.bios === 1 ? '' : 's'}` : ''
      discSay(discBuilderStatus, `Wrote ${result.discs} game${result.discs === 1 ? '' : 's'}${bios} into ${result.result}.`, 'good')
    } else if (result && result.ok && result.folder) {
      discSay(discBuilderStatus, `Wrote ${result.result}.`, 'good')
    } else if (result && result.ok) {
      const bytes = result.bytes || 0
      const size = bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / (1024 * 1024)).toFixed(1)} MB`
      const games = result.discs !== undefined ? ` ${result.discs} game${result.discs === 1 ? '' : 's'}.` : ''
      discSay(discBuilderStatus, `Made ${result.result} (${size}).${games}`, 'good')
    } else {
      discSay(discBuilderStatus, (result && result.error) || 'The build failed.', 'bad')
    }
  })
}

// A status control's pane is an exit from the launcher; the same sections opened from Settings
// still return to the grid. A Wi-Fi password prompt is the first layer to leave.
function leaveSettings() {
  if (settingsVisible && section === 'wifi' && !wifiPassword.hidden) {
    closeWifiPassword()
    return
  }
  if (settingsOrigin === 'bar' && SYSTEM_PANES.has(section) && api && typeof api.hide === 'function') {
    api.hide()
    return
  }
  closeSettings()
}

async function refreshController() {
  if (!api) return
  try {
    const status = await api.controller()
    if (status && status.controller) {
      controllerStatus.textContent = `${status.controller} over ${status.transport || 'USB'}`
      controllerStatus.classList.add('online')
      ledProfileNote.textContent = 'Lights are saved separately for this controller.'
      ledReset.disabled = false
    } else {
      controllerStatus.textContent = (status && status.failure) || 'No controller connected'
      controllerStatus.classList.remove('online')
      ledProfileNote.textContent = 'Connect a controller to give it its own lights.'
      ledReset.disabled = true
    }
  } catch {
    controllerStatus.textContent = 'No controller connected'
    controllerStatus.classList.remove('online')
    ledProfileNote.textContent = 'Connect a controller to give it its own lights.'
    ledReset.disabled = true
  }
}

function applyTheme() {
  // Shared with the bar, keyboard and confirm windows (src/theme.js), so they all use the same
  // accent and the same black chrome.
  if (typeof window.applyNetStarTheme === 'function') window.applyNetStarTheme(prefs)
}

// The launcher has two views: the Windows 7 Start menu's panel, and the console home screen. Each
// name draws its sheet. The console home screen is the console's own shelves: games, media, the
// emulation library, the user's extensions and the adult section. Applications and Shopping are the
// desktop's, so its tab row leaves them out; they come back with the other view, which also keeps
// them on the page for the keyboard.
const CONSOLE_HIDDEN_TABS = ['apps', 'shop']

function consoleView() {
  return prefs.menuStyle === 'consoleui'
}

function applyMenuStyle() {
  const menu = prefs.menuStyle === 'menu'
  const consoleUi = prefs.menuStyle === 'consoleui'
  document.body.classList.toggle('menu-menu', menu)
  document.body.classList.toggle('menu-console', consoleUi)
  tabApps.hidden = consoleUi
  tabShop.hidden = consoleUi
  for (const name of document.querySelectorAll('.tile-name')) name.style.fontSize = ''
  // The menu opens on its first screen of kinds; the other shelves have no first screen.
  if (menu) menuKind = ''
  menuEl.hidden = !menu
  scheduleFitNames()
  if (loaded) applyFilter()
  // The section that was open may be one this view does not draw, so the console screen opens on
  // Games instead of on an empty shelf with no tab lit.
  if (consoleUi && CONSOLE_HIDDEN_TABS.includes(tab)) switchTab('gaming')
  // The details column is the library's; every other shelf hides it.
  syncDetailsColumn()
}

// The kinds the menu opens on are the launcher's tabs, with Adult raised above them: everything
// the launcher's Adult chips hold comes under this one kind instead of a chip in two other lists.
// The kinds the menu opens on are the launcher's tabs, in the order the tab row draws them.
const MENU_KINDS = [
  { kind: 'apps', label: 'Applications' },
  { kind: 'extensions', label: 'Extensions' },
  { kind: 'gaming', label: 'Games' },
  { kind: 'web', label: 'Hubs' },
  { kind: 'media', label: 'Media' },
  { kind: 'shopping', label: 'Shopping' },
]

function menuKinds() {
  return MENU_KINDS
}

function menuCategoryOptions(kind) {
  // Media is one list of films, so it has no categories to narrow it, and the Extensions tab is one
  // list of the user's own programs.
  if (kind === 'media' || kind === 'extensions') return []
  // The Emulation kind's categories are the platform folders the library holds.
  if (kind === 'emulation') {
    return emulation.platforms.map((platform) => ({ value: platform.slug, label: platform.name }))
  }
  // The Shopping kind's categories are the kinds of shop its chips draw.
  if (kind === 'shopping') {
    return SHOPPING_TYPES.map((entry) => ({ value: entry.type, label: entry.label }))
  }
  const strip = kind === 'apps' ? appsFiltersEl : kind === 'gaming' ? gameFiltersEl : webFiltersEl
  if (!strip) return []
  return [...strip.querySelectorAll('.game-filter')]
    .filter((button) => !button.hidden)
    .map((button) => ({
      value: button.dataset.filter || button.dataset.apps || button.dataset.kind || '',
      label: button.textContent.trim(),
    }))
}

// The Sort drop-down is the launcher's own strip for the kind: the Entertainment category's FMHY
// sections, the Applications categories its tiles are filed under, and the Games categories once the
// Standalone or Web chip is pressed. A kind with none of them has no Sort row, the way the launcher
// draws no strip; it is never a second row of the chips above it.
function menuSorts(kind) {
  if (kind === 'media') return []
  if (kind === 'web') return sortTable(webFilter)
  // The shops are already the Shopping kind's Category row, so there is nothing left to sort by.
  if (kind === 'shopping') return []
  if (kind === 'apps') {
    const counts = appCategoryCounts()
    return APP_CATEGORIES.filter((entry) => counts.get(entry.id)).map((entry) => ({ type: entry.id, label: entry.label }))
  }
  if (kind === 'gaming') {
    // Titles is the library, so its platforms are what narrows that shelf: the same Windows card and
    // Web Games card the console view draws, then the emulated platforms.
    if (menuFilter('gaming') === 'titles') {
      return titlesPlatforms().map((platform) => ({
        type: platform.slug,
        label: platform.slug === WEB_PLATFORM.slug ? 'Web Games' : platform.name,
      }))
    }
    if (!gameCategoryMode()) return []
    const counts = gameCategoryCounts()
    return gameCategoryTable(counts).filter((entry) => counts.get(entry.id)).map((entry) => ({ type: entry.id, label: entry.label }))
  }
  return []
}

// The sort the launcher's strip is on for the kind, so the drop-down opens on the same one.
function menuSortValue(kind) {
  if (kind === 'web') return sortIn(webFilter)
  if (kind === 'shopping') return ''
  if (kind === 'apps') return selectedAppCategory()
  if (kind === 'gaming') {
    if (menuFilter('gaming') === 'titles') {
      const platform = emulationPlatform()
      return platform ? platform.slug : ''
    }
    return selectedGameCategory()
  }
  return ''
}

// Picking a sort moves the launcher's strip to it, and the grid and this pane follow through applyFilter.
function setMenuSort(kind, value) {
  if (kind === 'web') webSort = value
  else if (kind === 'apps') setSelectedAppCategory(value)
  else if (kind === 'gaming') {
    if (menuFilter('gaming') === 'titles') emulation.slug = value
    else setSelectedGameCategory(value)
  }
}

function menuFilter(kind) {
  if (kind === 'extensions') return ''
  if (kind === 'shopping') return shopFilter
  if (kind === 'emulation') return emulation.slug
  if (kind === 'gaming') return tab === 'emulation' ? 'titles' : gameFilter
  return kind === 'apps' ? appsFilter : webFilter
}

// Shopping draws the same shelf Hubs does, narrowed to the shops.
function viewTab() {
  if (tab === 'shop') return 'web'
  return tab
}

function setMenuFilter(kind, value) {
  if (kind === 'apps') appsFilter = value
  else if (kind === 'shopping') shopFilter = value
  else if (kind === 'gaming') {
    // Titles is the library, which the console view opens with the Games row's own chip: the pane
    // follows that shelf, so its rows, its + and its platforms are the ones that are drawn. The
    // Games chips' own filter is left as it was, for the shelf the pane goes back to.
    if (value === 'titles') tab = 'emulation'
    else {
      gameFilter = value
      tab = 'gaming'
    }
  }
  else if (kind === 'emulation') emulation.slug = value
  else webFilter = value
}

// A drop-down is rebuilt only when its entries change, so a pick is not thrown away while its list
// is open; a value the entries do not offer falls back to the first one that they do.
function fillOptions(select, entries, value) {
  if (!entries.length) {
    select.textContent = ''
    select.dataset.signature = ''
    return
  }
  const signature = entries.map((entry) => entry.value + ':' + entry.label).join(',')
  if (select.dataset.signature !== signature) {
    select.textContent = ''
    for (const entry of entries) select.add(new Option(entry.label, entry.value))
    select.dataset.signature = signature
  }
  const chosen = entries.some((entry) => entry.value === value) ? value : entries[0].value
  if (select.value !== chosen) select.value = chosen
}

// The menu view reads the same filtered lists the grids do: the kinds are its first screen, and
// choosing one turns it to the panes — Kind, Category and Sort on the left, the rows on the right.
function renderMenu() {
  const open = prefs.menuStyle === 'menu'
  menuEl.hidden = !open
  if (!open) return
  const kind = menuKind
  menuStartEl.hidden = Boolean(kind)
  menuPanesEl.hidden = !kind
  // The kind screen lists the shelves rather than showing one, so there is nothing for the + to add
  // to until a kind is opened.
  addWrap.hidden = !addAllowed()
  // Adult is a kind of its own, so it stands on the first screen while a PIN is set, and the Kind
  // row is drawn with the same kinds the screen offers.
  fillOptions(
    menuKindSelect,
    menuKinds().map((entry) => ({ value: entry.kind, label: entry.label })),
    kind,
  )
  if (!kind) return
  // A kind with no categories hides its Category row rather than showing an empty drop-down.
  const categories = menuCategoryOptions(kind)
  fillOptions(menuCategorySelect, categories, menuFilter(kind))
  menuCategorySelect.hidden = categories.length === 0
  const categoryLabel = document.querySelector('label[for="menu-category-select"]')
  if (categoryLabel) categoryLabel.hidden = categories.length === 0
  // The sorts are the launcher's strips for the kind, drawn only where the launcher draws them.
  const sorts = menuSorts(kind).map((entry) => ({ value: entry.type, label: entry.label }))
  menuSortsEl.hidden = sorts.length === 0
  if (sorts.length) fillOptions(menuSortSelect, sorts, menuSortValue(kind))
  menuEntriesEl.textContent = ''
  // The Media kind is one list of films: the plates are the films, and the note says why the list
  // is empty when it is.
  if (kind === 'media') {
    if (!mediaLoaded) loadMedia()
    const fragment = document.createDocumentFragment()
    for (const item of mediaItems) fragment.append(mediaTile(item))
    menuEntriesEl.append(fragment)
    if (menuEmpty) {
      menuEmpty.hidden = mediaItems.length > 0
      menuEmpty.textContent =
        mediaFolders.length > 0
          ? 'No films in the media folders.'
          : 'Add a media folder in Settings → Advanced and its films appear here.'
    }
    return
  }
  const bands = [
    { items: defaultVisible },
    { items: webVisible },
    { items: addedVisible },
  ].filter((band) => band.items.length)
  const fragment = document.createDocumentFragment()
  bands.forEach((band, index) => {
    if (index) {
      const rule = document.createElement('span')
      rule.className = 'menu-rule'
      rule.setAttribute('aria-hidden', 'true')
      fragment.append(rule)
    }
    for (const item of band.items) fragment.append(tileFor(item))
  })
  menuEntriesEl.append(fragment)
  // The grid's note over an empty grid says the same words here.
  const noTiles = !defaultVisible.length && !webVisible.length && !addedVisible.length
  if (menuEmpty) {
    menuEmpty.hidden = !noTiles
    if (noTiles) {
      if (input.value.trim()) {
        const what = kind === 'web' ? 'services' : kind === 'gaming' ? 'games' : 'applications'
        menuEmpty.textContent = `No matching ${what}`
      } else {
        menuEmpty.textContent =
                      kind === 'web'
              ? emptyWebText()
              : kind === 'gaming'
                ? menuFilter('gaming') === 'titles'
                  ? emptyEmulationText()
                  : emptyGamesText()
                : emptyAppsText()
      }
    }
  }
}

function renderTheme() {
  applyMenuStyle()
  uiFontSelect.value = prefs.uiFont || 'gaming'
  // A saved palette is the theme; older settings only have the accent, and that is what they picked.
  const chosen = String(prefs.palette || prefs.accent || '').toLowerCase()
  if (paletteSwatches) {
    for (const swatch of paletteSwatches.querySelectorAll('.palette-swatch')) {
      swatch.setAttribute('aria-pressed', String(swatch.dataset.colour === chosen))
    }
  }
  renderShades()
  renderBackdrop()
  renderStartIcon()
  renderPointerAppearance()
}

function renderBackdrop() {
  const dim = Number(prefs.dim)
  backdropDim.value = String(Math.round((Number.isFinite(dim) ? dim : 0.9) * 100))
  backdropDimValue.textContent = `${Math.round((Number.isFinite(dim) ? dim : 0.9) * 100)}%`
  const blur = Number(prefs.backdropBlur)
  backdropBlur.value = String(Number.isFinite(blur) ? blur : 0)
  backdropBlurValue.textContent = `${Number.isFinite(blur) ? blur : 0} px`
  const image = String(prefs.backdropImage || '')
  const hasImage = Boolean(image)
  backdropImagePreview.hidden = !hasImage
  if (hasImage) backdropImagePreview.src = image
  else backdropImagePreview.removeAttribute('src')
  backdropImageName.textContent = hasImage
    ? `Picture${prefs.backdropImageName ? ` — ${prefs.backdropImageName}` : ''}`
    : 'No picture — optional.'
  backdropImageClear.hidden = !hasImage
}

function renderStartIcon() {
  const image = String(prefs.startIconImage || '')
  const hasImage = Boolean(image)
  for (const button of startIconsEl.querySelectorAll('.start-icon')) {
    button.setAttribute('aria-pressed', String(!hasImage && button.dataset.icon === prefs.startIcon))
  }
  startImagePreview.hidden = !hasImage
  if (hasImage) startImagePreview.src = image
  else startImagePreview.removeAttribute('src')
  startImageName.textContent = hasImage
    ? `Custom image${prefs.startIconImageName ? ` — ${prefs.startIconImageName}` : ''}`
    : 'No custom image — pick a glyph above, or browse.'
  startImageClear.hidden = !hasImage
}

async function savePrefs(patch) {
  prefs = { ...prefs, ...patch }
  applyTheme()
  renderTheme()
  renderKiosk()
  renderSounds()
  renderForceView()
  if (!api) return
  try {
    // The store clamps to the same ranges these controls allow, so its reply is not written back
    // over a newer choice made while the request was in flight.
    await api.setPrefs(patch)
  } catch {
    // the choice still applies for this session
  }
}

// A slider or colour picker fires on every step of a drag; the file only needs the settled value.
// The whole current pair is saved, so a quick accent-then-dim change cannot lose the first one.
function savePrefsSoon(patch) {
  prefs = { ...prefs, ...patch }
  applyTheme()
  renderTheme()
  clearTimeout(prefsTimer)
  prefsTimer = setTimeout(
    () =>
      savePrefs({
        palette: prefs.palette,
        accent: prefs.accent,
        secondary: prefs.secondary,
        dim: prefs.dim,
        backdropImage: prefs.backdropImage,
        backdropImageName: prefs.backdropImageName,
        backdropBlur: prefs.backdropBlur,
        startIcon: prefs.startIcon,
        startIconImage: prefs.startIconImage,
        startIconImageName: prefs.startIconImageName,
      }),
    150,
  )
}

// The theme colours, kept in src/theme.js beside the tokens they feed, so every window offers the same
// set. Picking one makes the shell's accent, its secondary and its backdrop from that single colour.
// This short fallback only matters if theme.js failed to load at all.
const PALETTES = (window.NetStar && window.NetStar.PALETTES) || [
  '#ff2d55',
  '#fb6fba',
  '#f43f5e',
  '#ff7849',
  '#f59e0b',
  '#eab308',
  '#a3e635',
  '#4ade80',
  '#10b981',
  '#2dd4bf',
  '#06b6d4',
  '#38bdf8',
  '#3b82f6',
  '#6366f1',
  '#8b5cf6',
  '#a855f7',
  '#d946ef',
  '#94a3b8',
]
const SHADE_NAMES = ['100', '200', '300', '400', '500', '600']
const START_ICONS = [
  { id: 'apps', label: 'Apps' },
  { id: 'grid_view', label: 'Grid' },
  { id: 'dashboard', label: 'Dashboard' },
]

function buildPalettes() {
  if (!paletteSwatches) return
  PALETTES.forEach((colour, index) => {
    const swatch = document.createElement('button')
    swatch.type = 'button'
    swatch.className = 'palette-swatch'
    swatch.dataset.colour = colour
    swatch.setAttribute('aria-label', `Theme colour ${colour}`)
    // The swatch's glow and ring are the colour itself; the three tones inside it are made in CSS.
    swatch.style.setProperty('--swatch', colour)
    // A short stagger so the rows assemble instead of appearing all at once; it is capped so the
    // last of the sixty-four is not left waiting.
    swatch.style.animationDelay = `${Math.min(index * 12, 480)}ms`
    swatch.addEventListener('click', () => savePrefs({ palette: colour, accent: colour }))
    paletteSwatches.append(swatch)
  })
}

// The six shades the picked colour expands into. They are read back from the tokens theme.js just
// set, so the strip always shows what the shell is actually drawing with.
function renderShades() {
  if (!paletteShades) return
  if (!paletteShades.children.length) {
    for (const name of SHADE_NAMES) {
      const chip = document.createElement('div')
      chip.className = 'shade-chip'
      chip.dataset.shade = name
      const fill = document.createElement('i')
      const label = document.createElement('span')
      label.textContent = name
      chip.append(fill, label)
      paletteShades.append(chip)
    }
  }
  const style = getComputedStyle(document.documentElement)
  for (const chip of paletteShades.children) {
    const fill = chip.querySelector('i')
    if (fill) fill.style.background = style.getPropertyValue(`--shade-${chip.dataset.shade}`).trim()
  }
}

// NetStar Shell's three curated glyphs, in its order. Choosing one drops a custom image.
function buildStartIcons() {
  for (const choice of START_ICONS) {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'start-icon'
    button.dataset.icon = choice.id
    button.setAttribute('aria-label', `Start button: ${choice.label}`)
    const glyph = document.createElement('span')
    glyph.className = 'icon'
    glyph.textContent = choice.id
    button.append(glyph)
    button.addEventListener('click', () =>
      savePrefs({ startIcon: choice.id, startIconImage: '', startIconImageName: '' }),
    )
    startIconsEl.append(button)
  }
}

async function loadPrefs() {
  buildPalettes()
  buildStartIcons()
  renderTheme()
  if (!api) {
    applyTheme()
    return
  }
  try {
    const saved = await api.prefs()
    if (saved) prefs = { ...DEFAULT_PREFS, ...saved }
  } catch {
    // keep the defaults
  }
  applyTheme()
  renderTheme()
  renderKiosk()
  renderSounds()
  renderForceView()
  // The menu was drawn from the defaults before the saved preferences arrived, so kiosk mode only
  // takes Exit NetStar Launcher away here.
  refreshPowerActions()
}


// The folders Games and the emulators are read from. A folder that is not on this PC yet is still
// shown as chosen: it is where the games will go, and hiding it would look like the setting was lost.
function renderGamingPaths(state) {
  if (!state || !gamingRomsRoot) return
  gamingPathsState = state

  gamingRomsRoot.textContent = state.romsRoot || '—'
  gamingRomsRoot.classList.toggle('missing', state.romsRootExists === false)
  gamingEmulatorsRoot.textContent = state.emulatorsRoot || '—'
  gamingEmulatorsRoot.classList.toggle('missing', state.emulatorsRootExists === false)

  gamingPools.textContent = ''
  const pools = Array.isArray(state.pools) ? state.pools : []
  for (const pool of pools) {
    const row = document.createElement('li')
    row.className = 'gaming-pool'
    row.classList.toggle('missing', pool.exists === false)

    const folder = document.createElement('span')
    folder.className = 'gaming-pool-path'
    folder.textContent = pool.folder

    const remove = document.createElement('button')
    remove.type = 'button'
    remove.className = 'setting-button'
    remove.textContent = 'Remove'
    remove.addEventListener('click', () => changeGamingPath('remove-pool', pool.folder))

    row.append(folder, remove)
    gamingPools.append(row)
  }
  gamingPools.hidden = pools.length === 0

  gamingPathsNote.hidden = pools.length > 0
  gamingPathsNote.textContent =
    'No pools yet. A folder on another drive is read beside the games folder, as one library.'
}

// The Emulation pane: the BIOS folder and the platforms' wiring, read when it opens. The folders
// above it are the Advanced pane's own editor, drawn in this pane as it is there.
async function refreshEmulationManage() {
  if (!api || typeof api.emulationManage !== 'function') return
  try {
    renderEmulationManage(await api.emulationManage())
  } catch {
    // The pane keeps what it last showed.
  }
}

function showEmulationNote(message) {
  if (!emuNote) return
  emuNote.hidden = !message
  emuNote.textContent = message || ''
}

function renderEmulationManage(state) {
  if (!state) return
  if (emuBiosPath) {
    emuBiosPath.textContent = state.biosRoot || '—'
    emuBiosPath.classList.toggle('missing', state.biosExists === false)
  }
  if (!emuPlatforms) return
  emuPlatforms.textContent = ''
  for (const platform of state.platforms || []) {
    const row = document.createElement('li')
    row.className = 'emu-platform'

    const name = document.createElement('span')
    name.className = 'emu-platform-name'
    name.textContent = `${platform.name} · ${platform.games}`

    const select = document.createElement('select')
    select.className = 'menu-select emu-platform-select'
    select.setAttribute('aria-label', `Emulator for ${platform.name}`)
    select.add(new Option('Automatic', ''))
    for (const emulator of state.detected || []) select.add(new Option(emulator.name, emulator.id))
    // A path picked by hand that is no longer installed still shows what it was, rather than
    // silently reading as Automatic.
    if (platform.manual && !Array.from(select.options).some((option) => option.value === platform.manual)) {
      select.add(new Option('Not installed', platform.manual))
    }
    select.value = platform.manual || ''
    select.addEventListener('change', async () => {
      const result = await api.wireEmulation(platform.slug, select.value)
      if (result && result.ok === false) {
        showEmulationNote(result.error || 'That emulator could not be wired.')
        return
      }
      // The shelf that was read before the wiring changed is read again on its next open.
      emulation.loaded = false
      const chosen = select.value ? select.selectedOptions[0].textContent : "Batocera's table"
      showEmulationNote(`${platform.name} opens in ${chosen}.`)
      refreshEmulationManage()
    })

    row.append(name, select)
    emuPlatforms.append(row)
  }
}

if (emuBiosChange) {
  emuBiosChange.addEventListener('click', async () => {
    if (!api || typeof api.chooseEmulationBios !== 'function') return
    const result = await api.chooseEmulationBios()
    if (!result || result.cancelled) return
    if (result.ok === false) {
      showEmulationNote(result.error || 'That folder could not be used.')
      return
    }
    emulation.loaded = false
    showEmulationNote('')
    refreshEmulationManage()
  })
}

async function refreshGamingPaths() {
  if (!api || typeof api.gamingPaths !== 'function') return
  try {
    renderGamingPaths(await api.gamingPaths())
  } catch {
    // the pane keeps what it was last shown
  }
}

// One folder is chosen or dropped, and the library is read again so the tab behind the sheet agrees
// with the pane the moment the sheet is closed.
async function changeGamingPath(action, folder) {
  if (!api) return
  try {
    let result = null
    if (action === 'remove-pool') result = await api.removeGamingPool(folder)
    else result = await api.chooseGamingPath(action)

    if (!result) return
    if (result.cancelled) {
      if (gamingPathsState) renderGamingPaths(gamingPathsState)
      return
    }
    if (!result.ok) {
      gamingPathsNote.hidden = false
      gamingPathsNote.textContent = result.error || 'That folder could not be used.'
      return
    }

    if (result.paths) renderGamingPaths(result.paths)
    gamingPathsNote.hidden = false
    gamingPathsNote.textContent = 'Saved. The game library is being read again.'
  } catch {
    gamingPathsNote.hidden = false
    gamingPathsNote.textContent = 'That folder could not be used.'
  }
}

// The programs rail hangs below the header, so the header measures itself and publishes its height
// the way the bar does. The search box grows with the UI scale, so a constant here would put the
// rail over the corner buttons again on any display where the header is taller than that constant.
let headerHeightObserver = null
function watchHeaderHeight() {
  if (headerHeightObserver) return
  const header = document.querySelector('.home-header')
  if (!header) return
  headerHeightObserver = new ResizeObserver(() => {
    const height = Math.ceil(header.getBoundingClientRect().height)
    document.documentElement.style.setProperty('--header-height', `${height}px`)
  })
  headerHeightObserver.observe(header)
}

async function loadInfo() {
  if (!api) return
  try {
    const info = await api.info()
    aboutInfo = info || null
    if (info && info.version) aboutVersion.textContent = info.version
    if (info && info.electron) aboutElectron.textContent = info.electron
    renderAbout()
    const nextWindowed = Boolean(info && info.windowed)
    if (nextWindowed !== windowedMode) {
      windowedMode = nextWindowed
      buildPowerMenu()
      powerActions.textContent = ''
      powerActionsBuilt = false
      buildPowerActions()
    }
    // The launcher covers the whole screen, so its content is held above the bar by this much.
    const barHeight = Math.max(0, Math.round(Number(info && info.barHeight) || 0))
    document.documentElement.style.setProperty('--bar-height', `${barHeight}px`)
    watchHeaderHeight()
  } catch {
    // these are labels only
  }
}

function renderAbout() {
  if (!aboutBuild) return
  const build = (aboutInfo && aboutInfo.build) || {}
  if (!build.build || build.build === 'dev') {
    aboutBuild.textContent = 'Development checkout — no release build number.'
    return
  }
  const commit = build.commit ? ` · ${String(build.commit).slice(0, 7)}` : ''
  aboutBuild.textContent = `Build ${build.build}${commit}`
}

// The About pane's numbers. Bytes are shown in the unit a person reads at that size, and anything the
// PC will not answer stays a dash rather than a zero, which would be a lie about what is used.
function formatBytes(bytes) {
  const value = Number(bytes)
  if (!Number.isFinite(value) || value <= 0) return '—'
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let size = value
  let unit = 0
  while (size >= 1024 && unit < units.length - 1) {
    size /= 1024
    unit += 1
  }
  return `${unit === 0 || size >= 100 ? Math.round(size) : size.toFixed(1)} ${units[unit]}`
}

function formatUptime(seconds) {
  const value = Number(seconds)
  if (!Number.isFinite(value) || value < 0) return '—'
  const minutes = Math.floor(value / 60)
  if (minutes < 1) return `${Math.round(value)} s`
  if (minutes < 60) return `${minutes} min`
  return `${Math.floor(minutes / 60)} h ${minutes % 60} min`
}

function renderAboutStats(stats) {
  if (!aboutRamUsed) return
  const memory = (stats && stats.memory) || {}
  const processes = Number(memory.processes) || 0
  aboutRamUsed.textContent = memory.used
    ? `${formatBytes(memory.used)}${processes ? ` in ${processes} processes` : ''}`
    : '—'
  aboutRamFree.textContent = formatBytes(memory.free)
  aboutRamTotal.textContent = formatBytes(memory.total)
  const gpu = stats && stats.gpu
  aboutVramUsed.textContent = gpu && gpu.own ? formatBytes(gpu.own) : '—'
  aboutVramPc.textContent = gpu && gpu.all ? formatBytes(gpu.all) : '—'
  aboutGpu.textContent = gpu && gpu.name ? `${gpu.name}${gpu.driver ? ` · driver ${gpu.driver}` : ''}` : '—'
  aboutWindows.textContent = stats && stats.windows ? `Windows ${stats.windows}` : '—'
  aboutUptime.textContent = stats ? formatUptime(stats.uptime) : '—'
}

// Read while the pane is open, once every three seconds: the numbers are worth watching, and nothing
// is asked for a pane nobody is looking at.
let aboutStatsTimer = 0

async function refreshAboutStats() {
  if (!api || typeof api.aboutStats !== 'function') return
  if (document.hidden) return
  try {
    renderAboutStats(await api.aboutStats())
  } catch {
    // A read that fails leaves the last numbers in place.
  }
}

function startAboutStats() {
  stopAboutStats()
  refreshAboutStats()
  aboutStatsTimer = setInterval(refreshAboutStats, 3000)
}

function stopAboutStats() {
  if (!aboutStatsTimer) return
  clearInterval(aboutStatsTimer)
  aboutStatsTimer = 0
}

async function refreshDisplays() {
  if (!netstarDisplay || !api || typeof api.displays !== 'function') return
  try {
    displayChoices = (await api.displays()) || []
  } catch {
    displayChoices = []
  }
  netstarDisplay.textContent = ''
  if (!displayChoices.length) {
    const option = document.createElement('option')
    option.value = ''
    option.textContent = 'Windows is not reporting a display'
    netstarDisplay.append(option)
    netstarDisplay.disabled = true
    return
  }
  netstarDisplay.disabled = false
  for (const choice of displayChoices) {
    const option = document.createElement('option')
    option.value = String(choice.id)
    option.textContent = `${choice.label} — ${choice.width}×${choice.height} @ ${choice.scale}×${choice.primary ? ' · Windows primary' : ''}`
    if (choice.current) option.selected = true
    netstarDisplay.append(option)
  }
  if (prefs.displayId && displayChoices.some((choice) => String(choice.id) === String(prefs.displayId))) {
    netstarDisplay.value = String(prefs.displayId)
  }
}

async function refreshAutostart() {
  if (!autostartToggle || !api || typeof api.autostart !== 'function') return
  let state
  try {
    state = await api.autostart()
  } catch {
    state = { supported: false, enabled: false, error: 'Windows would not report the startup entry.' }
  }
  const supported = Boolean(state && state.supported)
  autostartToggle.disabled = !supported
  autostartToggle.textContent = !supported ? 'Not available here' : state.enabled ? 'Turn off' : 'Turn on'
  autostartNote.hidden = !(state && state.error)
  autostartNote.textContent = (state && state.error) || ''
  autostartToggle.dataset.enabled = state && state.enabled ? '1' : '0'
}

// A newer build is installed from here: the launcher downloads that release's installer, closes
// itself, and the setup starts the new copy when it is done (see electron/update.js). The release
// page stays one button away for a PC where the install itself fails.
async function checkForUpdates() {
  if (!updateCheck || !api || typeof api.checkUpdate !== 'function') return
  updateCheck.disabled = true
  updateCheck.textContent = 'Checking…'
  updateNote.textContent = 'Asking GitHub for the newest build…'
  updateOpen.hidden = true
  updatePage.hidden = true
  let result
  try {
    result = await api.checkUpdate()
  } catch {
    result = { ok: false, error: 'The update check could not reach GitHub.' }
  }
  updateCheck.disabled = false
  updateCheck.textContent = 'Check for updates'
  if (!result || result.ok === false) {
    updateNote.textContent = (result && result.error) || 'The update check could not reach GitHub.'
    return
  }
  if (result.newer && result.latest && result.latest.url) {
    updateNote.textContent = result.latest.setup
      ? `${result.latest.name} is newer than this build. Installing it closes the launcher and starts it again when the setup is done.`
      : `${result.latest.name} is newer than this build, but that release carries no installer.`
    updateOpen.hidden = !result.latest.setup
    updatePage.hidden = false
    updatePage.dataset.url = result.latest.url
    return
  }
  updateNote.textContent = 'This is the newest build on the release page.'
}

// Wi-Fi and the other system panes are read only when their pane is open, so a launcher that
// stays on screen does not keep spawning native tools. The bar has its own lighter status poll.
function actionButton(label, onClick, secondary = false) {
  const button = document.createElement('button')
  button.type = 'button'
  button.className = secondary ? 'network-connect secondary' : 'network-connect'
  button.textContent = label
  button.addEventListener('click', onClick)
  return button
}

function renderWifi(wifi) {
  wifiState = wifi || {}
  const available = Boolean(wifiState.available)
  const connected = Boolean(wifiState.connected)
  const radioOn = Boolean(wifiState.radioOn)
  const supported = wifiState.radioSupported !== false
  wifiRadio.checked = radioOn
  wifiRadio.disabled = !available || !supported
  wifiStatus.textContent = !available ? 'No adapter' : !radioOn ? 'Radio off' : connected ? 'Connected' : 'Not connected'
  wifiStatus.classList.toggle('online', connected)
  if (!available) {
    wifiDetail.textContent = 'No wireless adapter was found on this PC.'
  } else if (!radioOn) {
    wifiDetail.textContent = 'The Wi-Fi radio is off. Turn it on to scan for networks.'
  } else if (connected) {
    wifiDetail.textContent = [wifiState.ssid, wifiState.signal !== null ? `${wifiState.signal}%` : '', wifiState.band]
      .filter(Boolean)
      .join(' · ')
  } else {
    wifiDetail.textContent = `State: ${wifiState.state || 'unknown'}${wifiState.interfaceName ? ` · ${wifiState.interfaceName}` : ''}`
  }
  wifiDisconnect.hidden = !connected
  wifiScan.disabled = !available || !radioOn || !supported || wifiScanning
  if (!available) wifiNote.textContent = 'Wi-Fi is unavailable on this PC.'
  else if (!radioOn) wifiNote.textContent = 'Turn the radio on to scan.'
}

function renderWifiNetworks(networks) {
  wifiNetworks.textContent = ''
  const list = Array.isArray(networks) ? networks : []
  wifiNetworks.hidden = !list.length
  for (const network of list) {
    const row = document.createElement('div')
    row.className = 'network-row'

    const glyph = document.createElement('span')
    glyph.className = 'icon'
    glyph.setAttribute('aria-hidden', 'true')
    glyph.textContent = network.secured ? 'lock' : 'wifi'

    const name = document.createElement('span')
    name.className = 'network-name'
    name.textContent = network.ssid

    const meta = document.createElement('span')
    meta.className = 'network-meta'
    if (network.connected) meta.textContent = 'Connected'
    else {
      meta.textContent = [network.saved ? 'Saved' : 'Not saved', network.signal !== null ? `${network.signal}%` : '']
        .filter(Boolean)
        .join(' · ')
    }

    row.append(glyph, name, meta)
    const actions = document.createElement('span')
    actions.className = 'network-actions'
    if (!network.connected) {
      actions.append(actionButton(network.saved ? 'Connect' : 'Join', () => connectNetwork(network)))
    }
    if (network.saved && !network.connected) {
      actions.append(actionButton('Forget', () => forgetNetwork(network), true))
    }
    row.append(actions)
    wifiNetworks.append(row)
  }
}

async function refreshWifi() {
  if (!api || typeof api.wifiStatus !== 'function') return
  try {
    renderWifi(await api.wifiStatus())
  } catch {
    wifiStatus.textContent = 'Unavailable'
    wifiStatus.classList.remove('online')
  }
}

async function scanNetworks() {
  if (!api || typeof api.scanWifi !== 'function' || wifiScanning) return
  wifiScanning = true
  wifiScan.disabled = true
  wifiNote.textContent = 'Scanning for networks…'
  try {
    const result = await api.scanWifi()
    if (result) {
      if (result.wifi) renderWifi(result.wifi)
      renderWifiNetworks(result.networks)
      if (result.error) wifiNote.textContent = result.error
      else if (!result.networks || !result.networks.length) wifiNote.textContent = 'No networks were found.'
      else wifiNote.textContent = 'Choose a network to connect. Saved networks keep their saved password.'
    }
  } catch {
    wifiNote.textContent = 'Windows could not scan for networks.'
  } finally {
    wifiScanning = false
    wifiScan.disabled = !wifiState.available || !wifiState.radioOn || wifiState.radioSupported === false
  }
}

function openWifiPassword(network) {
  pendingWifi = network
  wifiPasswordTitle.textContent = `Enter the password for ${network.ssid}.`
  wifiPasswordInput.value = ''
  wifiPasswordError.hidden = true
  wifiPasswordError.textContent = ''
  wifiPassword.hidden = false
  wifiPasswordInput.focus()
}

function closeWifiPassword() {
  pendingWifi = null
  wifiPassword.hidden = true
  wifiPasswordInput.value = ''
  wifiPasswordError.hidden = true
}

async function connectNetwork(network, password = '') {
  if (!api || typeof api.connectWifi !== 'function') return
  if (network.secured && !network.saved && !password) {
    openWifiPassword(network)
    return
  }
  wifiNote.textContent = `Connecting to ${network.ssid}…`
  try {
    const result = await api.connectWifi({ ...network, password })
    if (result && result.ok) {
      closeWifiPassword()
      if (result.status) renderWifi(result.status)
      await scanNetworks()
      wifiNote.textContent = `Connected to ${network.ssid}.`
    } else if (result && result.needsPassword) {
      openWifiPassword(network)
    } else {
      wifiNote.textContent = (result && result.error) || 'Windows could not connect to that network.'
      if (!wifiPassword.hidden) {
        wifiPasswordError.textContent = wifiNote.textContent
        wifiPasswordError.hidden = false
      }
    }
  } catch {
    wifiNote.textContent = 'Windows could not connect to that network.'
  }
}

async function forgetNetwork(network) {
  if (!api || typeof api.forgetWifi !== 'function') return
  const name = network.profile || network.ssid
  wifiNote.textContent = `Forgetting ${name}…`
  try {
    const result = await api.forgetWifi(name)
    if (result && result.ok) {
      if (result.status) renderWifi(result.status)
      await scanNetworks()
      wifiNote.textContent = `Forgot ${name}.`
    } else {
      wifiNote.textContent = (result && result.error) || 'Windows could not forget that network.'
    }
  } catch {
    wifiNote.textContent = 'Windows could not forget that network.'
  }
}

async function disconnectNetwork() {
  if (!api || typeof api.disconnectWifi !== 'function') return
  wifiNote.textContent = 'Disconnecting…'
  try {
    const result = await api.disconnectWifi()
    if (result && result.ok) {
      if (result.status) renderWifi(result.status)
      wifiNetworks.hidden = true
      wifiNote.textContent = 'Disconnected from Wi-Fi.'
    } else {
      wifiNote.textContent = (result && result.error) || 'Windows could not disconnect Wi-Fi.'
    }
  } catch {
    wifiNote.textContent = 'Windows could not disconnect Wi-Fi.'
  }
}

async function toggleWifiRadio() {
  if (!api || typeof api.setWifiRadio !== 'function') return
  const on = wifiRadio.checked
  wifiRadio.disabled = true
  wifiNote.textContent = on ? 'Turning Wi-Fi on…' : 'Turning Wi-Fi off…'
  try {
    const result = await api.setWifiRadio(on)
    if (result && result.status) renderWifi(result.status)
    if (!result || !result.ok) wifiNote.textContent = (result && result.error) || 'Windows rejected the radio change.'
    else if (on) await scanNetworks()
    else {
      wifiNetworks.hidden = true
      wifiNote.textContent = 'The Wi-Fi radio is off.'
    }
  } catch {
    wifiNote.textContent = 'Windows rejected the radio change.'
  } finally {
    wifiRadio.disabled = !wifiState.available || wifiState.radioSupported === false
  }
}

function renderBluetooth(bluetooth) {
  bluetoothState = bluetooth || {}
  const available = Boolean(bluetoothState.available)
  const on = Boolean(bluetoothState.on)
  bluetoothRadio.checked = on
  bluetoothRadio.disabled = !available
  bluetoothStatus.textContent = !available ? 'No hardware' : on ? 'On' : 'Off'
  bluetoothStatus.classList.toggle('online', on)
  if (!available) bluetoothDetail.textContent = 'No Bluetooth hardware was found on this PC.'
  else if (on) bluetoothDetail.textContent = `The Bluetooth radio is on. ${bluetoothState.devices ? bluetoothState.devices.length : 0} paired device(s).`
  else bluetoothDetail.textContent = 'The Bluetooth radio is off. Turn it on to find devices.'
  bluetoothScan.disabled = !available || !on || bluetoothScanning
}

function renderBluetoothDevices(devices) {
  bluetoothDevices.textContent = ''
  const list = Array.isArray(devices) ? devices : []
  bluetoothDevices.hidden = !list.length
  for (const device of list) {
    const row = document.createElement('div')
    row.className = 'network-row'

    const glyph = document.createElement('span')
    glyph.className = 'icon'
    glyph.setAttribute('aria-hidden', 'true')
    glyph.textContent = 'bluetooth'

    const name = document.createElement('span')
    name.className = 'network-name'
    name.textContent = device.name || device.id

    const meta = document.createElement('span')
    meta.className = 'network-meta'
    meta.textContent = device.connected ? 'Connected' : device.remembered ? 'Paired' : 'Nearby'

    const actions = document.createElement('span')
    actions.className = 'network-actions'
    actions.append(
      device.remembered
        ? actionButton('Unpair', () => unpairBluetooth(device), true)
        : actionButton('Pair', () => pairBluetooth(device)),
    )
    row.append(glyph, name, meta, actions)
    bluetoothDevices.append(row)
  }
}

async function refreshBluetooth() {
  if (!api || typeof api.bluetoothStatus !== 'function') return
  try {
    const status = await api.bluetoothStatus()
    renderBluetooth(status)
    renderBluetoothDevices(status && status.devices)
    if (status && !status.available) bluetoothNote.textContent = 'Bluetooth needs compatible hardware to work.'
  } catch {
    bluetoothStatus.textContent = 'Unavailable'
    bluetoothStatus.classList.remove('online')
  }
}

async function discoverBluetooth() {
  if (!api || typeof api.discoverBluetooth !== 'function' || bluetoothScanning) return
  bluetoothScanning = true
  bluetoothScan.disabled = true
  bluetoothNote.textContent = 'Looking for nearby Bluetooth devices…'
  try {
    const result = await api.discoverBluetooth()
    if (result && result.status) renderBluetooth(result.status)
    renderBluetoothDevices(result && result.devices)
    if (result && result.error) bluetoothNote.textContent = result.error
    else bluetoothNote.textContent = `Found ${result && result.devices ? result.devices.length : 0} nearby device(s).`
  } catch {
    bluetoothNote.textContent = 'Windows could not search for Bluetooth devices.'
  } finally {
    bluetoothScanning = false
    bluetoothScan.disabled = !bluetoothState.available || !bluetoothState.on
  }
}

async function pairBluetooth(device) {
  if (!api || typeof api.pairBluetooth !== 'function') return
  bluetoothNote.textContent = `Pairing ${device.name || device.id}. Complete the Windows prompt…`
  try {
    const result = await api.pairBluetooth(device.id)
    if (result && result.status) renderBluetooth(result.status)
    if (result && result.ok) {
      bluetoothNote.textContent = `Paired ${device.name || device.id}.`
      await refreshBluetooth()
    } else {
      bluetoothNote.textContent = (result && result.error) || 'Windows could not pair that device.'
    }
  } catch {
    bluetoothNote.textContent = 'Windows could not pair that device.'
  }
}

async function unpairBluetooth(device) {
  if (!api || typeof api.unpairBluetooth !== 'function') return
  bluetoothNote.textContent = `Removing ${device.name || device.id}…`
  try {
    const result = await api.unpairBluetooth(device.id)
    if (result && result.status) renderBluetooth(result.status)
    if (result && result.ok) {
      bluetoothNote.textContent = `Removed ${device.name || device.id}.`
      await refreshBluetooth()
    } else {
      bluetoothNote.textContent = (result && result.error) || 'Windows could not remove that device.'
    }
  } catch {
    bluetoothNote.textContent = 'Windows could not remove that device.'
  }
}

async function toggleBluetoothRadio() {
  if (!api || typeof api.setBluetoothRadio !== 'function') return
  const on = bluetoothRadio.checked
  bluetoothRadio.disabled = true
  bluetoothNote.textContent = on ? 'Turning Bluetooth on…' : 'Turning Bluetooth off…'
  try {
    const result = await api.setBluetoothRadio(on)
    if (result && result.status) renderBluetooth(result.status)
    if (!result || !result.ok) bluetoothNote.textContent = (result && result.error) || 'Windows rejected the radio change.'
    else if (!on) bluetoothDevices.hidden = true
  } catch {
    bluetoothNote.textContent = 'Windows rejected the radio change.'
  } finally {
    bluetoothRadio.disabled = !bluetoothState.available
  }
}

function renderAudioSide(side, data, devicesEl, statusEl, volumeEl, levelEl, muteEl) {
  const flow = side === 'output' ? 0 : 1
  const devices = Array.isArray(data && data.devices) ? data.devices : []
  const current = devices.find((device) => device.default)
  statusEl.textContent = current ? current.name : 'No default device'
  statusEl.classList.toggle('online', Boolean(current))
  devicesEl.textContent = ''
  devicesEl.hidden = !devices.length
  for (const device of devices) {
    const row = document.createElement('div')
    row.className = 'network-row'
    const glyph = document.createElement('span')
    glyph.className = 'icon'
    glyph.setAttribute('aria-hidden', 'true')
    glyph.textContent = flow === 0 ? 'speaker' : 'mic'
    const name = document.createElement('span')
    name.className = 'network-name'
    name.textContent = device.name
    const meta = document.createElement('span')
    meta.className = 'network-meta'
    meta.textContent = device.default ? 'Default' : ''
    row.append(glyph, name, meta)
    if (!device.default) {
      const actions = document.createElement('span')
      actions.className = 'network-actions'
      actions.append(actionButton('Use', () => setAudioDefault(flow, device.id)))
      row.append(actions)
    }
    devicesEl.append(row)
  }
  const level = Math.round((Number(data && data.level) || 0) * 100)
  volumeEl.value = String(level)
  levelEl.textContent = `${level}%`
  volumeEl.disabled = !current
  muteEl.disabled = !current
  muteEl.textContent = data && data.mute ? 'Unmute' : 'Mute'
}

function renderAudio(result) {
  audioState = result && result.ok ? result : audioState
  const output = audioState.output || { devices: [], level: 0, mute: false }
  const input = audioState.input || { devices: [], level: 0, mute: false }
  renderAudioSide('output', output, audioOutputDevices, audioOutputStatus, audioOutputVolume, audioOutputLevel, audioOutputMute)
  renderAudioSide('input', input, audioInputDevices, audioInputStatus, audioInputVolume, audioInputLevel, audioInputMute)
}

async function refreshAudio() {
  if (!api || typeof api.audioStatus !== 'function') return
  try {
    renderAudio(await api.audioStatus())
  } catch {
    audioOutputStatus.textContent = 'Unavailable'
    audioInputStatus.textContent = 'Unavailable'
  }
}

async function setAudioDefault(flow, id) {
  if (!api || typeof api.setAudioDefault !== 'function') return
  const result = await api.setAudioDefault(flow, id)
  if (result && result.status) renderAudio(result.status)
  else await refreshAudio()
}

let audioVolumeTimer = null
function setAudioVolumeSoon(flow, value) {
  const level = Math.round(Number(value) || 0)
  const label = flow === 0 ? audioOutputLevel : audioInputLevel
  label.textContent = `${level}%`
  clearTimeout(audioVolumeTimer)
  audioVolumeTimer = setTimeout(async () => {
    if (!api || typeof api.setAudioVolume !== 'function') return
    await api.setAudioVolume(flow, level / 100)
  }, 150)
}

async function toggleAudioMute(flow) {
  if (!api || typeof api.setAudioMute !== 'function') return
  const side = flow === 0 ? audioState.output : audioState.input
  await api.setAudioMute(flow, !(side && side.mute))
  await refreshAudio()
}

async function refreshDisplay() {
  if (!api || typeof api.displayStatus !== 'function') return
  try {
    renderDisplay(await api.displayStatus())
  } catch {
    displayStatus.textContent = 'Unavailable'
    displayNote.textContent = 'Windows could not read the connected displays.'
  }
  await refreshBrightness()
}

async function refreshBrightness() {
  if (!api || typeof api.displayBrightness !== 'function') return
  try {
    renderBrightness(await api.displayBrightness())
  } catch {
    renderBrightness({ supported: false, error: 'Windows could not read the display brightness.' })
  }
}

function renderBrightness(state) {
  const supported = Boolean(state && state.supported && Number.isFinite(Number(state.percent)))
  displayBrightness.disabled = !supported
  if (!supported) {
    displayBrightnessValue.textContent = '—'
    displayBrightnessNote.textContent = (state && state.error) || 'This display does not expose a brightness control.'
    return
  }
  const percent = Math.max(0, Math.min(100, Math.round(Number(state.percent))))
  displayBrightness.value = String(percent)
  displayBrightnessValue.textContent = `${percent}%`
  displayBrightnessNote.textContent =
    state.source === 'wmi'
      ? 'Built-in panel brightness, controlled through the display driver.'
      : 'External monitor brightness, controlled through DDC/CI.'
}

displayBrightness.addEventListener('input', () => {
  displayBrightnessValue.textContent = `${displayBrightness.value}%`
})

displayBrightness.addEventListener('change', async () => {
  if (!api || typeof api.setDisplayBrightness !== 'function') return
  const value = Number(displayBrightness.value)
  displayBrightness.disabled = true
  displayBrightnessNote.textContent = 'Changing display brightness…'
  const result = await api.setDisplayBrightness(value)
  if (result && result.ok) {
    renderBrightness(result.brightness)
    displayBrightnessNote.textContent = `Brightness set to ${displayBrightness.value}%.`
  } else {
    renderBrightness({ supported: false, error: (result && result.error) || 'Windows could not change the brightness.' })
  }
})

async function renderDisplay(monitors) {
  const list = Array.isArray(monitors) ? monitors : []
  displayMonitors.textContent = ''
  displayMonitors.hidden = !list.length
  displayStatus.textContent = list.length ? `${list.length} display${list.length === 1 ? '' : 's'}` : 'No displays'
  displayStatus.classList.toggle('online', list.length > 0)
  displayNote.textContent = 'Changes apply immediately and are kept by Windows.'
  for (const monitor of list) {
    const row = document.createElement('div')
    row.className = 'network-row display-row'
    const glyph = document.createElement('span')
    glyph.className = 'icon'
    glyph.setAttribute('aria-hidden', 'true')
    glyph.textContent = 'monitor'
    const info = document.createElement('span')
    info.className = 'network-name display-name'
    info.textContent = monitor.name
    const meta = document.createElement('span')
    meta.className = 'network-meta'
    meta.textContent = `${monitor.width}×${monitor.height} @ ${monitor.refresh} Hz${monitor.primary ? ' · Primary' : ''}`

    const actions = document.createElement('span')
    actions.className = 'network-actions display-actions'
    const select = document.createElement('select')
    select.className = 'setting-select'
    select.setAttribute('aria-label', `Resolution for ${monitor.name}`)
    let modes = []
    try {
      modes = await api.displayModes(monitor.deviceName)
    } catch {
      modes = []
    }
    for (const mode of modes) {
      const option = document.createElement('option')
      option.value = `${mode.width}x${mode.height}@${mode.refresh}`
      option.textContent = `${mode.width} × ${mode.height} · ${mode.refresh} Hz`
      select.append(option)
    }
    select.value = `${monitor.width}x${monitor.height}@${monitor.refresh}`
    select.disabled = !modes.length
    select.addEventListener('change', () => changeDisplayMode(monitor, select.value))
    actions.append(select)
    if (!monitor.primary) {
      actions.append(actionButton('Make primary', () => setPrimaryDisplay(monitor), true))
    }
    row.append(glyph, info, meta, actions)
    displayMonitors.append(row)
  }
}

async function changeDisplayMode(monitor, value) {
  const match = /^(\d+)x(\d+)@(\d+)$/.exec(String(value || ''))
  if (!match || !api || typeof api.setDisplayMode !== 'function') return
  displayNote.textContent = 'Applying display mode…'
  const result = await api.setDisplayMode({
    deviceName: monitor.deviceName,
    width: Number(match[1]),
    height: Number(match[2]),
    refresh: Number(match[3]),
  })
  if (result && result.ok) {
    displayNote.textContent = 'Display mode applied.'
    await refreshDisplay()
  } else {
    displayNote.textContent = (result && result.error) || 'Windows rejected that display mode.'
  }
}

async function setPrimaryDisplay(monitor) {
  if (!api || typeof api.setPrimaryDisplay !== 'function') return
  displayNote.textContent = 'Moving the primary display…'
  const result = await api.setPrimaryDisplay(monitor.deviceName)
  if (result && result.ok) {
    displayNote.textContent = `${monitor.name} is now the primary display.`
    await refreshDisplay()
  } else {
    displayNote.textContent = (result && result.error) || 'Windows rejected the primary display change.'
  }
}

function renderPower(state) {
  powerState = state || { battery: null, plans: [], active: '' }
  const battery = powerState.battery
  if (!battery || !battery.present) {
    powerStatus.textContent = battery && battery.ac ? 'AC power' : 'No battery'
    powerDetail.textContent = 'This PC is running on AC power.'
  } else {
    const percent = battery.percent === null || battery.percent === undefined ? '—' : `${battery.percent}%`
    powerStatus.textContent = percent
    powerStatus.classList.toggle('online', Boolean(battery.ac || battery.charging))
    powerDetail.textContent = [
      battery.ac ? 'On AC power' : 'On battery',
      battery.charging ? 'charging' : battery.ac ? 'not charging' : 'discharging',
    ].join(' · ')
  }
  powerPlans.textContent = ''
  const plans = Array.isArray(powerState.plans) ? powerState.plans : []
  powerPlans.hidden = !plans.length
  for (const plan of plans) {
    const row = document.createElement('div')
    row.className = 'network-row'
    const glyph = document.createElement('span')
    glyph.className = 'icon'
    glyph.setAttribute('aria-hidden', 'true')
    glyph.textContent = 'bolt'
    const name = document.createElement('span')
    name.className = 'network-name'
    name.textContent = plan.name
    const meta = document.createElement('span')
    meta.className = 'network-meta'
    meta.textContent = plan.id === powerState.active ? 'Active' : ''
    row.append(glyph, name, meta)
    if (plan.id !== powerState.active) {
      const actions = document.createElement('span')
      actions.className = 'network-actions'
      actions.append(actionButton('Use', () => setPowerPlan(plan.id)))
      row.append(actions)
    }
    powerPlans.append(row)
  }
}

async function refreshPower() {
  if (!api || typeof api.powerStatus !== 'function') return
  try {
    renderPower(await api.powerStatus())
  } catch {
    powerStatus.textContent = 'Unavailable'
    powerDetail.textContent = 'Windows could not read the power state.'
  }
}

async function setPowerPlan(id) {
  if (!api || typeof api.setPowerPlan !== 'function') return
  const result = await api.setPowerPlan(id)
  if (result && result.status) renderPower(result.status)
  else await refreshPower()
}

function buildPowerActions() {
  if (powerActionsBuilt) return
  powerActionsBuilt = true
  for (const action of powerActionList()) {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = action.danger ? 'setting-button danger' : 'setting-button'
    button.textContent = action.label
    button.addEventListener('click', () => {
      // The shell can be going away with the session: a refused action is not worth an unhandled
      // rejection in the page.
      if (api && typeof api.action === 'function') api.action(action.id).catch(() => {})
    })
    powerActions.append(button)
  }
}

// Esc steps back one level: a section's controls return to the section list, then the list closes the sheet.
document.addEventListener(
  'keydown',
  (event) => {
    if (!settingsVisible || event.key !== 'Escape') return
    event.preventDefault()
    event.stopPropagation()
    if (pinDialog && !pinDialog.hidden) {
      closePin(false)
      return
    }
    settingsBackStep()
  },
  true,
)

function closeAddMenu() {
  addMenu.hidden = true
  addMenu.classList.remove('editing')
  appName.value = ''
  appKinds.hidden = false
  appPanel.hidden = true
  programForm.hidden = true
  webappForm.hidden = true
  webappUrl.value = ''
  webappName.value = ''
  webappError.hidden = true
  editForm.hidden = true
  scrapePanel.hidden = true
  scrapeResults.textContent = ''
  scrapeNote.hidden = true
  gameWebUrl.value = ''
  gameWebName.value = ''
  editing = null
  siteError.hidden = true
  siteError.textContent = ''
  webappError.hidden = true
  webappError.textContent = ''
  editError.hidden = true
  editError.textContent = ''
}

function showAddError(message) {
  siteError.textContent = message
  siteError.hidden = !message
}

// A program add can fail after the picker closes (the same file is already here), so it needs its
// own line: the site form's error is hidden while the Apps form is on screen.
function showAppError(message) {
  appError.textContent = message
  appError.hidden = !message
}

function showWebAppError(message) {
  webappError.textContent = message
  webappError.hidden = !message
}

function clearAddErrors() {
  showAddError('')
  showAppError('')
  showWebAppError('')
}

function showEditError(message) {
  editError.textContent = message
  editError.hidden = !message
}

function renderEditIcon() {
  if (!editing) return
  editIconPreview.textContent = ''
  if (editing.kind === 'site') {
    editIconPreview.append(iconNode({ icon: editing.icon, url: editUrl.value || editing.item.url }))
  } else {
    editIconPreview.append(appIconNode({ icon: editing.icon }))
  }
}

function openEdit(kind, item) {
  if (!api || (kind !== 'site' && kind !== 'app' && kind !== 'game')) return
  const guardable = kind === 'game' && item.kind === 'pc'
  editing = { kind, id: item.id, item, icon: String(item.icon || ''), iconChanged: false, guardable }
  clearAddErrors()
  showEditError('')
  appForm.hidden = true
  webappForm.hidden = true
  siteForm.hidden = true
  gameForm.hidden = true
  scrapePanel.hidden = true
  scrapeResults.textContent = ''
  scrapeNote.hidden = true
  scrapeNote.textContent = ''
  editForm.hidden = false
  addMenu.hidden = false
  addMenu.classList.add('editing')

  const isWeb = kind === 'game' && item.kind === 'web'
  const isPc = kind === 'game' && item.kind === 'pc'
  const isRom = kind === 'game' && item.kind === 'rom'

  editTitle.textContent =
    kind === 'site'
      ? tab === 'apps'
        ? 'Edit web application'
        : 'Edit website'
      : kind === 'game'
        ? 'Edit game'
        : 'Edit program'
  editName.value = item.name
  editUrl.hidden = kind !== 'site' && !isWeb
  editUrl.value = kind === 'site' ? item.url : isWeb ? item.url : ''
  // A website is edited with the chip it belongs to; a web application has no chip of its own.
  editKindRow.hidden = kind !== 'site' || tab === 'apps'
  if (kind === 'site') editSiteKind.value = item.kind || 'video'
  if (kind === 'site') editSiteType.value = item.type || 'other'
  syncTypeSelects()
  // A hand-added program and a web application are filed by category; a website is filed by its
  // chip instead, and a game has no genre to edit: the Titles shelf files every game by platform.
  const categorizable = kind === 'app' || (kind === 'site' && tab === 'apps')
  editCategoryRow.hidden = !categorizable
  if (categorizable) fillCategoryOptions(editCategorySelect, APP_CATEGORIES, item.category || 'other')
  editTargetRow.hidden = kind !== 'app' && !isPc
  editTarget.value = kind === 'app' ? item.target : isPc ? item.target : ''
  editPlatformRow.hidden = !isRom
  if (isRom) fillPlatformOptions(editPlatform, item.platform)
  // A game can ask for the pad guard: while it runs, NetStar Shell's virtual pad stays out of its way.
  editGuardRow.hidden = !guardable
  editPadGuard.checked = item.padGuard !== false
  // Box art is looked up from a title and maybe a romset, so the row is for a game added by hand.
  artRow.hidden = kind !== 'game'
  // Retrying the automatic lookup is only offered where there is nothing to replace.
  editArtLookup.hidden = kind !== 'game' || Boolean(item.art)
  // A game's icon comes from its file or its site, so the icon buttons are for the other two kinds.
  editIconChoose.hidden = kind === 'game'
  editIconReset.hidden = kind === 'game'
  renderEditIcon()
  if (!editUrl.hidden) editUrl.focus()
  else editName.focus()
}

async function saveEditedEntry() {
  if (!api || !editing) return
  const current = editing
  const payload = { name: editName.value }
  const categorizable = !editCategoryRow.hidden
  if (categorizable) payload.category = editCategorySelect.value
  if (current.kind === 'site') {
    payload.url = editUrl.value
    payload.kind = editSiteKind.value
    if (editSiteKind.value === 'xrated') payload.type = editSiteType.value || 'other'
  } else if (current.kind === 'game') {
    if (!editUrl.hidden) payload.url = editUrl.value
    if (!editTargetRow.hidden) payload.target = editTarget.value
    if (!editPlatformRow.hidden) payload.platform = editPlatform.value
    if (current.guardable) payload.padGuard = editPadGuard.checked
  } else payload.target = editTarget.value
  if (current.iconChanged) payload.icon = current.icon
  try {
    const result =
      current.kind === 'site'
        ? await api.editSite(current.id, payload)
        : current.kind === 'game'
          ? await api.editGame(current.id, payload)
          : await api.editProgram(current.id, payload)
    if (!result || !result.ok) {
      showEditError((result && result.error) || 'That entry could not be saved.')
      return
    }
    if (current.kind === 'site') {
      // Follow a web application to the category it was moved to, so the saved tile stays in view.
      if (categorizable) webAppsCategory = payload.category
      setSites(result)
    } else if (current.kind === 'game') {
      setMyGames(result)
    } else {
      if (categorizable) nativeCategory = payload.category
      setApps(result)
    }
    closeAddMenu()
    input.focus()
  } catch {
    showEditError('That entry could not be saved.')
  }
}

// The Games + offers two kinds, one at a time: a PC game opens its picker straight away, and a web
// game asks for its address.
// The Applications + picks a kind first, like the Games +: one small form at a time, with Back
// returning to the two choices.
function resetAppMenu() {
  appKinds.hidden = false
  appPanel.hidden = true
  programForm.hidden = true
  webappForm.hidden = true
  showAppError('')
  showWebAppError('')
}

function showAppPanel(kind) {
  appKinds.hidden = true
  appPanel.hidden = false
  programForm.hidden = kind !== 'program'
  webappForm.hidden = kind !== 'web'
  showAppError('')
  showWebAppError('')
  if (kind === 'program') appName.focus()
  else webappUrl.focus()
}

function resetGameMenu() {
  gameKinds.hidden = false
  gamePanel.hidden = true
  gamePcForm.hidden = true
  gameWebForm.hidden = true
  gameError.hidden = true
}

function showGamePcForm() {
  gameKinds.hidden = true
  gamePanel.hidden = false
  gamePcForm.hidden = false
  gameWebForm.hidden = true
  gameError.hidden = true
  // The button that opened this panel is gone with the kind list, so the focus is put on the picker
  // once the panel is drawn, not while its parent is still hidden.
  requestAnimationFrame(() => gamePcForm.querySelector('button').focus())
}

function showGameWebForm() {
  gameKinds.hidden = true
  gamePanel.hidden = false
  gamePcForm.hidden = true
  gameWebForm.hidden = false
  gameError.hidden = true
  requestAnimationFrame(() => gameWebUrl.focus())
}

// Each tab adds its own kind of thing: a program asks for an optional name before the picker, a
// website asks for its address.
addButton.addEventListener('click', (event) => {
  event.stopPropagation()
  if (!addAllowed()) return
  if (!addMenu.hidden) {
    closeAddMenu()
    return
  }
  clearAddErrors()
  editing = null
  editForm.hidden = true
  addMenu.classList.remove('editing')
  appForm.hidden = tab !== 'apps'
  gameForm.hidden = tab !== 'gaming' && tab !== 'emulation'
  siteForm.hidden = tab !== 'web'
  gameError.hidden = true
  // The Games + offers the two kinds, the way the Applications one does: a standalone game goes
  // straight to the program picker, and a web game asks for its address.
  if (tab === 'gaming') resetGameMenu()
  // The Titles + adds a standalone game: the emulated ones arrive with their own files.
  if (tab === 'emulation') showGamePcForm()
  if (tab === 'apps') {
    // The chip in view is the kind the + adds, so there is no kind to pick first. The category the
    // chip's strip is showing is what a new tile is filed under unless the form says otherwise.
    appCategorySelect.value = nativeCategory
    webappCategorySelect.value = webAppsCategory
    resetAppMenu()
    showAppPanel(appsFilter === 'web' ? 'web' : 'program')
  }
  addMenu.hidden = false
  if (tab === 'web') {
    // The chip in view is the section the new site belongs to.
    siteKind.value = webFilter
    siteUrl.focus()
  }
})

// The name is only a label; leaving it empty uses the file's own name.
programForm.addEventListener('submit', async (event) => {
  event.preventDefault()
  if (!api) return
  const category = appCategorySelect.value || nativeCategory
  const result = await api.addProgram(appName.value, category)
  if (result && result.ok) {
    appName.value = ''
    // Land on the category the program was filed under, so its tile is in front of the person who
    // added it instead of behind another category.
    nativeCategory = category
    closeAddMenu()
    setApps(result)
    input.focus()
  } else if (result && result.error) {
    showAppError(result.error)
  }
})

editForm.addEventListener('submit', (event) => {
  event.preventDefault()
  saveEditedEntry()
})

editCancel.addEventListener('click', closeAddMenu)

editForm.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return
  event.preventDefault()
  closeAddMenu()
  input.focus()
})

editBrowse.addEventListener('click', async () => {
  if (!api || !editing || editing.kind !== 'app') return
  const result = await api.pickProgramTarget()
  if (result && result.ok) {
    editTarget.value = result.target
    showEditError('')
  } else if (result && result.error) {
    showEditError(result.error)
  }
})

editIconChoose.addEventListener('click', async () => {
  if (!api || !editing) return
  const result = await api.pickIcon()
  if (result && result.ok) {
    editing.icon = result.dataUrl
    editing.iconChanged = true
    renderEditIcon()
    showEditError('')
  } else if (result && result.error) {
    showEditError(result.error)
  }
})

editIconReset.addEventListener('click', () => {
  if (!editing) return
  editing.icon = ''
  editing.iconChanged = true
  renderEditIcon()
})

editRemove.addEventListener('click', async () => {
  if (!api || !editing) return
  const current = editing
  try {
    const result =
      current.kind === 'site'
        ? await api.removeSite(current.id)
        : current.kind === 'game'
          ? await api.removeGame(current.id)
          : await api.removeProgram(current.id)
    if (!result || !result.ok) {
      showEditError((result && result.error) || 'That entry could not be removed.')
      return
    }
    if (current.kind === 'site') setSites(result)
    else if (current.kind === 'game') setMyGames(result)
    else setApps(result)
    closeAddMenu()
    input.focus()
  } catch {
    showEditError('That entry could not be removed.')
  }
})

// What the Games + adds, in the words of the chip pressed. Stores is where games sit once added
// rather than where one is added, so its + offers both kinds.
const GAME_ADD_LABELS = {
  store: 'Add a game',
  xrated: 'Add an M+ game for PC',
  titles: 'Add a title',
}

function gamesAddLabel() {
  return GAME_ADD_LABELS[gameFilter] || 'Add a game'
}

function categoryOption(entry, selected) {
  const option = document.createElement('option')
  option.value = entry.id
  option.textContent = entry.label
  if (selected !== undefined) option.selected = entry.id === selected
  return option
}

// Every add and edit form offers the same categories as its strip, so a hand-added entry lands
// where the form says it does.
function fillCategoryOptions(select, categories, selected) {
  select.textContent = ''
  for (const entry of categories) select.append(categoryOption(entry, selected))
}

function fillCategorySelects() {
  fillCategoryOptions(appCategorySelect, APP_CATEGORIES)
  fillCategoryOptions(webappCategorySelect, APP_CATEGORIES)
  fillCategoryOptions(editCategorySelect, APP_CATEGORIES)
}

// The + adds to a shelf, so it only works where a shelf is in view and that shelf takes additions.
// The menu style's first screen lists the shelves themselves, Media arrives by folder rather than by
// form, and Shopping is the list NetStar Shell ships, so none of the three has anything to add.
function addAllowed() {
  if (tab === 'media' || tab === 'shop' || tab === 'extensions') return false
  if (prefs.menuStyle === 'menu' && !menuKind) return false
  return true
}

// What the + offers on what is in view. The Adult chip is for M+ games on PC, so its button says
// that and its menu offers the one kind with a line saying what belongs there, rather than listing
// every way to add a game.
function syncAddLabel() {
  const xrated = tab === 'gaming' && gameFilter === 'xrated'
  const label =
    tab === 'apps'
      ? appsFilter === 'web'
        ? 'Add a web application'
        : 'Add a program'
      : tab === 'gaming'
        ? gamesAddLabel()
        : tab === 'emulation'
          ? 'Add a title'
          : 'Add a website'
  addButton.setAttribute('aria-label', label)
  addPcGame.textContent = xrated ? 'Add an M+ game for PC…' : 'Add a PC game…'
  addWebKind.hidden = xrated
  gameKindNote.hidden = !xrated
  gameKindNote.textContent = xrated ? 'This section is for M+ games on PC.' : ''
}

// The place the launcher was left: the tab that was open and the chip pressed on it. It is read once
// as the page starts, so a restart comes back to the shelf that was on screen, and written as the
// launcher redraws. A chip is only taken when a chip of that name is on the strip now, and the Adult
// shelf is never opened this way: the PIN is what opens it.
const PLACE_TABS = ['apps', 'gaming', 'web', 'media', 'shop', 'emulation']
let placeReady = false
let placeSaved = ''

function rememberPlace() {
  if (!placeReady || !api || typeof api.setLauncherPlace !== 'function') return
  const place = {
    tab,
    filters: { apps: appsFilter, gaming: gameFilter, web: webFilter, shop: shopFilter },
  }
  const text = JSON.stringify(place)
  if (text === placeSaved) return
  placeSaved = text
  api.setLauncherPlace(place).catch(() => {})
}

function placeChip(value, buttons, key, fallback) {
  if (typeof value !== 'string' || !value || value === 'xrated') return fallback
  return buttons.some((button) => button.dataset[key] === value) ? value : fallback
}

async function restorePlace() {
  if (!api || typeof api.launcherPlace !== 'function') {
    placeReady = true
    return
  }
  let saved = null
  try {
    saved = await api.launcherPlace()
  } catch {
    saved = null
  }
  const filters = (saved && saved.filters) || {}
  appsFilter = placeChip(filters.apps, appsKindButtons, 'apps', appsFilter)
  gameFilter = placeChip(filters.gaming, gameFilterButtons, 'filter', gameFilter)
  webFilter = placeChip(filters.web, webKindButtons, 'kind', webFilter)
  placeReady = true
  // A tab is opened the way a press opens it, so a restored Media tab reads its folders and the
  // search field says what is being searched. A tab this view hides is refused there.
  const wanted = saved && typeof saved.tab === 'string' ? saved.tab : ''
  if (PLACE_TABS.includes(wanted) && wanted !== tab) {
    switchTab(wanted)
    if (tab !== wanted) applyFilter()
  } else {
    applyFilter()
  }
  // The Shopping chips are drawn from the shops that are there, so they only exist after that draw:
  // the saved kind is taken once they are on screen, and the tab is drawn again for it.
  const shop = filters.shop
  if (tab === 'shop' && typeof shop === 'string' && shop && shop !== 'xrated' && shop !== shopFilter) {
    if (shopChipButtons.some((button) => button.dataset.shop === shop)) {
      shopFilter = shop
      applyFilter()
    }
  }
  // The chips' own marks are written where they are pressed, so the ones the restore moved are set
  // here. The Games chips follow the tab that is drawn, so renderTabs already has them.
  for (const button of appsKindButtons) {
    button.setAttribute('aria-pressed', String(button.dataset.apps === appsFilter))
  }
  for (const button of webKindButtons) {
    button.setAttribute('aria-pressed', String(button.dataset.kind === webFilter))
  }
  rememberPlace()
}

// The tabs' buttons say which tab is drawn, however it was chosen: a click of their own, the menu's
// kind, or the gate putting the launcher back. The lists are grouped by the same state, so the buttons
// are written where the lists are drawn instead of only where they are clicked.
function renderTabs() {
  tabApps.setAttribute('aria-selected', String(tab === 'apps'))
  tabExtensions.setAttribute('aria-selected', String(tab === 'extensions'))
  tabWeb.setAttribute('aria-selected', String(tab === 'web'))
  tabShop.setAttribute('aria-selected', String(tab === 'shop'))
  tabGaming.setAttribute('aria-selected', String(tab === 'gaming'))
  tabEmulation.setAttribute('aria-selected', String(tab === 'emulation'))
  tabMedia.setAttribute('aria-selected', String(tab === 'media'))
  // Titles is a chip of the Games row, so that row says where the launcher is: the chip is pressed
  // while the titles list is drawn, and the shelf chips beside it are pressed while Games is.
  const emulationChip = gameFilterButtons.find((button) => button.dataset.filter === 'titles')
  for (const chip of gameFilterButtons) {
    if (chip === emulationChip) chip.setAttribute('aria-pressed', String(tab === 'emulation'))
    else if (tab === 'emulation') chip.setAttribute('aria-pressed', 'false')
    else chip.setAttribute('aria-pressed', String(chip.dataset.filter === gameFilter))
  }
  // The console view names the section over its rows, so the sheet's heading is the pressed tab's
  // own word rather than a second table of names to keep in step.
  const active = [tabApps, tabExtensions, tabGaming, tabWeb, tabMedia, tabShop, tabEmulation].find(
    (button) => button.getAttribute('aria-selected') === 'true',
  )
  if (homeEl && active) homeEl.dataset.section = active.textContent.trim()
  // The console view's heading carries the section's name above its rows.
  if (homeTitleSection) homeTitleSection.textContent = active ? active.textContent.trim() : ''
  // A plate's name belongs to the shelf it was on.
  setHomeTitleTile(null)
  // Every redraw is a chance for the place to have moved, and the store writes only when it has.
  rememberPlace()
}

// The Adult chip's shelf is open only while that chip is the one pressed: any other chip, tab or
// kind closes it again, so the PIN is asked for the one look and not for the session.
function lockAdultShelf() {
  if (!xratedUnlocked) return
  xratedUnlocked = false
  if (api && typeof api.lockParental === 'function') api.lockParental()
}

function adultChipPressed() {
  return (tab === 'gaming' && gameFilter === 'xrated') || (tab === 'web' && webFilter === 'xrated')
}

// The first chip of each shelf that carries an Adult chip, so leaving it lands on the one the section
// opens with.
const FIRST_HUB_KIND = 'video'
const FIRST_GAME_KIND = 'store'

// An open never lands on the Adult shelf, even while the section is shown: that chip is pressed on
// purpose, and the launcher's first screen after an open is not the place for it. The shelf goes back
// to its first chip, and the unlock the chip was holding is dropped with it.
function leaveAdultShelf() {
  if (tab === 'web' && webFilter === 'xrated') {
    webFilter = FIRST_HUB_KIND
    lockAdultShelf()
    return true
  }
  if (tab === 'gaming' && gameFilter === 'xrated') {
    gameFilter = FIRST_GAME_KIND
    lockAdultShelf()
    return true
  }
  return false
}

function switchTab(next) {
  // A hidden section cannot be opened: its button is off the console's tab row, and a shortcut or a
  // shoulder press must not land on it either.
  if (consoleView() && CONSOLE_HIDDEN_TABS.includes(next)) return
  if (tab === next) return
  // Leaving the tab whose Adult chip is pressed locks that shelf again.
  if (adultChipPressed()) lockAdultShelf()
  tab = next
  renderTabs()
  input.placeholder =
    tab === 'apps'
      ? 'Search applications'
      : tab === 'web'
        ? 'Search hubs'
        : tab === 'shop'
          ? 'Search shopping'
          : tab === 'media'
            ? 'Search films'
            : tab === 'extensions'
              ? 'Search extensions'
                          : tab === 'emulation'
                ? 'Search emulation'
                : 'Search games'
  addWrap.hidden = !addAllowed()
  syncAddLabel()
  input.value = ''
  closeAddMenu()
  // The note belongs to the tab that raised it.
  showGamesNote('')
  // The Media tab reads its folders on the first open, and uses what it read after that.
  if (tab === 'media' && !mediaLoaded) loadMedia()
  applyFilter()
  input.focus()
}

settingsButton.addEventListener('click', () => openSettings())
// The button opens NetStar Shell's own file manager, which is a window of its own.
explorerButton.addEventListener('click', async () => {
  if (!api || typeof api.openFiles !== 'function') return
  const result = await api.openFiles()
  if (result && result.ok) return
  showGamesNote((result && result.error) || 'Files could not open.')
})
settingsBack.addEventListener('click', () => settingsBackStep())

apiForm.addEventListener('submit', async (event) => {
  event.preventDefault()
  if (!api || typeof api.setApiKeys !== 'function') return
  try {
    // One object holds every service, and RetroAchievements is saved from the Emulation pane, so its
    // pair is read back and carried over rather than dropped by this pane's save.
    const keys = (await api.apiKeys()) || {}
    const result = await api.setApiKeys({
      ...keys,
      igdb: { clientId: apiIgdbId.value, clientSecret: apiIgdbSecret.value },
      realdebrid: { token: apiRealDebridToken.value },
      github: { token: apiGithubToken.value },
      tmdb: { key: apiTmdbKey.value, token: apiTmdbToken.value },
      tvdb: { key: apiTvdbKey.value },
      anilist: { token: apiAnilistToken.value },
      stashdb: { key: apiStashdbKey.value },
      theporndb: { token: apiTheporndbToken.value },
    })
    apiNote.textContent = result && result.ok ? 'Saved.' : (result && result.error) || 'Those keys could not be saved.'
  } catch {
    apiNote.textContent = 'Those keys could not be saved.'
  }
  apiNote.hidden = false
})

// RetroAchievements' pair, saved from the Emulation pane. The store keeps one object for every
// service, so the rest are read back first rather than saved as whatever the other pane last had.
retroForm.addEventListener('submit', async (event) => {
  event.preventDefault()
  if (!api || typeof api.setApiKeys !== 'function') return
  const note = (message) => {
    retroNote.textContent = message
    retroNote.hidden = false
  }
  try {
    const keys = (await api.apiKeys()) || {}
    const result = await api.setApiKeys({
      ...keys,
      retroachievements: { username: apiRetroUsername.value.trim(), key: apiRetroKey.value.trim() },
    })
    note(result && result.ok ? 'Saved.' : (result && result.error) || 'Those keys could not be saved.')
  } catch {
    note('Those keys could not be saved.')
  }
})

// Parental controls are read from the main process whenever the pane opens: it says whether the
// controls are on and whether a PIN is set, never what the PIN is. The switch always shows what is
// saved rather than what was clicked, so a wrong PIN leaves the controls where they were.
let parentalSaved = { pinSet: false, hidden: false }

async function refreshParental() {
  if (!api || typeof api.parental !== 'function') return
  try {
    const state = await api.parental()
    parentalSaved = {
      pinSet: Boolean(state && state.pinSet),
      hidden: Boolean(state && state.hidden),
      unlocked: Boolean(state && state.unlocked),
    }
  } catch {
    parentalSaved = { pinSet: false, hidden: false, unlocked: false }
  }
  renderParental()
}

// The two lists the gate sorts — the sites on Entertainment and the games on Games — read again for
// the gate as it is now. `open` is that state, written down so the next pass of the gate knows which
// state the lists it holds were built under.
async function reloadGatedLists(open) {
  await loadSites()
  await loadGames()
  loadMyGames()
  listsGate = Boolean(open)
}

// The Games tab's Adult chip follows the saved state, not the click: it is there only while a PIN is
// set and the switch off, and a chip that is gone cannot leave its tiles on screen.
async function refreshParentalGate() {
  if (!api || typeof api.parental !== 'function') return
  let state = null
  try {
    state = await api.parental()
  } catch {
    state = null
  }
  xratedVisible = Boolean(state && state.pinSet && !state.hidden)
  // Thirty minutes of access, entered at the chip. A PIN that is set is not the same as a shelf that is
  // open: the chip can be on the strip while the tiles behind it stay away.
  xratedUnlocked = Boolean(xratedVisible && state && state.unlocked)
  // The lists are what the gate opens and closes, so a gate that changed anywhere — the PIN card
  // here, a save in Settings, another window, the session running out while the launcher was away —
  // reads them again before the shelf it changed is drawn. Without this the first unlock handed to
  // the launcher by the main process left the Adult shelf standing over the locked list: the tab
  // was open and its tiles were not.
  if (xratedUnlocked !== listsGate) await reloadGatedLists(xratedUnlocked)
  // The Adult chip is the launcher's way in: it stands on its strip only while a PIN is set, and
  // the tiles behind it only while the shelf is unlocked.
  if (xratedChip) xratedChip.hidden = !xratedVisible
  if (!xratedVisible || !xratedUnlocked) {
    if (gameFilter === 'xrated') {
      gameFilter = 'store'
      for (const chip of gameFilterButtons) chip.setAttribute('aria-pressed', String(chip.dataset.filter === gameFilter))
      syncAddLabel()
      if (tab === 'gaming') applyFilter()
    }
  }
  // The Hubs strip's Adult chip follows the gate the same way, and so does the add form's
  // section list.
  if (webXratedChip) webXratedChip.hidden = !xratedVisible
  siteXratedOption.hidden = !xratedVisible
  siteXratedOption.disabled = !xratedVisible
  editXratedOption.hidden = !xratedVisible
  editXratedOption.disabled = !xratedVisible
  if ((!xratedVisible || !xratedUnlocked) && webFilter === 'xrated') {
    webFilter = 'video'
    for (const chip of webKindButtons) chip.setAttribute('aria-pressed', String(chip.dataset.kind === webFilter))
    if (tab === 'web') applyFilter()
  }
  // The Adult chip comes and goes with the PIN, so the pane's rows are read again.
  renderMenu()
  if (settingsVisible && section === 'credentials') renderParental()
}

function renderParental() {
  // The switch is the section being shown, not the controls being on: on puts it on the Games tab,
  // off keeps it away. Read the other way round it looked like the switch that enables the PIN, and
  // turning it on was what took the section off the tab.
  parentalEnabled.checked = !parentalSaved.hidden
  parentalPin.value = ''
  parentalNewPin.value = ''
  // A new PIN and a removal only mean something once a PIN is in use.
  parentalNewPin.hidden = !parentalSaved.pinSet
  parentalNewPinEntry.hidden = !parentalSaved.pinSet
  parentalRemove.hidden = !parentalSaved.pinSet
  renderPinRow(parentalPinEntry, parentalPin, parentalPinDots, parentalSaved.pinSet ? 'Press A to enter the PIN' : 'Press A to choose a PIN')
  renderPinRow(parentalNewPinEntry, parentalNewPin, parentalNewPinDots, 'Press A to enter a new PIN')
  parentalStatus.textContent = !parentalSaved.pinSet
    ? 'No PIN'
    : parentalSaved.hidden
      ? 'Hidden'
      : parentalSaved.unlocked
        ? 'Shown — unlocked'
        : 'Shown — locked'
  parentalStatus.classList.toggle('online', parentalSaved.pinSet && !parentalSaved.hidden && parentalSaved.unlocked)
  parentalNote.hidden = false
  parentalNote.textContent = !parentalSaved.pinSet
    ? 'Choose a PIN to bring the Adult section to the Games tab. Without one it never appears.'
    : parentalSaved.hidden
      ? 'Enter the PIN to change any of this. The section stays off the Games tab while this switch is off.'
      : 'Enter the PIN to change any of this, or a new one below to change the PIN.'
  parentalSave.textContent = parentalSaved.pinSet ? 'Save' : 'Set PIN'
  parentalSave.disabled = false
  parentalRemove.disabled = false
}

// Saving the pane and removing the PIN are the same trip: the main process checks the PIN, and the
// pane shows what came back rather than what was clicked.
async function applyParental(input) {
  if (!api || typeof api.setParental !== 'function' || parentalSave.disabled) return
  parentalSave.disabled = true
  parentalRemove.disabled = true
  let result
  try {
    result = await api.setParental(input)
  } catch {
    result = { ok: false, error: 'That PIN could not be saved.' }
  }
  if (!result || result.ok === false) {
    // A wrong PIN changed nothing, so the switch goes back to the state that is actually saved.
    parentalEnabled.checked = !parentalSaved.hidden
    parentalSave.disabled = false
    parentalRemove.disabled = false
    parentalNote.textContent = (result && result.error) || 'That PIN could not be saved.'
    parentalPin.value = ''
    renderPinRow(parentalPinEntry, parentalPin, parentalPinDots, parentalSaved.pinSet ? 'Press A to enter the PIN' : 'Press A to choose a PIN')
    return
  }
  parentalSaved = { pinSet: false, hidden: false, ...(result.state || {}) }
  renderParental()
  parentalNote.textContent = !parentalSaved.pinSet
    ? 'Removed. The Adult chip is away from the tabs.'
    : parentalSaved.hidden
      ? 'Saved. The Adult chip is off the tabs while this switch is off.'
      : 'Saved. The Adult chip is on the Games and Hubs tabs.'
  // The stores and the Adult sites are filtered where those lists are built, so both are read
  // again, and the chips follow the saved state as it is now.
  loadGames()
  loadSites()
  refreshParentalGate()
}

// The one PIN prompt, used by the Adult chips and by kiosk mode. `mode: 'check'` checks the digits
// without opening the shelf; the default opens the shelf and reloads the games, because
// the adult entries were left out of the list while it was locked.
function askPin({ title = 'Enter PIN', note = '', mode = 'unlock' }) {
  if (!pinDialog) return Promise.resolve(false)
  if (pinResolve) {
    pinInput.focus()
    return Promise.resolve(false)
  }
  pinTitle.textContent = title
  pinNote.textContent = note
  pinNote.hidden = !note
  pinError.hidden = true
  pinError.textContent = ''
  pinInput.value = ''
  pinInput.dataset.mode = mode
  pinDialog.hidden = false
  pinInput.focus()
  // A drop-down that asked for this card is still open for a moment after its change, and it takes
  // the keyboard back when it closes, so the field asks for it again once that has gone instead of
  // leaving the digits to type into the select.
  const takeFocus = () => {
    if (!pinDialog.hidden) pinInput.focus()
  }
  requestAnimationFrame(takeFocus)
  setTimeout(takeFocus, 160)
  // The card takes the d-pad from the grid behind it, so A and B reach the prompt rather than a
  // tile: without this the controller had no way into a PIN asked for at the chip.
  if (api && typeof api.setPinVisible === 'function') api.setPinVisible(true)
  return new Promise((resolve) => {
    pinResolve = resolve
  })
}

function closePin(result) {
  if (!pinDialog) return
  pinDialog.hidden = true
  if (api && typeof api.setPinVisible === 'function') api.setPinVisible(false)
  pinInput.value = ''
  pinError.hidden = true
  pinBusy = false
  const resolve = pinResolve
  pinResolve = null
  if (resolve) resolve(Boolean(result))
}

async function submitPin() {
  if (pinBusy || !api) return
  const pin = pinInput.value.trim()
  if (!pin) {
    pinError.textContent = 'Enter the PIN.'
    pinError.hidden = false
    return
  }
  const mode = pinInput.dataset.mode === 'check' ? 'check' : 'unlock'
  pinBusy = true
  pinError.hidden = true
  let result
  try {
    result = mode === 'check' ? await api.checkParental(pin) : await api.unlockParental(pin)
  } catch {
    result = { ok: false, error: 'That PIN could not be checked.' }
  }
  pinBusy = false
  if (!result || result.ok === false) {
    pinError.textContent = (result && result.error) || 'That PIN is not right.'
    pinError.hidden = false
    pinInput.select()
    return
  }
  if (mode === 'unlock') {
    // The adult entries were left out of both lists while the gate was shut — the games, and on the
    // Entertainment tab the sites as well. Both are read again before the prompt closes, so the chip
    // that asked finds a grid with tiles in it rather than one that fills in a moment later.
    await reloadGatedLists(true)
  }
  closePin(true)
  await refreshParentalGate()
  if (mode === 'unlock') {
    if (settingsVisible && section === 'family') refreshParental()
    // Every tab can be the one behind the prompt — Adult above all, whose whole shelf the gate is —
    // so the grid under it is drawn again whichever tab that was.
    applyFilter()
  }
}

pinForm.addEventListener('submit', (event) => {
  event.preventDefault()
  submitPin()
})
pinCancel.addEventListener('click', () => closePin(false))
pinDialog.addEventListener('click', (event) => {
  if (event.target === pinDialog) closePin(false)
})
pinDialog.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    event.preventDefault()
    closePin(false)
  }
})
pinInput.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') {
    event.preventDefault()
    submitPin()
  }
})

// A press on a PIN row opens the digits pad, which types into the row's own field. The dots follow
// every digit the pad sends, so the row is the whole of what the PIN shows.
parentalPinEntry.addEventListener('click', () => focusPinPad(parentalPinEntry, parentalPin))
parentalNewPinEntry.addEventListener('click', () => focusPinPad(parentalNewPinEntry, parentalNewPin))
// A presses Enter on the pad, which saves the pane: the row has no button of its own for the pad to
// reach, and the same Enter submits the PIN card.
for (const field of [parentalPin, parentalNewPin]) {
  field.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return
    event.preventDefault()
    parentalSave.click()
  })
}
parentalPin.addEventListener('blur', () => parentalPinEntry.classList.remove('active'))
parentalNewPin.addEventListener('blur', () => parentalNewPinEntry.classList.remove('active'))
parentalPin.addEventListener('input', () =>
  renderPinRow(parentalPinEntry, parentalPin, parentalPinDots, parentalSaved.pinSet ? 'Press A to enter the PIN' : 'Press A to choose a PIN'),
)
parentalNewPin.addEventListener('input', () =>
  renderPinRow(parentalNewPinEntry, parentalNewPin, parentalNewPinDots, 'Press A to enter a new PIN'),
)

parentalSave.addEventListener('click', () =>
  applyParental({
    hidden: !parentalEnabled.checked,
    pin: parentalPin.value.trim(),
    newPin: parentalNewPin.value.trim(),
  }),
)

parentalRemove.addEventListener('click', () =>
  applyParental({ remove: true, pin: parentalPin.value.trim() }),
)

for (const tab of settingsTabs) {
  tab.addEventListener('click', () => selectSettingsSection(tab.dataset.section))
}

gamingRomsChange.addEventListener('click', () => changeGamingPath('roms'))
gamingEmulatorsChange.addEventListener('click', () => changeGamingPath('emulators'))
gamingPoolAdd.addEventListener('click', () => changeGamingPath('pool'))
backdropDim.addEventListener('input', () => savePrefsSoon({ dim: Number(backdropDim.value) / 100 }))
backdropBlur.addEventListener('input', () => savePrefsSoon({ backdropBlur: Number(backdropBlur.value) }))

backdropImageBrowse.addEventListener('click', async () => {
  if (!api || typeof api.pickBackdrop !== 'function') return
  const result = await api.pickBackdrop()
  if (result && result.ok) {
    await savePrefs({ backdropImage: result.dataUrl, backdropImageName: result.name || '' })
  } else if (result && result.error) {
    backdropImageName.textContent = result.error
  }
})

backdropImageClear.addEventListener('click', () => {
  savePrefs({ backdropImage: '', backdropImageName: '' })
})

uiFontSelect.addEventListener('change', () => savePrefs({ uiFont: uiFontSelect.value }))

// The launcher tab a menu kind draws: Games hands over to the library while its Titles category is
// the one pressed, the way the Games row's Titles chip opens that shelf.
function kindTab(kind) {
  if (kind === 'shopping') return 'shop'
  if (kind === 'gaming') return tab === 'emulation' ? 'emulation' : 'gaming'
  return kind
}

// The menu's first screen: a kind opens its panes, and the two selects that follow switch the kind
// and the category without going back.
for (const button of menuStartEl.querySelectorAll('.menu-kind')) {
  button.addEventListener('click', () => {
    const kind = button.dataset.kind
    if (adultChipPressed()) lockAdultShelf()
    tab = kindTab(kind)
    menuKind = kind
    // A kind opens on its first chip, never on Adult: that shelf is for a press of its own.
    leaveAdultShelf()
    applyFilter()
  })
}

// Back goes from the panes to the first screen of kinds, with the kind it left still selected.
menuBack.addEventListener('click', () => {
  menuKind = ''
  renderMenu()
})

menuKindSelect.addEventListener('change', () => {
  const kind = menuKindSelect.value
  if (adultChipPressed()) lockAdultShelf()
  tab = kindTab(kind)
  menuKind = kind
  leaveAdultShelf()
  applyFilter()
})

menuCategorySelect.addEventListener('change', () => {
  setMenuFilter(menuKind, menuCategorySelect.value)
  applyFilter()
})

menuSortSelect.addEventListener('change', () => {
  setMenuSort(menuKind, menuSortSelect.value)
  applyFilter()
})


startImageBrowse.addEventListener('click', async () => {
  if (!api || typeof api.pickStartIcon !== 'function') return
  const result = await api.pickStartIcon()
  if (result && result.ok) {
    await savePrefs({ startIconImage: result.dataUrl, startIconImageName: result.name || '' })
  } else if (result && result.error) {
    startImageName.textContent = result.error
  }
})

startImageClear.addEventListener('click', () => {
  savePrefs({ startIconImage: '', startIconImageName: '' })
})

wifiScan.addEventListener('click', () => scanNetworks())
wifiDisconnect.addEventListener('click', () => disconnectNetwork())
wifiRadio.addEventListener('change', () => toggleWifiRadio())
wifiPasswordCancel.addEventListener('click', () => closeWifiPassword())
wifiPasswordConnect.addEventListener('click', () => {
  if (pendingWifi) connectNetwork(pendingWifi, wifiPasswordInput.value)
})
wifiPasswordInput.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && pendingWifi) {
    event.preventDefault()
    connectNetwork(pendingWifi, wifiPasswordInput.value)
  }
})
bluetoothScan.addEventListener('click', () => discoverBluetooth())
bluetoothRadio.addEventListener('change', () => toggleBluetoothRadio())
audioOutputVolume.addEventListener('input', () => setAudioVolumeSoon(0, audioOutputVolume.value))
audioInputVolume.addEventListener('input', () => setAudioVolumeSoon(1, audioInputVolume.value))
audioOutputMute.addEventListener('click', () => toggleAudioMute(0))
audioInputMute.addEventListener('click', () => toggleAudioMute(1))

for (const [input, index] of [
  [ledRed, 0],
  [ledGreen, 1],
  [ledBlue, 2],
]) {
  if (!input) continue
  input.addEventListener('input', () => {
    const parts = rgbParts(leds.colour) || rgbParts(DEFAULT_LEDS.colour)
    parts[index] = Number(input.value)
    setLedColour(rgbHex(parts))
  })
}

ledReset.addEventListener('click', async () => {
  leds = { ...DEFAULT_LEDS }
  renderLeds()
  await applyLeds()
})

// Only the Adult kind is split further, so its type select is only on screen for that kind — in the
// add form when Adult is picked, and in the edit form when the site being edited is already one.
function syncTypeSelects() {
  siteType.hidden = siteKind.value !== 'xrated'
  editSiteType.hidden = editKindRow.hidden || editSiteKind.value !== 'xrated'
}

siteKind.addEventListener('change', syncTypeSelects)
editSiteKind.addEventListener('change', syncTypeSelects)

siteForm.addEventListener('submit', async (event) => {
  event.preventDefault()
  if (!api) return
  // A website is added to the section its form shows; a web game has no section of its own.
  const input =
    tab === 'gaming'
      ? { url: siteUrl.value, name: siteName.value }
      : {
          url: siteUrl.value,
          name: siteName.value,
          kind: siteKind.value,
          type: siteKind.value === 'xrated' ? siteType.value || 'other' : '',
        }
  const result = tab === 'gaming' ? await api.addWebGame(input) : await api.addSite(input)
  if (result && result.ok) {
    siteUrl.value = ''
    siteName.value = ''
    closeAddMenu()
    if (tab === 'gaming') setMyGames(result)
    else {
      // Land on the tab the new site belongs to, so a site added to Adult is in front of the person
      // who added it instead of behind another tab.
      if (siteKind.value === 'xrated' && webFilter === 'xrated') webSort = siteType.value || 'other'
      else if (siteKind.value === webFilter && sortTable(webFilter).length) webSort = sortOf({ kind: webFilter, type: '' })
      setSites(result)
    }
    input.focus()
  } else if (result && result.error) {
    showAddError(result.error)
  }
})

appBack.addEventListener('click', resetAppMenu)
addProgramKind.addEventListener('click', () => showAppPanel('program'))
addWebappKind.addEventListener('click', () => showAppPanel('web'))

// A web application is a site from the Applications tab: same store, its own section.
webappForm.addEventListener('submit', async (event) => {
  event.preventDefault()
  if (!api) return
  const category = webappCategorySelect.value || webAppsCategory
  const result = await api.addSite({
    url: webappUrl.value,
    name: webappName.value,
    section: 'apps',
    category,
  })
  if (result && result.ok) {
    webappUrl.value = ''
    webappName.value = ''
    // The new web application is already in the category that was picked, so show that one.
    webAppsCategory = category
    closeAddMenu()
    setSites(result)
    input.focus()
  } else if (result && result.error) {
    showWebAppError(result.error)
  }
})

// The two pickers behind the Games tab's +. A cancelled dialog comes back as null, which is not an
// error: the menu simply stays where it was. A game carries no genre of its own: the Titles shelf
// files every game by the platform it runs on, so the picker asks for the file and nothing else.
async function addPcGameNow() {
  if (!api) return
  gameError.hidden = true
  const adult = tab === 'gaming' && gameFilter === 'xrated'
  const chosen = 'other'
  // A game added under the Adult chip belongs to that section, wherever its file lives.
  const result = await api.addPcGame('', { adult, category: chosen })
  if (!result) return
  if (!result.ok) {
    gameError.textContent = result.error || 'That game could not be added.'
    gameError.hidden = false
    addMenu.hidden = false
    return
  }
  setMyGames(result)
  closeAddMenu()
  input.focus()
}

addPcGame.addEventListener('click', () => {
  if (tab === 'gaming' && gameFilter === 'xrated') addPcGameNow()
  else showGamePcForm()
})

gamePcForm.addEventListener('submit', async (event) => {
  event.preventDefault()
  await addPcGameNow()
})

addWebKind.addEventListener('click', showGameWebForm)
gameBack.addEventListener('click', resetGameMenu)

gameWebForm.addEventListener('submit', async (event) => {
  event.preventDefault()
  if (!api) return
  gameError.hidden = true
  const result = await api.addWebGame({ url: gameWebUrl.value, name: gameWebName.value, category: 'other' })
  if (!result) return
  if (!result.ok) {
    gameError.textContent = result.error || 'That web game could not be added.'
    gameError.hidden = false
    return
  }
  setMyGames(result)
  closeAddMenu()
  input.focus()
})

// The manual scrape works the way GridShell's cover window does: a title, a list of candidates with
// their thumbs, and one pick that is kept for this game alone.
function renderScrapeCandidates(candidates) {
  scrapeResults.textContent = ''
  for (const candidate of candidates) {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'scrape-candidate'

    const thumb = document.createElement('span')
    thumb.className = 'scrape-thumb'
    if (candidate.image) {
      const image = document.createElement('img')
      image.src = candidate.image
      image.alt = ''
      image.loading = 'lazy'
      thumb.append(image)
    }
    const label = document.createElement('span')
    label.className = 'scrape-label'
    label.textContent = candidate.year ? `${candidate.title} (${candidate.year})` : candidate.title

    button.append(thumb, label)
    button.addEventListener('click', () => applyScrapedArt(candidate))
    scrapeResults.append(button)
  }
  if (candidates.length === 0) {
    scrapeNote.textContent = 'No covers found. Try another title.'
    scrapeNote.hidden = false
  }
}

async function runScrape() {
  if (!api || !editing || editing.kind !== 'game') return
  scrapeResults.textContent = ''
  scrapeNote.textContent = 'Searching…'
  scrapeNote.hidden = false
  try {
    const result = await api.scrapeGame(editing.id, scrapeQuery.value)
    if (!result || !result.ok) {
      scrapeNote.textContent = (result && result.error) || 'That search failed.'
      return
    }
    scrapeNote.hidden = true
    renderScrapeCandidates(Array.isArray(result.candidates) ? result.candidates : [])
  } catch {
    scrapeNote.textContent = 'That search failed.'
  }
}

async function applyScrapedArt(candidate) {
  if (!api || !editing || editing.kind !== 'game') return
  scrapeNote.textContent = 'Saving…'
  scrapeNote.hidden = false
  try {
    const result = await api.applyGameArt(editing.id, candidate)
    if (!result || !result.ok) {
      scrapeNote.textContent = (result && result.error) || 'That cover could not be saved.'
      return
    }
    // The pick is the end of it, the way the cover window closes on a choice.
    setMyGames(result)
    scrapeNote.hidden = true
    closeAddMenu()
    input.focus()
  } catch {
    scrapeNote.textContent = 'That cover could not be saved.'
  }
}

artNoteButton.addEventListener('click', async () => {
  if (!api || artLookupRunning) return
  artLookupRunning = true
  renderArtNote()
  try {
    const result = await api.refreshMissingGameArt()
    if (result && result.entries) setMyGames(result)
    if (result && result.found === 0) showGamesNote('No box art found for the games still missing it.')
  } catch {
    showGamesNote('That lookup failed.')
  } finally {
    artLookupRunning = false
    renderArtNote()
  }
})

editArtLookup.addEventListener('click', async () => {
  if (!api || !editing || editing.kind !== 'game') return
  const label = editArtLookup.textContent
  editArtLookup.disabled = true
  editArtLookup.textContent = 'Looking…'
  try {
    const result = await api.refreshGameArt(editing.id)
    if (!result || !result.ok) {
      showEditError((result && result.error) || 'That lookup failed.')
      return
    }
    setMyGames(result)
    closeAddMenu()
    input.focus()
  } catch {
    showEditError('That lookup failed.')
  } finally {
    editArtLookup.disabled = false
    editArtLookup.textContent = label
  }
})

editScrape.addEventListener('click', () => {
  if (!editing || editing.kind !== 'game') return
  scrapePanel.hidden = false
  scrapeQuery.value = editName.value.trim() || editing.item.name
  runScrape()
})

scrapeSearch.addEventListener('click', runScrape)

scrapeQuery.addEventListener('keydown', (event) => {
  if (event.key !== 'Enter') return
  event.preventDefault()
  runScrape()
})

input.addEventListener('input', applyFilter)

input.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return
  event.preventDefault()
  // First Escape drops the filter (or an open panel), a second one puts the launcher away.
  if (!addMenu.hidden) {
    closeAddMenu()
  } else if (webSortsOpen) {
    setWebSorts(false)
  } else if (input.value) {
    input.value = ''
    applyFilter()
  } else if (searchOpen) {
    closeSearch()
  } else if (api && api.hide) {
    api.hide()
  }
})

powerButton.addEventListener('click', (event) => {
  event.stopPropagation()
  powerMenu.hidden = !powerMenu.hidden
})

document.addEventListener('click', (event) => {
  if (!powerMenu.hidden && !powerMenu.contains(event.target) && !powerButton.contains(event.target)) {
    powerMenu.hidden = true
  }
  if (!addMenu.hidden && !addMenu.contains(event.target) && !addButton.contains(event.target)) {
    closeAddMenu()
  }
  if (webSortsOpen && webCategoryEl && !webCategoryEl.contains(event.target)) {
    setWebSorts(false)
  }
})

// Typing should reach the search box as soon as the launcher has focus, unless the settings
// sheet is the thing being used.
window.addEventListener('focus', () => {
  // The PIN card is a real modal: the search box behind it must not take focus back.
  if (!settingsVisible && (!pinDialog || pinDialog.hidden)) input.focus()
})

for (const button of gameFilterButtons) {
  button.addEventListener('click', async () => {
    const wanted = button.dataset.filter || 'store'
    // Titles is a section rather than a filter of the Games grid: its chip opens the list.
    if (wanted === 'titles') {
      switchTab('emulation')
      return
    }
    if (wanted === 'xrated') {
      if (!xratedVisible) return
      if (!xratedUnlocked) {
        const ok = await askPin({
          title: 'Unlock Adult',
          note: 'Enter the parental PIN — Confirm opens the keypad. The shelf then opens and instantly locks itself upon unfocus.',
        })
        if (!ok) return
      }
    }
    const wasAdult = gameFilter === 'xrated'
    gameFilter = wanted
    for (const chip of gameFilterButtons) chip.setAttribute('aria-pressed', String(chip === button))
    // A note outlives its chip otherwise: the + on the new chip reports in the same place.
    showGamesNote('')
    syncAddLabel()
    // The shelf chips are the Games row's own: one pressed while the library is drawn goes back to
    // the Games grid it belongs to.
    if (tab === 'emulation') switchTab('gaming')
    else applyFilter()
    // Moving off the Adult chip locks the shelf it opened.
    if (wasAdult && wanted !== 'xrated') lockAdultShelf()
  })
}

// The Applications chips, the same way: Native is the programs and Web is the web applications.
for (const button of appsKindButtons) {
  button.addEventListener('click', () => {
    appsFilter = button.dataset.apps || 'native'
    for (const chip of appsKindButtons) chip.setAttribute('aria-pressed', String(chip === button))
    // A form opened for one kind does not stay open for the other.
    closeAddMenu()
    syncAddLabel()
    applyFilter()
  })
}

// The Entertainment chips work the same way: one is always pressed, and it is what the grid holds.
for (const button of webKindButtons) {
  button.addEventListener('click', async () => {
    const wanted = button.dataset.kind || 'video'
    if (wanted === 'xrated') {
      if (!xratedVisible) return
      if (!xratedUnlocked) {
        const ok = await askPin({
          title: 'Unlock Adult',
          note: 'Enter the parental PIN — Confirm opens the keypad. The shelf then opens and instantly locks itself upon unfocus.',
        })
        if (!ok) return
      }
    }
    const wasAdult = webFilter === 'xrated'
    webFilter = wanted
    // Pressing a chip starts at its first sort rather than remembering the last one: a filter nobody
    // can see themselves setting is a filter that hides tiles for no visible reason. The list's own
    // highlight is set to it too, or it would keep pointing at the sort from before.
    if (sortTable(webFilter).length) {
      webSort = firstWebSort()
      for (const sort of webSortButtons) {
        sort.setAttribute('aria-selected', String(sort.dataset.type === webSort))
      }
    }
    for (const chip of webKindButtons) chip.setAttribute('aria-pressed', String(chip === button))
    applyFilter()
    // Moving off the Adult chip locks the shelf it opened.
    if (wasAdult && wanted !== 'xrated') lockAdultShelf()
  })
}

if (webCategoryButton) {
  webCategoryButton.addEventListener('click', () => setWebSorts(!webSortsOpen))
}

tabApps.addEventListener('click', () => switchTab('apps'))
tabExtensions.addEventListener('click', () => switchTab('extensions'))
tabMedia.addEventListener('click', () => switchTab('media'))
tabWeb.addEventListener('click', () => switchTab('web'))
tabGaming.addEventListener('click', () => switchTab('gaming'))
// The Emulation level reads the library on its first open; later opens use what it read.
tabEmulation.addEventListener('click', () => switchTab('emulation'))
tabShop.addEventListener('click', () => {
  switchTab('shop')
})

// A controller's shoulders step along the same strip, left to right as the tabs are drawn:
// Applications, Extensions, Games, Hubs, Media and Shopping, wrapping at either end. L1 arrives as
// 'left', R1 as 'right'. The library is not in this list: it is a shelf of Games, opened by its chip.
const TAB_ORDER = ['apps', 'extensions', 'gaming', 'web', 'media', 'shop']
// The console's own row, left to right: the sections it draws. Extensions stands beside Media there,
// so a shoulder press past Media lands on the user's own programs and a press back from Games wraps
// onto them.
const CONSOLE_TAB_ORDER = ['gaming', 'web', 'media', 'extensions']
function stepTab(step) {
  // The settings and disc sheets cover the tabs, so a shoulder press there belongs to whatever they have open.
  if (settingsVisible || discVisible) return
  // Adult joins the strip while the PIN is set; stepping onto it asks the PIN like a click does. The
  // sections the console view leaves off its tab row are stepped over there.
  const order = consoleView() ? CONSOLE_TAB_ORDER : TAB_ORDER
  if (!order.length) return
  // The Titles shelf belongs to Games, so the strip counts it as standing where Games stands: a press
  // forward lands on the next section and a press back on the one before it.
  const index = order.indexOf(tab === 'emulation' ? 'gaming' : tab)
  if (index < 0) return
  const next = order[(index + step + order.length) % order.length]
  switchTab(next)
}
if (api && typeof api.onTabStep === 'function') {
  api.onTabStep((direction) => stepTab(direction === 'left' ? -1 : 1))
}

// A controller's triggers step along the kind chips under the tabs: Stores, Standalone, Adult and
// Web in Games, and the row the current tab shows. The strips down the left are left to the
// pointer: the triggers only move along the pills at the top. Whatever is chosen is clicked rather
// than set here, so the filter, its note and the + label all go through the one path a click takes.
// L2 arrives as 'left', R2 as 'right', and a hidden chip is stepped over rather than selected.
const KIND_ROWS = {
  apps: appsKindButtons,
  gaming: gameFilterButtons,
  // The Titles shelf is drawn beside the Games row, and its chip stands in that row: the triggers
  // step out of it onto Stores or Web, the same as any other shelf.
  emulation: gameFilterButtons,
  web: webKindButtons,
  shop: shopChipButtons,
}
// The triggers move along the pills at the top only. The library's platforms are a carousel down
// the left, reached with the pointer, so the Emulation section has no row for them.
function kindChips() {
  return KIND_ROWS[tab] || []
}
function stepKind(step) {
  if (settingsVisible || discVisible) return
  const chips = kindChips().filter((chip) => !chip.hidden)
  if (!chips.length) return
  const pressed = chips.findIndex((chip) => chip.getAttribute('aria-pressed') === 'true')
  const index = pressed < 0 ? 0 : (pressed + step + chips.length) % chips.length
  chips[index].click()
}
// The details column follows the game the pointer rests on or the pad stands on. Both move the focus,
// so one pass over the two events covers them.
for (const shelf of [defaultGridEl, gridEl]) {
  if (!shelf) continue
  const showDetails = (event) => {
    if (!detailsAllowed()) return
    const tile = event.target && event.target.closest ? event.target.closest('.tile') : null
    if (tile && shelf.contains(tile)) renderDetails(tile)
  }
  shelf.addEventListener('mouseover', showDetails)
  shelf.addEventListener('focusin', showDetails)
}

// A library row's name keeps its size, so a name longer than the row runs on past its edge: the row
// that is lit scrolls it sideways, a little slower than reading speed, and puts it back when the
// pointer or the pad leaves.
let slidingName = null
let slideFrame = 0

function slideName(name, on) {
  if (!name) return
  if (!on) {
    if (slidingName !== name) return
    slidingName = null
    if (slideFrame) cancelAnimationFrame(slideFrame)
    slideFrame = 0
    name.scrollLeft = 0
    return
  }
  if (slidingName === name) return
  if (slidingName) slidingName.scrollLeft = 0
  if (slideFrame) cancelAnimationFrame(slideFrame)
  slideFrame = 0
  slidingName = name
  const room = name.scrollWidth - name.clientWidth
  if (room <= 0) return
  // The row is read for a moment before the slide starts, and the slide keeps a steady pace, so a
  // long title is read while it moves rather than raced past.
  const started = performance.now()
  const wait = 350
  const span = Math.max(1200, (room / 48) * 1000)
  const step = (now) => {
    if (slidingName !== name) return
    const at = now - started - wait
    if (at > 0) name.scrollLeft = room * Math.min(1, at / span)
    if (at < span) slideFrame = requestAnimationFrame(step)
  }
  slideFrame = requestAnimationFrame(step)
}

function rowOf(target) {
  if (!document.body.classList.contains('has-emulation-platforms')) return null
  return target && target.closest ? target.closest('.grid .tile, .menu-entries .tile') : null
}

function rowNameOf(target) {
  const row = rowOf(target)
  return row ? row.querySelector('.tile-name') : null
}

// A move from one part of a row to another is still the same row: the slide carries on until the
// pointer leaves the row itself, so a pass over the name and then the pads does not start it again.
function sameRow(event, row) {
  const from = event.relatedTarget && event.relatedTarget.closest ? event.relatedTarget : null
  return Boolean(from) && rowOf(from) === row
}

// The shelves the names slide on: the launcher's own grids, and the Desktop pane's list of rows.
for (const shelf of [defaultGridEl, gridEl, menuEntriesEl]) {
  if (!shelf) continue
  shelf.addEventListener('mouseover', (event) => {
    const row = rowOf(event.target)
    if (!row || sameRow(event, row)) return
    slideName(rowNameOf(event.target), true)
  })
  shelf.addEventListener('mouseout', (event) => {
    const row = rowOf(event.target)
    if (!row || sameRow(event, row)) return
    slideName(rowNameOf(event.target), false)
  })
  shelf.addEventListener('focusin', (event) => slideName(rowNameOf(event.target), true))
  shelf.addEventListener('focusout', (event) => slideName(rowNameOf(event.target), false))
}

// The field with the focus decides which pad the on-screen keyboard opens: a PIN box, or any field
// that takes digits only, asks for the digits pad, and every other field asks for the full grid, so
// the next field never inherits the pad. L3 and the keyboard shortcut both follow this.
function asksForDigitsPad(node) {
  return Boolean(node && node.tagName === 'INPUT' && node.inputMode === 'numeric')
}

if (api && typeof api.askKeyboardPad === 'function') {
  document.addEventListener('focusin', (event) => {
    api.askKeyboardPad(asksForDigitsPad(event.target) ? 'pin' : 'text')
  })
  // A field that loses the focus leaves the full grid behind it, so L3 on the next press opens
  // nothing narrower than it should.
  document.addEventListener('focusout', () => api.askKeyboardPad('text'))
}

// The on-screen keyboard brings the global search up. Closing the keyboard leaves the search where
// it is — the results are still there to read, or to walk on the pad — and Escape, or the launcher
// going away, is what puts it away.
if (api && typeof api.onKeyboard === 'function') {
  api.onKeyboard((open) => {
    if (open) openSearch()
  })
}

// --- Arrow keys walk the launcher ---------------------------------------------------------------
//
// The pointer and the pad are not the only ways across a shelf. The arrow keys move the highlight to
// the control beside the one it is on, the way the eye reads the screen, and Enter presses the
// control it stands on. In the console view Alt+Left and Alt+Right step to the previous or next top
// level, the same sections the pad's shoulders step through.

const ARROW_STEPS = {
  ArrowUp: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 },
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
}

function navVisible(node) {
  if (!node || node.disabled) return false
  if (node.getAttribute('aria-hidden') === 'true') return false
  if (node.closest('[hidden]')) return false
  const style = getComputedStyle(node)
  if (style.display === 'none' || style.visibility === 'hidden') return false
  const rect = node.getBoundingClientRect()
  return rect.width > 0.5 && rect.height > 0.5
}

// The parts of the page the launcher draws: the header at the foot of the desktop panel and the top
// of the console view, the shelf itself, and NetStar Shell's own dock.
function navRoots() {
  const roots = []
  const header = document.querySelector('.home-header')
  if (header) roots.push(header)
  if (consoleView() || searchOpen) {
    if (homeEl) roots.push(homeEl)
  } else {
    if (menuEl) roots.push(menuEl)
    if (homeEl) roots.push(homeEl)
  }
  if (programsEl) roots.push(programsEl)
  return roots.filter(Boolean)
}

// Every control the arrow keys can stand on. Text fields and drop-downs are left out: the arrows
// keep their usual work there (a caret, a value), and Tab still reaches them.
function navItems() {
  const items = []
  const seen = new Set()
  for (const root of navRoots()) {
    for (const node of root.querySelectorAll('button, a[href]')) {
      if (seen.has(node) || !navVisible(node)) continue
      seen.add(node)
      items.push(node)
    }
  }
  return items
}

// Where the arrows land when nothing on the shelf has the highlight yet. The menu's first screen
// opens on a kind, an open kind on its first entry, and the console view on the first tile of the
// shelf; a search opens on its first result. An empty shelf offers its chips instead.
function navFirst(items) {
  if (consoleView() || searchOpen) {
    const tile = homeEl ? [...homeEl.querySelectorAll('.grid .tile')].find(navVisible) : null
    if (tile) return tile
  } else if (prefs.menuStyle === 'menu') {
    const kind = menuStartEl ? [...menuStartEl.querySelectorAll('.menu-kind')].find(navVisible) : null
    if (kind) return kind
    const entry = menuEntriesEl ? [...menuEntriesEl.querySelectorAll('.tile')].find(navVisible) : null
    if (entry) return entry
    if (menuBack && navVisible(menuBack)) return menuBack
  } else {
    const tile = homeEl ? [...homeEl.querySelectorAll('.grid .tile')].find(navVisible) : null
    if (tile) return tile
  }
  const chip = [...document.querySelectorAll('.home-header .tab, .home-header .game-filter')].find(navVisible)
  if (chip) return chip
  return items[0] || null
}

// The nearest control in the direction of the arrow. A control on the same row or column wins over
// one past the edge, because the gap it leaves beside the current highlight is not counted twice.
function navMove(items, from, key) {
  const step = ARROW_STEPS[key]
  if (!step) return null
  if (!from) return navFirst(items)
  const fromRect = from.getBoundingClientRect()
  const fx = fromRect.left + fromRect.width / 2
  const fy = fromRect.top + fromRect.height / 2
  let best = null
  let bestScore = Infinity
  for (const node of items) {
    if (node === from || from.contains(node) || node.contains(from)) continue
    const rect = node.getBoundingClientRect()
    const x = rect.left + rect.width / 2
    const y = rect.top + rect.height / 2
    const dx = x - fx
    const dy = y - fy
    let primary
    let cross
    if (step.x) {
      primary = dx * step.x
      if (primary <= 2) continue
      const overlap = Math.min(rect.bottom, fromRect.bottom) - Math.max(rect.top, fromRect.top)
      cross = Math.max(0, Math.abs(dy) - (overlap > 0 ? Math.min(overlap, rect.height) * 0.5 : 0))
    } else {
      primary = dy * step.y
      if (primary <= 2) continue
      const overlap = Math.min(rect.right, fromRect.right) - Math.max(rect.left, fromRect.left)
      cross = Math.max(0, Math.abs(dx) - (overlap > 0 ? Math.min(overlap, rect.width) * 0.5 : 0))
    }
    // A control far to the side of the arrow's line is not beside the highlight: the header at the
    // foot of the panel, say, is below a menu row, not to the right of it.
    if (cross > primary * 1.2 + 12) continue
    const score = primary + cross * 2.2
    if (score < bestScore) {
      bestScore = score
      best = node
    }
  }
  return best
}

document.addEventListener('keydown', (event) => {
  if (event.defaultPrevented || event.ctrlKey || event.metaKey) return
  if (settingsVisible || discVisible || !pinDialog.hidden) return
  const key = event.key
  // Alt+Left and Alt+Right step the console view's top levels, as the pad's shoulders do.
  if (event.altKey) {
    if (consoleView() && (key === 'ArrowLeft' || key === 'ArrowRight')) {
      event.preventDefault()
      stepTab(key === 'ArrowRight' ? 1 : -1)
    }
    return
  }
  // Esc steps back in the desktop view: first a search closes, then an open kind returns to the
  // kinds screen, the same as the Back button on the pane.
  if (key === 'Escape') {
    if (prefs.menuStyle !== 'menu') return
    event.preventDefault()
    if (searchOpen) {
      closeSearch()
      return
    }
    if (menuKind) {
      const leftKind = menuKind
      menuBack.click()
      const kind = menuStartEl
        ? [...menuStartEl.querySelectorAll('.menu-kind')].find((button) => button.dataset.kind === leftKind)
        : null
      if (kind) kind.focus({ preventScroll: false })
    }
    return
  }
  const isArrow = Boolean(ARROW_STEPS[key])
  if (!isArrow && key !== 'Enter') return
  const target = event.target
  const typing = target && target.closest ? target.closest('input, textarea, select, [contenteditable="true"]') : null
  // The search box is the one field the arrows leave for the shelf: Down goes into what it found.
  if (typing) {
    if (typing.id !== 'search' || key !== 'ArrowDown') return
    const items = navItems()
    const first = navFirst(items)
    if (first) {
      event.preventDefault()
      first.focus({ preventScroll: false })
    }
    return
  }
  const items = navItems()
  if (!items.length) return
  const active = document.activeElement
  const from = active && items.includes(active) ? active : null
  if (key === 'Enter') {
    if (!from) return
    event.preventDefault()
    const wasKind = from.classList.contains('menu-kind')
    from.click()
    // A kind opens its panes; the highlight moves to the first entry of the shelf it drew.
    if (wasKind) {
      const next = navFirst(navItems())
      if (next) next.focus({ preventScroll: false })
    }
    return
  }
  event.preventDefault()
  const next = navMove(items, from, key)
  if (next && next !== from) next.focus({ preventScroll: false })
})

// A key pressed on the keyboard does the same. The press that brings the well up is the first letter
// of the query, since it opens the field rather than landing in it.
document.addEventListener('keydown', (event) => {
  if (event.defaultPrevented || event.ctrlKey || event.altKey || event.metaKey) return
  if (event.key === ' ' || (event.key !== 'Backspace' && event.key.length !== 1)) return
  if (settingsVisible || discVisible || !pinDialog.hidden) return
  const target = event.target
  if (target && target.closest && target.closest('input, textarea, select')) return
  openSearch()
  input.value = event.key === 'Backspace' ? input.value.slice(0, -1) : input.value + event.key
  applyFilter()
  event.preventDefault()
})

if (api && typeof api.onKindStep === 'function') {
  api.onKindStep((direction) => stepKind(direction === 'left' ? -1 : 1))
}

fillCategorySelects()
buildPowerMenu()
buildPowerActions()
loadPrefs()
  .then(restorePlace)
  .catch(() => {})
loadInfo()
loadLeds()
loadPointer()
loadTriggerEffects()
loadPrograms()
loadSites()
loadGames()
syncAddLabel()
refreshParentalGate()
// The controller slots are read when the launcher opens and then on a slow beat: a battery moves far
// slower than anything else on this screen.
refreshPadBattery()
setInterval(refreshPadBattery, 15000)
document.addEventListener('visibilitychange', refreshPadBattery)
if (api && typeof api.onSites === 'function') api.onSites((payload) => mergeIcons(payload))
// A newer FMHY harvest arrived while the launcher is up: the Hubs shelves are read again from the
// main process, so a site that left the wiki leaves the tab and the sorts follow it.
if (api && typeof api.onSitesReload === 'function') api.onSitesReload(() => loadSites())
if (api && typeof api.onGameIcons === 'function') api.onGameIcons((payload) => mergeGameIcons(payload))
// A cover looked up in the background after a game was added.
if (api && typeof api.onGames === 'function') api.onGames((payload) => setMyGames(payload))
// The pause card picks the view, and it can do that while the launcher is open behind it. The style
// that comes back is the one being drawn, so the page swaps to it instead of waiting to be reloaded.
if (api && typeof api.onPrefs === 'function') {
  api.onPrefs((saved) => {
    if (!saved || !saved.menuStyle || saved.menuStyle === prefs.menuStyle) return
    prefs = { ...prefs, menuStyle: saved.menuStyle }
    applyMenuStyle()
  })
}

let motionFrame = 0
if (api && typeof api.onShown === 'function') {
  api.onShown(() => {
    // Wait for the shown window's first frame, so the parked state is what the transition starts
    // from; then removing it plays NetStar Shell's 320ms slide back in.
    cancelAnimationFrame(motionFrame)
    motionFrame = requestAnimationFrame(() => {
      document.body.classList.remove('booting', 'closing')
      // A pad plugged in while the launcher was away shows its charge on the way back in.
      refreshPadBattery()
      // The gate is read before the landing tab is picked, because the shelf that was open when the
      // launcher was put away has locked itself since; the chip it leaves behind goes with it.
      if (searchOpen) closeSearch()
      refreshParentalGate()
        .catch(() => {})
        .finally(() => {
          // The Adult shelf is left before the landing tab: a launcher left on it must not come back
          // to it, whether the section is shown or locked.
          const leftAdult = leaveAdultShelf()
          switchTab('gaming')
          if (leftAdult) applyFilter()
        })
      // The Start 7 menu's first screen is its five kinds: it comes back there, rather than open in
      // the pane the game was started from.
      if (prefs.menuStyle === 'menu') {
        menuKind = ''
        renderMenu()
      }
      loadInfo()
      loadGames()
    })
  })
}
if (api && typeof api.onClosing === 'function') {
  api.onClosing(() => {
    cancelAnimationFrame(motionFrame)
    document.body.classList.add('closing')
  })
}
if (api && typeof api.onOpenSettings === 'function') {
  api.onOpenSettings((name, origin) => openSettings(SECTIONS[name] ? name : undefined, origin || 'tray'))
}
// Hiding the launcher closes what was open over it, the PIN card among them: a card left standing
// is a question the next open would be asking before anyone pressed anything.
if (api && typeof api.onHidden === 'function') {
  api.onHidden(() => {
    if (pinDialog && !pinDialog.hidden) closePin(false)
    closeSettings()
    closeDisc()
  })
}



// --- Devices: NetStar Remote, the phone app this computer serves on the network --------------------

let linkList = []
let linkInfo = { address: '', port: 0, code: '' }

function showQr(image, source) {
  if (!image) return
  image.hidden = !source
  if (source && image.src !== source) image.src = source
}

function renderLinkInfo() {
  // Bound to this computer alone: the pane says so plainly instead of showing an address and a code
  // a phone has no way to use.
  const localOnly = Boolean(linkInfo.localOnly)
  if (netLocalNote) netLocalNote.hidden = !localOnly
  if (netCopy) netCopy.disabled = localOnly
  if (netAppCopy) netAppCopy.disabled = localOnly
  if (netNewCode) netNewCode.disabled = localOnly
  if (netAddress) netAddress.value = linkInfo.address ? `http://${linkInfo.address}:${linkInfo.port}/` : ''
  // The download address is typed or pasted when the phone's camera cannot scan the code. It points
  // at this computer rather than GitHub, so the phone only needs the network it is already on.
  if (netAppUrl) netAppUrl.value = linkInfo.download || ''
  // The build being handed out, and how fresh the look for a newer one is.
  if (netAppBuild) netAppBuild.textContent = describeAppBuild(linkInfo)
  if (netCode) netCode.textContent = linkInfo.code || '------'
  // One QR downloads the app, the other opens it with the address and the current code, so both are
  // redrawn whenever the address or the code changes.
  showQr(netQr, linkInfo.qr)
  showQr(netAppQr, linkInfo.appQr)
}

// A time in words, near enough: the pane only has to answer "when was it last here".
function linkAgo(iso) {
  const at = Date.parse(String(iso || ''))
  if (!Number.isFinite(at)) return 'just now'
  const seconds = Math.max(0, Math.round((Date.now() - at) / 1000))
  if (seconds < 60) return 'just now'
  const minutes = Math.round(seconds / 60)
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? '' : 's'} ago`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `${hours} hour${hours === 1 ? '' : 's'} ago`
  const days = Math.round(hours / 24)
  return `${days} day${days === 1 ? '' : 's'} ago`
}

// Which build this computer would hand a phone, when it last looked for a newer one, and whether the
// look after that failed — an old check and a failed one are different things to see.
function describeAppBuild(info) {
  const build = info.appBuild ? `Serving Remote ${info.appBuild}` : 'No build of Remote downloaded yet'
  // A successful check rewrites the note without the failure, so anything left here is the last word.
  const parts = []
  if (info.appCheckedAt) parts.push(`last checked for a newer one ${linkAgo(new Date(info.appCheckedAt).toISOString())}`)
  if (info.appCheckFailedAt) {
    parts.push(`the check ${linkAgo(new Date(info.appCheckFailedAt).toISOString())} failed: ${info.appCheckWhy || 'no reason given'}`)
  }
  return `${build} · ${parts.length ? parts.join(', and ') : 'not checked for a newer one yet'}.`
}

/**
 * One line that separates "the phone is not here" from "the phone is here but nothing arrives":
 * when it was last connected, when it last forwarded a notification, and the reason the phone itself
 * gave for not forwarding — a browser page, or notification access it has not been granted.
 */
function describeLinkDevice(device) {
  const presence = device.reachable
    ? 'connected now'
    : device.lastSeen
      ? `last connected ${linkAgo(device.lastSeen)}`
      : 'not connected since it was paired'
  const history = device.lastNotify
    ? `last notification ${linkAgo(device.lastNotify)}`
    : 'no notifications received yet'

  let reason = ''
  if (device.reachable && device.native === false) {
    reason = 'It is the page in a browser, which cannot read notifications — install and open the Remote app once so it can relay them.'
  } else if (device.reachable && device.notifications === false) {
    reason = 'The phone has not allowed notification access, so nothing is being forwarded.'
  } else if (device.reachable && device.native === null) {
    reason = 'It connected without saying whether it is the app or a browser — reopen Remote on the phone so it reports itself.'
  } else if (device.reachable && device.native === true && device.notifications !== true) {
    reason = 'The app is here but did not say whether it may read notifications; open its Phone notifications card on the phone.'
  } else if (!device.reachable) {
    // The socket is the page's, so only the trackpad and the keyboard need it; the app relays
    // notifications on its own and keeps doing so while it is closed.
    reason = 'The page is not connected, so the trackpad and keyboard are unavailable; phone notifications still arrive with the app closed.'
  }

  const sentence = `${presence.charAt(0).toUpperCase()}${presence.slice(1)} · ${history}.`
  return reason ? `${sentence} ${reason}` : sentence
}

// Renaming happens in the row itself. A dialog would cover the list it belongs to, and the name is
// one short word; Enter saves it and Escape gives the old one back.
function startRenameDevice(row, name, device) {
  const input = document.createElement('input')
  input.className = 'link-device-input'
  input.type = 'text'
  input.maxLength = 40
  input.value = device.name || ''
  input.setAttribute('aria-label', 'Name of this phone')
  const save = document.createElement('button')
  save.type = 'button'
  save.className = 'site-secondary'
  save.textContent = 'Save'
  const cancel = document.createElement('button')
  cancel.type = 'button'
  cancel.className = 'site-secondary'
  cancel.textContent = 'Cancel'
  const finish = () => {
    renderLinkInfo()
    renderLinkDevices()
  }
  save.addEventListener('click', async () => {
    const wanted = input.value.trim()
    if (!wanted) {
      input.focus()
      return
    }
    linkInfo = (await api.linkRename(device.id, wanted)) || linkInfo
    linkList = linkInfo.devices || []
    finish()
  })
  cancel.addEventListener('click', finish)
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') save.click()
    if (event.key === 'Escape') finish()
  })
  name.replaceWith(input)
  row.append(save, cancel)
  input.focus()
  input.select()
}

function renderLinkDevices() {
  if (!linkDevices) return
  linkDevices.textContent = ''
  linkNote.textContent = linkList.length
    ? ''
    : 'No phones yet. Open the address above on a phone; it joins this computer by itself.'
  if (linkRemoveAll) linkRemoveAll.hidden = linkList.length === 0
  for (const device of linkList) {
    const row = document.createElement('div')
    row.className = 'link-device'
    const name = document.createElement('span')
    name.className = 'link-device-name'
    name.textContent = device.name
    const state = document.createElement('span')
    state.className = 'link-device-state'
    state.textContent = device.reachable ? 'Connected' : 'Paired, away'
    row.append(name, state)
    const rename = document.createElement('button')
    rename.type = 'button'
    rename.className = 'site-secondary'
    rename.textContent = 'Rename'
    rename.addEventListener('click', () => startRenameDevice(row, name, device))
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'site-secondary'
    button.textContent = 'Forget'
    button.addEventListener('click', async () => {
      linkInfo = (await api.linkRemove(device.id)) || linkInfo
      linkList = linkInfo.devices || []
      renderLinkInfo()
      renderLinkDevices()
    })
    row.append(rename, button)
    const detail = document.createElement('span')
    detail.className = 'link-device-detail'
    detail.textContent = describeLinkDevice(device)
    row.append(detail)
    linkDevices.append(row)
  }
}

async function refreshLinkDevices() {
  if (!api || typeof api.linkDevices !== 'function') return
  try {
    linkInfo = (await api.linkState()) || linkInfo
    linkList = linkInfo.devices || []
  } catch {
    linkList = []
  }
  renderLinkInfo()
  renderLinkDevices()
}

if (linkRemoveAll) {
  linkRemoveAll.addEventListener('click', async () => {
    if (!linkList.length) return
    // One press cannot undo this, so it names what is about to happen and how many phones it costs.
    const count = linkList.length
    if (!window.confirm(`Remove all ${count} paired phone(s)? Each phone joins again by itself the next time it connects.`)) return
    linkInfo = (await api.linkRemoveAll()) || linkInfo
    linkList = linkInfo.devices || []
    renderLinkInfo()
    renderLinkDevices()
  })
}

if (api && typeof api.linkDevices === 'function') {
  // The list carries the phones, and each change can also rotate the pairing code, so the whole
  // state is read again rather than the list alone.
  api.onLinkDevices(() => refreshLinkDevices())
  // The times above are relative, so the list is redrawn while the pane is open even when the phone
  // has not changed anything.
  window.setInterval(() => {
    const pane = document.querySelector('[data-pane="devices"]')
    if (!pane || pane.hidden || document.hidden) return
    refreshLinkDevices()
  }, 30000)
  api.onLinkClipboard((clip) => {
    if (linkClipNote) linkClipNote.textContent = `Clipboard from ${clip.device.name}: ${String(clip.text).slice(0, 80)}`
  })
  if (netCopy) {
    netCopy.addEventListener('click', () => {
      netAddress.select()
      // A selection copy needs no clipboard permission in the launcher window.
      if (document.execCommand('copy')) {
        netCopy.textContent = 'Copied'
        window.setTimeout(() => {
          netCopy.textContent = 'Copy'
        }, 1400)
      }
    })
  }
  if (netAppCopy) {
    netAppCopy.addEventListener('click', () => {
      netAppUrl.select()
      // A selection copy needs no clipboard permission in the launcher window.
      if (document.execCommand('copy')) {
        netAppCopy.textContent = 'Copied'
        window.setTimeout(() => {
          netAppCopy.textContent = 'Copy'
        }, 1400)
      }
    })
  }
  if (netNewCode) {
    netNewCode.addEventListener('click', async () => {
      linkInfo = (await api.linkNewCode()) || linkInfo
      linkList = linkInfo.devices || []
      renderLinkInfo()
      renderLinkDevices()
    })
  }
  if (netAppCheck) {
    // Asks for the check the pane normally waits ten minutes for, and says so while it runs.
    netAppCheck.addEventListener('click', async () => {
      if (netAppCheck.disabled) return
      netAppCheck.disabled = true
      netAppCheck.textContent = 'Checking…'
      try {
        await api.linkCheckApp()
      } finally {
        netAppCheck.disabled = false
        netAppCheck.textContent = 'Check now'
        refreshLinkDevices()
      }
    })
  }
  if (linkPing) {
    linkPing.addEventListener('click', async () => {
      const sent = await api.linkPing()
      linkClipNote.textContent = sent ? `Pinged ${sent} phone${sent === 1 ? '' : 's'}.` : 'No phone is connected.'
    })
  }
  api.onOpenSettings(() => refreshLinkDevices())
  refreshLinkDevices()
}

// --- Display, startup, profile, updates and the PIN-gated shelves -------------------------------

netstarDisplay.addEventListener('change', async () => {
  await savePrefs({ displayId: netstarDisplay.value })
  refreshDisplays()
})

pointerSize.addEventListener('change', () => savePrefs({ pointerSize: Number(pointerSize.value) }))
pointerMotion.addEventListener('change', () => savePrefs({ pointerMotion: pointerMotion.value }))
pointerShapes.addEventListener('change', () =>
  savePrefs({ pointerShapes: pointerShapes.checked ? 'all' : 'arrow' }),
)

autostartToggle.addEventListener('click', async () => {
  if (!api || typeof api.setAutostart !== 'function') return
  autostartToggle.disabled = true
  const result = await api.setAutostart(autostartToggle.dataset.enabled !== '1')
  if (result && result.ok === false) {
    autostartNote.hidden = false
    autostartNote.textContent = result.error || 'Windows would not change the startup entry.'
  }
  await refreshAutostart()
})

// --- Profiles ---------------------------------------------------------------------------------
// The list comes from the registry (electron/profiles.js). Adding, editing and the picker switch
// stay in this run; switching and deleting go to the main process, which relaunches or asks first.

const PROFILE_COLORS = [
  ['#38bdf8', 'Sky blue'],
  ['#f43f5e', 'Rose'],
  ['#f59e0b', 'Amber'],
  ['#22c55e', 'Green'],
  ['#a855f7', 'Violet'],
  ['#ec4899', 'Pink'],
  ['#14b8a6', 'Teal'],
  ['#f97316', 'Orange'],
]
const PROFILE_ICONS = [
  ['sports_esports', 'Controller'],
  ['person', 'Person'],
  ['star', 'Star'],
  ['pets', 'Pets'],
  ['rocket_launch', 'Rocket'],
  ['favorite', 'Heart'],
  ['bolt', 'Bolt'],
  ['face', 'Face'],
]
let profileState = null
let editingProfileId = ''

// Small PIN prompt used when switching into a locked profile.
function askProfilePin(profileName) {
  return new Promise((resolve) => {
    const overlay = document.createElement('div')
    overlay.className = 'profile-pin-overlay'
    const card = document.createElement('div')
    card.className = 'profile-pin-card'
    const title = document.createElement('div')
    title.textContent = `Enter PIN for ${profileName}`
    const input = document.createElement('input')
    input.type = 'password'
    input.inputMode = 'numeric'
    input.maxLength = 8
    input.className = 'setting-input'
    const err = document.createElement('div')
    err.className = 'setting-note'
    const row = document.createElement('div')
    row.className = 'profile-new-row'
    const ok = document.createElement('button')
    ok.className = 'setting-button primary'
    ok.type = 'button'
    ok.textContent = 'Switch'
    const cancel = document.createElement('button')
    cancel.className = 'setting-button'
    cancel.type = 'button'
    cancel.textContent = 'Cancel'
    row.append(ok, cancel)
    card.append(title, input, err, row)
    overlay.append(card)
    document.body.append(overlay)
    setTimeout(() => input.focus(), 50)
    const finish = (value) => {
      overlay.remove()
      resolve(value)
    }
    ok.addEventListener('click', () => finish(input.value.trim()))
    cancel.addEventListener('click', () => finish(null))
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault()
        finish(input.value.trim())
      } else if (event.key === 'Escape') {
        event.preventDefault()
        finish(null)
      }
    })
  })
}

function fillProfileSelect(select, entries, value) {
  select.textContent = ''
  for (const [id, label] of entries) {
    const option = document.createElement('option')
    option.value = id
    option.textContent = label
    option.selected = id === value
    select.append(option)
  }
}

function showProfilesNote(text) {
  profileListNote.hidden = !text
  profileListNote.textContent = text || ''
}

function profileEditForm(profile) {
  const form = document.createElement('div')
  form.className = 'profile-edit'
  const name = document.createElement('input')
  name.className = 'setting-input'
  name.type = 'text'
  name.maxLength = 24
  name.value = profile.name
  name.setAttribute('aria-label', 'Profile name')
  const color = document.createElement('select')
  color.className = 'setting-select'
  color.setAttribute('aria-label', 'Profile colour')
  fillProfileSelect(color, PROFILE_COLORS, profile.color)
  const icon = document.createElement('select')
  icon.className = 'setting-select'
  icon.setAttribute('aria-label', 'Profile icon')
  fillProfileSelect(icon, PROFILE_ICONS, profile.icon)

  // Big = administrator, Little = standard user.
  const role = document.createElement('select')
  role.className = 'setting-select'
  role.setAttribute('aria-label', 'Profile role')
  const bigOpt = document.createElement('option')
  bigOpt.value = 'big'
  bigOpt.textContent = 'Big (admin)'
  const littleOpt = document.createElement('option')
  littleOpt.value = 'little'
  littleOpt.textContent = 'Little (standard)'
  role.append(bigOpt, littleOpt)
  role.value = profile.role || 'little'

  const pinLabel = document.createElement('span')
  pinLabel.className = 'profile-edit-label'
  pinLabel.textContent = 'New PIN (4-8 digits, leave blank to keep)'
  const pinInput = document.createElement('input')
  pinInput.className = 'setting-input'
  pinInput.type = 'password'
  pinInput.inputMode = 'numeric'
  pinInput.maxLength = 8
  pinInput.setAttribute('aria-label', 'New PIN')

  const currentPinLabel = document.createElement('span')
  currentPinLabel.className = 'profile-edit-label'
  currentPinLabel.textContent = profile.pinSet ? 'Current PIN (needed to save changes)' : ''
  const currentPinInput = document.createElement('input')
  currentPinInput.className = 'setting-input'
  currentPinInput.type = 'password'
  currentPinInput.inputMode = 'numeric'
  currentPinInput.maxLength = 8
  currentPinInput.setAttribute('aria-label', 'Current PIN')
  if (!profile.pinSet) currentPinInput.style.display = 'none'
  if (!profile.pinSet) currentPinLabel.style.display = 'none'

  const clearPin = document.createElement('label')
  clearPin.className = 'setting-switch'
  const clearBox = document.createElement('input')
  clearBox.type = 'checkbox'
  const clearText = document.createElement('span')
  clearText.textContent = 'Remove PIN'
  clearPin.append(clearBox, clearText)

  const save = document.createElement('button')
  save.className = 'setting-button primary'
  save.type = 'button'
  save.textContent = 'Save'
  save.addEventListener('click', async () => {
    if (!api || typeof api.editProfile !== 'function') return
    const payload = {
      name: name.value,
      color: color.value,
      icon: icon.value,
      role: role.value,
    }
    if (pinInput.value.trim()) payload.pin = pinInput.value.trim()
    if (clearBox.checked) payload.clearPin = true
    if (profile.pinSet) payload.currentPin = currentPinInput.value.trim()
    const result = await api.editProfile(profile.id, payload)
    if (!result || !result.ok) {
      showProfilesNote((result && result.error) || 'The profile could not be changed.')
      return
    }
    editingProfileId = ''
    profileState = result
    renderProfiles()
    showProfilesNote('')
  })
  const cancel = document.createElement('button')
  cancel.className = 'setting-button'
  cancel.type = 'button'
  cancel.textContent = 'Cancel'
  cancel.addEventListener('click', () => {
    editingProfileId = ''
    renderProfiles()
    showProfilesNote('')
  })
  name.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault()
      save.click()
    }
  })
  form.append(name, color, icon, role, pinLabel, pinInput, currentPinLabel, currentPinInput, clearPin, save, cancel)
  return form
}

function profileRow(profile, canManage) {
  const row = document.createElement('li')
  row.className = `profile-row${profile.active ? ' active' : ''}`

  const avatar = document.createElement('span')
  avatar.className = 'profile-avatar'
  avatar.style.background = profile.color
  const glyph = document.createElement('span')
  glyph.className = 'icon'
  glyph.setAttribute('aria-hidden', 'true')
  glyph.textContent = profile.icon
  avatar.append(glyph)
  row.append(avatar)

  if (editingProfileId === profile.id) {
    row.append(profileEditForm(profile))
    return row
  }

  const name = document.createElement('span')
  name.className = 'profile-name'
  name.textContent = profile.name
  row.append(name)
  if (profile.active) {
    const badge = document.createElement('span')
    badge.className = 'profile-badge'
    badge.textContent = 'ACTIVE'
    row.append(badge)
  }
  const roleBadge = document.createElement('span')
  roleBadge.className = `profile-role ${profile.role === 'big' ? 'big' : 'little'}`
  roleBadge.textContent = profile.role === 'big' ? 'BIG' : 'LITTLE'
  row.append(roleBadge)
  if (profile.pinSet) {
    const lock = document.createElement('span')
    lock.className = 'profile-lock'
    lock.textContent = 'PIN'
    row.append(lock)
  }

  const actions = document.createElement('div')
  actions.className = 'profile-row-actions'
  if (!profile.active) {
    const use = document.createElement('button')
    use.className = 'setting-button primary'
    use.type = 'button'
    use.textContent = 'Switch'
    use.addEventListener('click', async () => {
      if (!api || typeof api.switchProfile !== 'function') return
      let pin = ''
      if (profile.pinSet) {
        const entered = await askProfilePin(profile.name)
        if (entered === null) return
        pin = entered
      }
      use.disabled = true
      showProfilesNote(`Switching to ${profile.name}. NetShell is restarting…`)
      const result = await api.switchProfile(profile.id, pin)
      if (!result || !result.ok) {
        use.disabled = false
        showProfilesNote((result && result.error) || 'NetShell could not switch profiles.')
      }
    })
    actions.append(use)
  }
  if (canManage) {
    const edit = document.createElement('button')
    edit.className = 'setting-button'
    edit.type = 'button'
    edit.textContent = 'Edit'
    edit.addEventListener('click', () => {
      editingProfileId = profile.id
      renderProfiles()
      showProfilesNote('')
    })
    actions.append(edit)
  }
  if (canManage && !profile.active) {
    const del = document.createElement('button')
    del.className = 'setting-button danger'
    del.type = 'button'
    del.textContent = 'Delete'
    del.addEventListener('click', async () => {
      if (!api || typeof api.removeProfile !== 'function') return
      const result = await api.removeProfile(profile.id)
      if (!result || result.cancelled) return
      if (!result.ok) {
        showProfilesNote(result.error || 'The profile could not be deleted.')
        return
      }
      profileState = result
      renderProfiles()
      showProfilesNote('')
    })
    actions.append(del)
  }
  row.append(actions)
  return row
}

function profileCanManage() {
  if (!profileState) return false
  const active = profileState.profiles.find((profile) => profile.active)
  return Boolean(active && active.role === 'big')
}

function renderProfiles() {
  if (!profileList) return
  profileList.textContent = ''
  if (!profileState) return
  profileAsk.checked = Boolean(profileState.askAtStart)
  const canManage = profileCanManage()
  // Hide the add-profile controls for a standard (Little) profile.
  if (profileNewName) profileNewName.disabled = !canManage
  if (profileNewColor) profileNewColor.disabled = !canManage
  if (profileNewIcon) profileNewIcon.disabled = !canManage
  if (profileNewRole) profileNewRole.disabled = !canManage
  if (profileNewPin) profileNewPin.disabled = !canManage
  if (profileNewAdd) profileNewAdd.disabled = !canManage
  if (!canManage) {
    showProfilesNote('Only an administrator (Big) profile can add, edit or delete profiles.')
  } else {
    showProfilesNote('')
  }
  for (const profile of profileState.profiles) profileList.append(profileRow(profile, canManage))
}

async function refreshProfiles() {
  if (!api || typeof api.profiles !== 'function') return
  try {
    profileState = await api.profiles()
    renderProfiles()
  } catch {
    showProfilesNote('The profiles could not be read.')
  }
}

if (profileNewColor) fillProfileSelect(profileNewColor, PROFILE_COLORS, PROFILE_COLORS[0][0])
if (profileNewIcon) fillProfileSelect(profileNewIcon, PROFILE_ICONS, PROFILE_ICONS[0][0])

if (profileNewAdd) {
  profileNewAdd.addEventListener('click', async () => {
    if (!api || typeof api.addProfile !== 'function') return
    const result = await api.addProfile({
      name: profileNewName.value,
      color: profileNewColor.value,
      icon: profileNewIcon.value,
      role: profileNewRole ? profileNewRole.value : 'little',
      pin: profileNewPin ? profileNewPin.value.trim() : '',
    })
    if (!result || !result.ok) {
      showProfilesNote((result && result.error) || 'The profile could not be added.')
      return
    }
    profileNewName.value = ''
    if (profileNewPin) profileNewPin.value = ''
    profileState = result
    renderProfiles()
    showProfilesNote('')
  })
}

if (profileAsk) {
  profileAsk.addEventListener('change', async () => {
    if (!api || typeof api.setProfileAsk !== 'function') return
    const result = await api.setProfileAsk(profileAsk.checked)
    if (result && result.ok) {
      profileState = result
      renderProfiles()
      showProfilesNote('')
    }
  })
}

profileExport.addEventListener('click', async () => {
  if (!api || typeof api.exportProfile !== 'function') return
  profileExport.disabled = true
  const result = await api.exportProfile()
  profileExport.disabled = false
  if (!result || result.cancelled) return
  profileNote.hidden = false
  profileNote.textContent = result.ok ? `Saved to ${result.path}` : result.error || 'The profile could not be saved.'
})

profileImport.addEventListener('click', async () => {
  if (!api || typeof api.importProfile !== 'function') return
  profileImport.disabled = true
  const result = await api.importProfile()
  profileImport.disabled = false
  if (!result || result.cancelled) return
  profileNote.hidden = false
  profileNote.textContent = result.ok
    ? 'Profile restored. The launcher is restarting to read it.'
    : result.error || 'The profile could not be restored.'
})

updateCheck.addEventListener('click', () => checkForUpdates())
// The note follows the download as it runs, so a 130 MB installer does not look like a click that
// did nothing.
if (api && typeof api.onUpdateStatus === 'function') {
  api.onUpdateStatus((message) => {
    if (!message) return
    if (message.phase === 'download') {
      const mb = (bytes) => (Number(bytes || 0) / (1024 * 1024)).toFixed(1)
      updateNote.textContent = Number(message.total)
        ? `Downloading ${message.name || 'the installer'} — ${mb(message.received)} of ${mb(message.total)} MB…`
        : `Downloading ${message.name || 'the installer'}…`
      return
    }
    if (message.phase === 'install') updateNote.textContent = 'Downloaded. Closing the launcher to install…'
  })
}

updateOpen.addEventListener('click', async () => {
  if (!api || typeof api.installUpdate !== 'function') return
  updateOpen.disabled = true
  updateCheck.disabled = true
  updateNote.textContent = 'Starting the download…'
  let result
  try {
    result = await api.installUpdate()
  } catch {
    result = { ok: false, error: 'The update could not be installed.' }
  }
  updateOpen.disabled = false
  updateCheck.disabled = false
  if (!result || result.ok === false) {
    updateNote.textContent = (result && result.error) || 'The update could not be installed.'
    return
  }
  updateOpen.hidden = true
  updatePage.hidden = true
  updateNote.textContent = 'Installing. The launcher closes now and comes back when the setup is done.'
})

updatePage.addEventListener('click', () => {
  if (api && typeof api.openExternal === 'function' && updatePage.dataset.url) {
    api.openExternal(updatePage.dataset.url)
  }
})

logsOpen.addEventListener('click', async () => {
  if (!api || typeof api.openLogs !== 'function') return
  const result = await api.openLogs()
  diagnosticsNote.hidden = false
  diagnosticsNote.textContent = result && result.error ? result.error : 'The log folder is open.'
})

diagnosticsCopy.addEventListener('click', async () => {
  if (!api || typeof api.copyDiagnostics !== 'function') return
  const result = await api.copyDiagnostics()
  diagnosticsNote.hidden = false
  diagnosticsNote.textContent = result && result.ok
    ? 'Diagnostics copied to the clipboard.'
    : (result && result.error) || 'Diagnostics could not be copied.'
})

// Tab follows the same two-level rule as the d-pad: the sections on the left, a section's controls
// on the right. Back leaves the right pane for the left one, and only leaves the left for good.
settingsView.addEventListener('keydown', (event) => {
  if (!settingsVisible || event.key !== 'Tab') return
  const nodes =
    settingsStage === 'nav'
      ? settingsTabs.filter((tabButton) => tabButton.offsetParent !== null)
      : settingsPaneFocusables()
  if (!nodes.length) return
  event.preventDefault()
  const current = nodes.indexOf(document.activeElement)
  const advance = current === -1
    ? (event.shiftKey ? nodes.length - 1 : 0)
    : (current + (event.shiftKey ? -1 : 1) + nodes.length) % nodes.length
  setPadFocus(nodes[advance])
})

settingsView.addEventListener('focusin', (event) => {
  if (settingsVisible && event.target && event.target !== padFocus && event.target.classList) {
    setPadFocus(event.target)
  }
})

if (api && typeof api.onDisplayChanged === 'function') {
  api.onDisplayChanged(() => {
    refreshDisplays()
    loadInfo()
  })
}
if (api && typeof api.onParental === 'function') {
  api.onParental(() => {
    refreshParentalGate()
    if (settingsVisible && section === 'family') refreshParental()
  })
}

input.focus()
