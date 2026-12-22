'use strict'

// Wails bridge for the launcher page.
//
// The Wails shell (cmd/netstar-launcher) gives the page the window.netstar
// shape it expects. Real shell calls go through Wails bindings to the Go Shell
// service; calls the Wails shell does not implement yet return empty results so
// the page still loads with its defaults. The runtime access, event and error
// helpers live in wails-runtime.js, shared with the player and file manager pages.
;(() => {
  if (window.netstar) return

  const wails = window.NetStarWails
  if (!wails) {
    console.error('NetStar Wails bridge: wails-runtime.js did not load.')
    return
  }
  const { call, on } = wails
  // A page error goes to the launcher log so a blank shelf can be explained.
  wails.reportErrors('')

  const platform =
    navigator.platform && navigator.platform.startsWith('Win')
      ? 'win32'
      : navigator.platform && navigator.platform.startsWith('Mac')
        ? 'darwin'
        : 'linux'

  const target = {
    user: '',
    platform,

    // Shell calls implemented by internal/core/shell.
    prefs: () => call('Prefs').then((saved) => saved || {}),
    setPrefs: (input) => call('SetPrefs', input || {}),
    apiKeys: () => call('ApiKeys').then((keys) => keys || {}),
    setApiKeys: (input) => call('SetApiKeys', input || {}),
    launcherPlace: () => call('LauncherPlace'),
    setLauncherPlace: (input) => call('SetLauncherPlace', input || {}),
    recents: () => call('Recents').then((items) => items || []),
    addRecent: (entry) => call('AddRecent', entry || {}).then((items) => items || []),
    clearRecents: () => call('ClearRecents').then((items) => items || []),
    parental: () => call('Parental'),
    setParental: (input) => call('SetParental', input || {}),
    unlockParental: (pin) => call('UnlockParental', String(pin || '')),
    checkParental: (pin) => call('CheckParental', String(pin || '')),
    lockParental: () => call('LockParental'),
    gamingPaths: () => call('GamingPaths'),
    chooseGamingPath: (kind) => call('ChooseGamingPath', String(kind || '')),
    removeGamingPool: (folder) => call('RemoveGamingPool', String(folder || '')),
    info: () => call('Info'),
    capabilities: () => call('Capabilities'),
    checkUpdate: () => call('CheckUpdate'),
    installUpdate: () => call('InstallUpdate'),
    onUpdateStatus: (callback) => on('shell:update-status', (message) => callback(message)),
    openExternal: (url) => call('OpenExternal', String(url || '')),
    hide: () => call('Hide'),
    quit: () => call('Quit'),
    action: (id) => {
      if (id === 'quit') return call('Quit')
      if (id === 'hide') return call('Hide')
      return call('Action', String(id || ''))
    },

    // Events the Go shell emits. The window is already visible when the page
    // loads, and the native show event can fire before this listener exists,
    // so play the opening once on load as well. The page removes its booting
    // state in this callback; without it the whole page stays off screen.
    onShown: (callback) => {
      const off = on('shell:shown', () => callback())
      requestAnimationFrame(() => {
        callback()
        // The Linux runtime check waits for this log line, so it proves the
        // page scripts ran and the Wails bridge answered.
        call('Log', 'page shown').catch(() => {})
      })
      return off
    },
    onClosing: (callback) => on('shell:closing', () => callback()),
    onPrefs: (callback) => on('shell:prefs-changed', (saved) => callback(saved)),
    onParental: (callback) => on('shell:parental', () => callback()),
    onOpenSettings: (callback) =>
      on('shell:open-settings', (data) =>
        Array.isArray(data) ? callback(data[0], data[1]) : callback(data),
      ),
    onHidden: (callback) => on('shell:hidden', () => callback()),
    onKeyboard: (callback) => on('shell:keyboard', (open) => callback(Boolean(open))),
    onTabStep: (callback) => on('shell:tab-step', (direction) => callback(direction)),
    onKindStep: (callback) => on('shell:kind-step', (direction) => callback(direction)),

    // Quick controls and notifications history panel, served by the Shell.
    notificationsState: () => call('NotificationsState').then((state) => state || { unread: 0, items: [] }),
    notificationsSeen: () => call('NotificationsSeen'),
    notificationsDismiss: (id) => call('NotificationsDismiss', Number(id) || 0),
    notificationsClear: () => call('NotificationsClear'),
    notificationsActivate: (id) => call('NotificationsActivate', Number(id) || 0),
    notificationsReply: (id, text) =>
      call('NotificationsReply', Number(id) || 0, String(text || '')),
    closeStatus: () => call('CloseStatus'),
    openSettings: (section) => call('ShowSettings', String(section || 'wifi')),
    onStatusNav: (callback) =>
      on('status:nav', (action) => {
        if (typeof action === 'string') callback(action)
        else if (action && typeof action.action === 'string') callback(action.action)
      }),
    onStatusVisible: (callback) => {
      const off = on('status:visible', (visible) => callback(Boolean(visible)))
      // Each quick controls window is made while it is visible, so the page
      // starts visible even if the opening event fired before it loaded.
      requestAnimationFrame(() => callback(true))
      return off
    },

    // Guide pause card, served by the Shell.
    menuState: () => call('MenuState'),
    menuAction: (id) => call('MenuAction', String(id || '')),
    menuResize: (height) => call('MenuResize', Number(height) || 0),
    menuClose: () => call('MenuClose'),
    onMenuNav: (callback) => on('menu:nav', (event) => callback(event)),
    onMenuState: (callback) => on('menu:state', (state) => callback(state)),
    onMenuShown: (callback) => on('menu:shown', () => callback()),

    // Sites, programs, games, extensions and the phone server, served by the Go core.
    sites: () => call('Sites'),
    addSite: (input) => call('AddSite', input || {}),
    editSite: (id, input) => call('EditSite', String(id || ''), input || {}),
    removeSite: (id) => call('RemoveSite', String(id || '')),
    pickIcon: () => call('PickIcon'),
    pickStartIcon: () => call('PickStartIcon'),
    pickBackdrop: () => call('PickBackdrop'),
    exportProfile: () => call('ExportProfile'),
    importProfile: () => call('ImportProfile'),
    diagnostics: () => call('Diagnostics'),
    copyDiagnostics: () => call('CopyDiagnostics'),
    openLogs: () => call('OpenLogs'),
    launch: (id) => call('LaunchSite', String(id || '')),
    onSites: (callback) => on('sites:changed', (payload) => callback(payload)),
    onSitesReload: (callback) => on('sites:reloaded', (payload) => callback(payload)),
    onGameIcons: (callback) => on('gaming:icons', (payload) => callback(payload)),

    programs: () => call('Programs'),
    extensions: () => call('Extensions').then((rows) => rows || []),
    addProgram: (name, category) => call('AddProgram', String(name || ''), String(category || '')),
    editProgram: (id, input) => call('EditProgram', String(id || ''), input || {}),
    pickProgramTarget: () => call('PickProgramTarget'),
    removeProgram: (id) => call('RemoveProgram', String(id || '')),
    launchProgram: (id) => call('LaunchProgram', String(id || '')),

    gaming: () => call('Gaming'),
    launchGame: (id) => call('LaunchGame', String(id || '')),
    setGamingPath: (kind, folder) => call('SetGamingPath', String(kind || ''), String(folder || '')),
    myGames: () => call('MyGames'),
    gamePlatforms: () => call('GamePlatforms').then((rows) => rows || []),
    addPcGame: (name, options) =>
      call('AddPcGame', String(name || ''), options || {}).then((result) =>
        result === undefined ? null : result,
      ),
    addWebGame: (input) => call('AddWebGame', input || {}),
    editGame: (id, input) => call('EditGame', String(id || ''), input || {}),
    removeGame: (id) => call('RemoveGame', String(id || '')),
    launchMyGame: (id) => call('LaunchMyGame', String(id || '')),
    refreshGameArt: (id) => call('RefreshGameArt', String(id || '')),
    refreshMissingGameArt: () => call('RefreshMissingGameArt'),
    scrapeGame: (id, query) => call('ScrapeGame', String(id || ''), String(query || '')),
    applyGameArt: (id, candidate) => call('ApplyGameArt', String(id || ''), candidate || {}),
    onGames: (callback) => on('games:changed', (payload) => callback(payload)),

    emulation: () => call('Emulation'),
    emulationDetails: (filePath) => call('EmulationDetails', String(filePath || '')),
    emulationManage: () => call('EmulationManage'),
    wireEmulation: (slug, id) => call('WireEmulation', String(slug || ''), String(id || '')),
    chooseEmulationBios: () => call('ChooseEmulationBios'),
    launchEmulation: (slug, romPath) => call('LaunchEmulation', String(slug || ''), String(romPath || '')),

    // Media Center: the folders, the films found in them, and the film player.
    media: () => call('Media').then((result) => result || { folders: [], items: [] }),
    mediaRescan: () => call('MediaRescan').then((result) => result || { folders: [], items: [] }),
    mediaAdd: () => call('MediaAdd').then((result) => result || { folders: [], items: [] }),
    mediaRemove: (folder) =>
      call('MediaRemove', String(folder || '')).then((result) => result || { folders: [], items: [] }),
    mediaPlay: (file) => call('MediaPlay', String(file || '')),

    // Files: the header's Files button opens the file manager window.
    openFiles: () => call('OpenFiles'),

    linkState: () => call('LinkState'),
    linkDevices: () => call('LinkDevices').then((rows) => rows || []),
    linkNewCode: () => call('LinkNewCode'),
    linkCheckApp: () => call('LinkCheckApp'),
    linkRemove: (id) => call('LinkRemove', String(id || '')),
    linkRemoveAll: () => call('LinkRemoveAll'),
    linkRename: (id, name) => call('LinkRename', String(id || ''), String(name || '')),
    linkClipboard: (text) => call('LinkClipboard', String(text || '')),
    linkPing: () => call('LinkPing'),
    onLinkDevices: (callback) => on('shell:link-devices', (devices) => callback(devices)),
    onLinkClipboard: (callback) => on('shell:link-clipboard', (clip) => callback(clip)),

    // Pad layer: lights, pointer, trigger effects and controller status,
    // served by internal/pad through the Go Shell service.
    leds: () => call('Leds').then((value) => value || null),
    setLeds: (input) => call('SetLeds', input || {}),
    ledCaps: () => call('LedCaps').then((value) => value || { mirrored: false }),
    triggers: () => call('Triggers').then((value) => value || null),
    setTriggers: (input) => call('SetTriggers', input || {}),
    pointer: () => call('Pointer').then((value) => value || null),
    setPointer: (input) => call('SetPointer', input || {}),
    controller: () => call('Controller').then((value) => value || { controller: null }),
    controllerBattery: () => call('ControllerBattery').then((rows) => rows || []),
    showKeyboard: (mode) =>
      call('ShowKeyboard', String(mode || '')).then((result) => {
        if (result && result.ok === false && result.error) console.warn(result.error)
        return result
      }),
    askKeyboardPad: (mode) => call('AskKeyboardPad', String(mode || '')),
    setSettingsVisible: (visible) => call('SetSettingsVisible', Boolean(visible)),
    setPinVisible: (visible) => call('SetPinVisible', Boolean(visible)),

    // System controls, served by internal/system through the Go Shell service.
    // Each feature is hidden by the page when its capability is false.
    autostart: () => call('Autostart'),
    setAutostart: (enabled) => call('SetAutostart', Boolean(enabled)),
    displays: () => call('Displays').then((value) => value || []),
    onDisplayChanged: (callback) => on('shell:display-changed', () => callback()),
    systemStatus: () => call('SystemStatus'),
    wifiStatus: () => call('WifiStatus'),
    scanWifi: () => call('ScanWifi'),
    connectWifi: (input) => call('ConnectWifi', input || {}),
    disconnectWifi: () => call('DisconnectWifi'),
    forgetWifi: (profile) => call('ForgetWifi', String(profile || '')),
    setWifiRadio: (on) => call('SetWifiRadio', Boolean(on)),
    bluetoothStatus: () => call('BluetoothStatus'),
    discoverBluetooth: () => call('DiscoverBluetooth'),
    pairBluetooth: (id) => call('PairBluetooth', String(id || '')),
    unpairBluetooth: (id) => call('UnpairBluetooth', String(id || '')),
    setBluetoothRadio: (on) => call('SetBluetoothRadio', Boolean(on)),
    audioStatus: () => call('AudioStatus'),
    audioLevel: (flow) => call('AudioLevel', Number(flow) || 0),
    setAudioDefault: (flow, id) => call('SetAudioDefault', Number(flow) || 0, String(id || '')),
    setAudioVolume: (flow, value) => call('SetAudioVolume', Number(flow) || 0, Number(value) || 0),
    setAudioMute: (flow, mute) => call('SetAudioMute', Number(flow) || 0, Boolean(mute)),
    displayStatus: () => call('DisplayStatus'),
    displayModes: (device) => call('DisplayModes', String(device || '')),
    setDisplayMode: (input) => call('SetDisplayMode', input || {}),
    setPrimaryDisplay: (device) => call('SetPrimaryDisplay', String(device || '')),
    displayBrightness: () => call('DisplayBrightness'),
    setDisplayBrightness: (value) => call('SetDisplayBrightness', Number(value) || 0),
    powerStatus: () => call('PowerStatus'),
    setPowerPlan: (id) => call('SetPowerPlan', String(id || '')),
    battery: () => call('Battery'),
    aboutStats: () => call('AboutStats'),
  }

  // Any call the Wails shell does not implement yet resolves to undefined.
  // The page checks every result and keeps its defaults on an empty answer.
  window.netstar = new Proxy(target, {
    get(object, property) {
      if (property in object || typeof property !== 'string') return object[property]
      return () => Promise.resolve(undefined)
    },
  })
})()
