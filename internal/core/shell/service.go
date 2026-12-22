// Package shell holds the launcher's portable shell service: the methods the
// page can call through Wails bindings. Window and process actions are
// callbacks that the entry point connects to the platform window, so this
// package has no Wails or OS dependency.
package shell

import (
	"encoding/base64"
	"fmt"
	"log"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	netstar "github.com/theskysanctum/netstar-launcher"
	"github.com/theskysanctum/netstar-launcher/internal/core/apikeys"
	"github.com/theskysanctum/netstar-launcher/internal/core/buildinfo"
	"github.com/theskysanctum/netstar-launcher/internal/core/deps"
	"github.com/theskysanctum/netstar-launcher/internal/core/emulation"
	"github.com/theskysanctum/netstar-launcher/internal/core/extensions"
	"github.com/theskysanctum/netstar-launcher/internal/core/files"
	"github.com/theskysanctum/netstar-launcher/internal/core/games"
	"github.com/theskysanctum/netstar-launcher/internal/core/gaming"
	"github.com/theskysanctum/netstar-launcher/internal/core/gamingpaths"
	"github.com/theskysanctum/netstar-launcher/internal/core/launcherplace"
	"github.com/theskysanctum/netstar-launcher/internal/core/media"
	"github.com/theskysanctum/netstar-launcher/internal/core/nowplaying"
	"github.com/theskysanctum/netstar-launcher/internal/core/parental"
	"github.com/theskysanctum/netstar-launcher/internal/core/phone"
	"github.com/theskysanctum/netstar-launcher/internal/core/phonelib"
	"github.com/theskysanctum/netstar-launcher/internal/core/programs"
	"github.com/theskysanctum/netstar-launcher/internal/core/recents"
	"github.com/theskysanctum/netstar-launcher/internal/core/settings"
	"github.com/theskysanctum/netstar-launcher/internal/core/sites"
	"github.com/theskysanctum/netstar-launcher/internal/core/toasts"
	"github.com/theskysanctum/netstar-launcher/internal/core/update"
	"github.com/theskysanctum/netstar-launcher/internal/pad"
	"github.com/theskysanctum/netstar-launcher/internal/platform"
)

// Shell is the bound service behind the launcher page.
type Shell struct {
	version  string
	windowed bool
	caps     platform.Report
	d        *deps.Deps

	build      buildinfo.Info
	update     *update.Service
	settings   *settings.Store
	keys       *apikeys.Store
	place      *launcherplace.Store
	recents    *recents.Store
	parental   *parental.Store
	paths      *gamingpaths.Store
	sites      *sites.Service
	programs   *programs.Service
	extensions *extensions.Service
	gaming     *gaming.Service
	games      *games.Service
	emulation  *emulation.Service
	files      *files.Service
	media      *media.Service
	nowPlaying *nowplaying.Service
	toasts     *toasts.Service
	phone      *phone.Service

	padChargeStop chan struct{}
	pad           *pad.Service

	// HideWindow puts the launcher away without quitting.
	HideWindow func()
	// ToggleWindow shows a hidden launcher and hides a visible one.
	ToggleWindow func()
	// LauncherOpen reports whether the launcher window is visible.
	LauncherOpen func() bool
	// IsFullscreen reports whether a fullscreen app is in front.
	IsFullscreen func() bool
	// IsBraveForeground reports whether Brave has the foreground window.
	IsBraveForeground func() bool
	// QuitApp stops the launcher.
	QuitApp func()
	// ListDisplays returns the screens for the launcher display selector.
	ListDisplays func() []map[string]any
	// ApplyDisplay moves the launcher window to a screen id.
	ApplyDisplay func(id string)
	// PrefsChanged is called after settings are saved, so other readers hear it.
	PrefsChanged func(map[string]any)
	// LayoutChanged is called when the Settings sheet or PIN prompt opens or
	// closes: the shell window takes the whole display for them.
	LayoutChanged func(settingsVisible, pinVisible bool)
	// ControllerAttached reports whether a controller is attached; nil reads the pad service.
	ControllerAttached func() bool
	// ParentalChanged is called when the Adult section locks or opens.
	ParentalChanged func(unlocked bool)
	// ChooseFolder shows the platform folder picker and returns the chosen folder.
	// cancelled is true when the user closed the picker without choosing.
	ChooseFolder func(title, button, start string) (folder string, cancelled bool)
	// EmitEvent sends one Wails event to the page (for example shell:link-devices).
	EmitEvent func(name string, data any)
	// OpenFilesWindow opens or focuses the file manager window.
	OpenFilesWindow func() map[string]any
	// HideFilesWindow hides the file manager window while it opens a file.
	HideFilesWindow func()
	// ShowFilesWindow shows the file manager window again when a file cannot open.
	ShowFilesWindow func()
	// CloseFilesWindow closes the file manager window.
	CloseFilesWindow func()
	// OpenMediaPlayer opens or focuses the film player window for an item.
	OpenMediaPlayer func(item media.Item) map[string]any
	// CloseMediaPlayer closes the film player window and brings the launcher back.
	CloseMediaPlayer func()
	// PlayerCurrent returns the film on screen for the player page, as a map
	// with open, file, title and src, or an empty map when no film is open.
	PlayerCurrent func() map[string]any
	// SetPlayerState records whether the player page is playing or ended.
	SetPlayerState func(playing, ended bool)
	// SetPlayerFrame takes the film frame picture the player page sends for
	// the phone's now-playing card.
	SetPlayerFrame func(jpeg []byte)
	// PlayerNowPlaying returns the phone's now-playing answer for the film player.
	PlayerNowPlaying func() map[string]any
	// PlayerArtwork returns the content type and bytes of the film frame for /now-art.
	PlayerArtwork func() (contentType string, data []byte)
	// MediaPlayerOpen reports whether the film player window is open.
	MediaPlayerOpen func() bool
	// MediaPlayerAction sends one pad action to the film player window.
	MediaPlayerAction func(action string)
	// ReadClipboard and WriteClipboard connect the phone server to the OS clipboard.
	ReadClipboard  func() string
	WriteClipboard func(text string)
	// ToastPresenter hands the cards on screen to the toast window. An empty
	// slice puts the window away.
	ToastPresenter func([]map[string]any)
	// ShowStatusWindow opens one quick controls panel window. CloseStatusWindow
	// closes it again.
	ShowStatusWindow  func(kind string)
	CloseStatusWindow func()
	// OpenSettingsWindow opens the launcher Settings sheet at a section.
	OpenSettingsWindow func(section string)
	// ShowMenuWindow opens or focuses the guide pause card window. The card
	// asks for its measured height through ResizeMenuWindow; CloseMenuWindow
	// hides it again.
	ShowMenuWindow   func()
	CloseMenuWindow  func()
	ResizeMenuWindow func(height int)
	// ShowKeyboardWindow opens or focuses the on-screen keyboard window.
	// HideKeyboardWindow hides it, and the zoom and move callbacks update its
	// frame while the overlay is up.
	ShowKeyboardWindow   func(mode string)
	HideKeyboardWindow   func()
	ResizeKeyboardWindow func(zoom float64)
	MoveKeyboardWindow   func(dx, dy int)

	mu              sync.Mutex
	settingsVisible bool
	pinVisible      bool

	statusKind string

	menuOpen         bool
	menuHasGame      bool
	menuGame         platform.Window
	menuRetroInstall string
	menuRetroCore    string
	menuHeldDir      string
	menuHeldSince    time.Time
	menuHeldLast     time.Time
	menuHeldSide     string
	menuSideSince    time.Time
	menuSideLast     time.Time

	keyboardOpen        bool
	keyboardMode        string
	keyboardAsk         string
	keyboardZoom        float64
	keyboardL2          bool
	keyboardR2          bool
	keyboardNintendo    bool
	keyboardNintendoSet bool
	keyboardNav         string
	keyboardNavAt       time.Time
	padButtons          [pad.ButtonCount]bool

	// Overlay window probes, replaceable in tests so no real window is touched.
	snapshotWindows func() platform.Snapshot
	focusWindow     func(handle string) bool
	closeWindow     func(handle string) error
}

// New returns the shell service for the given profile folder and platform
// dependencies.
func New(profileDir string, version string, windowed bool, d *deps.Deps) *Shell {
	if d == nil {
		d = &deps.Deps{}
	}
	if d.ProfileDir == "" {
		d.ProfileDir = profileDir
	}
	if d.AppDataDir == "" {
		d.AppDataDir = filepath.Dir(profileDir)
	}
	s := &Shell{
		version:   version,
		windowed:  windowed,
		caps:      platform.Current(),
		d:         d,
		settings:  settings.New(profileDir),
		keys:      apikeys.New(profileDir),
		place:     launcherplace.New(profileDir),
		recents:   recents.New(profileDir),
		paths:     gamingpaths.New(profileDir),
		sites:     sites.New(d),
		programs:  programs.New(d),
		gaming:    gaming.New(d),
		emulation: emulation.New(d),

		keyboardAsk:  "text",
		keyboardZoom: 1,
	}
	s.build = buildinfo.Parse(netstar.BuildInfoJSON())
	s.update = update.New(s.build)
	s.extensions = extensions.New(d)
	s.games = games.New(d)
	s.games.ParentalOpen = s.adultOpen
	s.games.IGDBCredentials = func() (string, string) {
		keys := s.keys.Get()
		if igdb, ok := keys["igdb"].(map[string]any); ok {
			return stringOr(igdb["clientId"], ""), stringOr(igdb["clientSecret"], "")
		}
		return "", ""
	}
	s.games.OnGames = func(payload map[string]any) {
		s.emit("games:changed", payload)
	}
	s.files = files.New(d)
	s.media = media.New(d)
	s.nowPlaying = nowplaying.New()
	s.toasts = toasts.New()
	s.toasts.OnCards = func(cards []map[string]any) {
		if s.ToastPresenter != nil {
			s.ToastPresenter(cards)
		}
	}
	s.pad = pad.NewService(profileDir)
	s.pad.SetSelfPID(os.Getpid())
	s.pad.SetEmulatorNames(emulation.ExecutableNames())
	s.games.OnGuardArm = s.pad.ArmGuard
	s.games.OnGuardCancel = s.pad.CancelGuard
	s.games.OnGuardForget = s.pad.ForgetGuard
	s.emulation.PadIndex = s.pad.OwnPadIndex

	s.parental = parental.New(profileDir)
	s.parental.OnChange = func(unlocked bool) {
		if s.ParentalChanged != nil {
			s.ParentalChanged(unlocked)
		}
	}

	s.sites.OnSitesReload = func(payload map[string]any) {
		s.emit("sites:reloaded", payload)
	}
	s.sites.OnSitesChanged = func(payload map[string]any) {
		s.emit("sites:changed", payload)
	}
	s.gaming.OnGameIcons = func(list []map[string]any) {
		s.emit("gaming:icons", list)
	}

	s.phone = phone.New(d)
	s.phone.ClipboardRead = func() string {
		if s.ReadClipboard != nil {
			return s.ReadClipboard()
		}
		return ""
	}
	s.phone.ClipboardWrite = func(text string) {
		if s.WriteClipboard != nil {
			s.WriteClipboard(text)
		}
	}
	s.phone.Theme = func() any {
		saved := s.settings.Load()
		return map[string]any{
			"accent":  stringOr(saved["accent"], "#38bdf8"),
			"palette": stringOr(saved["palette"], ""),
			"font":    stringOr(saved["uiFont"], "gaming"),
		}
	}
	s.phone.Artwork = func() (string, []byte) {
		if s.MediaPlayerOpen != nil && s.MediaPlayerOpen() {
			if s.PlayerArtwork != nil {
				return s.PlayerArtwork()
			}
			return "", nil
		}
		if contentType, data := s.nowPlaying.Artwork(); len(data) > 0 {
			return contentType, data
		}
		if s.PlayerArtwork != nil {
			return s.PlayerArtwork()
		}
		return "", nil
	}
	s.phone.OnDevices = func(devices []map[string]any) {
		s.emit("shell:link-devices", devices)
	}
	s.phone.OnClipboard = func(clip map[string]any) {
		s.emit("shell:link-clipboard", clip)
	}
	s.phone.OnPing = func(ping map[string]any) {
		s.emit("shell:link-ping", ping)
		name := stringOr(ping["name"], "A paired phone")
		s.toasts.Show(toasts.Input{
			Title: "Ping",
			Text:  name + " is looking for you.",
			Icon:  "notifications_active",
		})
	}
	s.phone.OnNotify = func(note map[string]any) {
		log.Printf("netstar: phone notification: %v", note["title"])
		replyTo, _ := note["device"].(map[string]any)
		s.toasts.Show(toasts.Input{
			Title:   stringOr(note["title"], "NetStar Remote"),
			Text:    stringOr(note["text"], ""),
			Icon:    "notifications_active",
			ReplyTo: replyTo,
		})
	}
	s.phone.OnWarn = func(message string) {
		log.Printf("netstar: %s", message)
	}
	lib := phonelib.New(d, s.adultOpen)
	lib.Sites = s.sites
	lib.Programs = s.programs
	lib.Extensions = s.extensions
	lib.Gaming = s.gaming
	lib.Games = s.games
	lib.Emulation = s.emulation
	lib.Media = s.media
	lib.PlayMedia = s.MediaPlay
	lib.ConsoleView = func() bool {
		return s.menuStyleFor(s.settings.Load()) == "consoleui"
	}
	api := lib.API()
	api["pad.set"] = func(args ...any) any {
		state := map[string]any{}
		if len(args) > 0 {
			if input, ok := args[0].(map[string]any); ok {
				state = input
			}
		}
		return s.pad.PhonePad(state)
	}
	api["launcher.toggle"] = func(args ...any) any {
		wasOpen := s.LauncherOpen != nil && s.LauncherOpen()
		if s.ToggleWindow != nil {
			s.ToggleWindow()
		}
		return map[string]any{"open": !wasOpen}
	}
	api["menu.toggle"] = func(args ...any) any {
		return s.ToggleMenu()
	}
	api["now.playing"] = func(args ...any) any {
		if s.MediaPlayerOpen != nil {
			if s.MediaPlayerOpen() && s.PlayerNowPlaying != nil {
				return s.PlayerNowPlaying()
			}
			if !s.MediaPlayerOpen() {
				return s.nowPlaying.Current()
			}
		}
		if s.PlayerNowPlaying != nil {
			return s.PlayerNowPlaying()
		}
		return media.IdleNowPlaying()
	}
	s.phone.SetAPI(api)
	s.phone.Inject = s.pad.InjectPhone
	return s
}

func stringOr(value any, fallback string) string {
	if text, ok := value.(string); ok && strings.TrimSpace(text) != "" {
		return text
	}
	return fallback
}

func (s *Shell) emit(name string, data any) {
	if s.EmitEvent != nil {
		s.EmitEvent(name, data)
	}
}

// StopNowPlaying stops the media session helper on shutdown.
func (s *Shell) StopNowPlaying() {
	s.nowPlaying.Stop()
}

// StartSitesRefresh reads the FMHY wiki in the background when the stored copy
// is a day old. A failed read changes nothing.
func (s *Shell) StartSitesRefresh() {
	go s.sites.EnsureSiteIcons()
	go func() {
		result := s.sites.RefreshLiveIfStale(0, s.adultOpen())
		if ok, _ := result["ok"].(bool); !ok {
			log.Printf("netstar: Hubs: FMHY could not be read: %v", result["error"])
			return
		}
		if changed, _ := result["changed"].(bool); changed {
			log.Printf("netstar: Hubs: %v sites from FMHY, fetched just now", result["count"])
		}
	}()
}

// adultOpen reports whether the Adult section is open in this session: a PIN
// is set, the hide switch is off and the session has been unlocked.
func (s *Shell) adultOpen() bool {
	st := s.parental.State()
	pinSet, _ := st["pinSet"].(bool)
	hidden, _ := st["hidden"].(bool)
	unlocked, _ := st["unlocked"].(bool)
	return pinSet && !hidden && unlocked
}

// Info describes this build for the About pane.
type Info struct {
	Name      string         `json:"name"`
	Version   string         `json:"version"`
	Platform  string         `json:"platform"`
	Arch      string         `json:"arch"`
	Engine    string         `json:"engine"`
	Electron  string         `json:"electron"`
	Windowed  bool           `json:"windowed"`
	BarHeight int            `json:"barHeight"`
	Profile   string         `json:"profile"`
	Build     buildinfo.Info `json:"build"`
	Website   string         `json:"website"`
}

// Info returns the build and platform details shown in About.
func (s *Shell) Info() Info {
	return Info{
		Name:      "NetStar Launcher",
		Version:   s.version,
		Platform:  s.caps.OS,
		Arch:      s.caps.Arch,
		Engine:    "Wails v3",
		Electron:  "",
		Windowed:  s.windowed,
		BarHeight: 0,
		Profile:   s.settings.File(),
		Build:     s.build,
		Website:   buildinfo.WebsiteURL,
	}
}

// Capabilities tells the page which system features this platform supports.
func (s *Shell) Capabilities() platform.Report {
	return s.caps
}

// OpenFiles opens or focuses the file manager window and puts the launcher
// away while the file manager is on screen.
func (s *Shell) OpenFiles() map[string]any {
	if s.OpenFilesWindow == nil {
		return map[string]any{"ok": false, "error": "The file manager is not available."}
	}
	result := s.OpenFilesWindow()
	if result == nil {
		return map[string]any{"ok": false, "error": "The file manager is not available."}
	}
	if ok, _ := result["ok"].(bool); ok {
		s.Hide()
	}
	return result
}

// FilesPlaces returns the home folders and drives shown on This PC.
func (s *Shell) FilesPlaces() files.Places {
	return s.files.Places()
}

// FilesList reads one folder for the file manager.
func (s *Shell) FilesList(folder string) files.ListResult {
	return s.files.List(folder)
}

// FilesOpen opens a file in the app that owns it. The file manager window is
// put away first and comes back if the file cannot be opened.
func (s *Shell) FilesOpen(target string) map[string]any {
	if s.HideFilesWindow != nil {
		s.HideFilesWindow()
	}
	result := s.files.Open(target)
	if ok, _ := result["ok"].(bool); !ok && s.ShowFilesWindow != nil {
		s.ShowFilesWindow()
	}
	return result
}

// FilesCopy puts one item aside to paste into a folder.
func (s *Shell) FilesCopy(target string) map[string]any {
	return s.files.Copy(target)
}

// FilesPaste copies the item put aside into this folder.
func (s *Shell) FilesPaste(folder string) map[string]any {
	return s.files.Paste(folder)
}

// FilesRename gives one item a new name in its own folder.
func (s *Shell) FilesRename(target, name string) map[string]any {
	return s.files.Rename(target, name)
}

// FilesDelete moves one item to the OS trash.
func (s *Shell) FilesDelete(target string) map[string]any {
	return s.files.Remove(target)
}

// FilesClose closes the file manager window.
func (s *Shell) FilesClose() map[string]any {
	if s.CloseFilesWindow != nil {
		s.CloseFilesWindow()
	}
	return map[string]any{"ok": true}
}

// controllerAttached reports whether the launcher sees a controller right now.
func (s *Shell) controllerAttached() bool {
	if s.ControllerAttached != nil {
		return s.ControllerAttached()
	}
	return s.pad != nil && s.pad.Controller().Attached
}

// menuStyleFor picks the view the page draws. A forced view wins; automatic
// hands the choice to the controller: a pad brings the console screen and no
// pad brings the desktop menu.
func (s *Shell) menuStyleFor(saved map[string]any) string {
	if style, _ := saved["viewStyle"].(string); style == "menu" || style == "consoleui" {
		return style
	}
	if s.controllerAttached() {
		return "consoleui"
	}
	return "menu"
}

func (s *Shell) prefsForPage() map[string]any {
	saved := s.settings.Load()
	saved["menuStyle"] = s.menuStyleFor(saved)
	return saved
}

// syncMenuStyle tells the page the view when a controller connects or leaves.
func (s *Shell) syncMenuStyle() {
	if s.PrefsChanged != nil {
		s.PrefsChanged(s.prefsForPage())
	}
}

// Prefs returns the cleaned settings. The page merges them over its defaults.
func (s *Shell) Prefs() map[string]any {
	return s.prefsForPage()
}

// SetPrefs merges patch into the saved settings and returns the cleaned values.
func (s *Shell) SetPrefs(patch map[string]any) (map[string]any, error) {
	before := s.settings.Load()
	merged, err := s.settings.Set(patch)
	merged["menuStyle"] = s.menuStyleFor(merged)
	if err == nil {
		if _, changesDisplay := patch["displayId"]; changesDisplay {
			oldID, _ := before["displayId"].(string)
			newID, _ := merged["displayId"].(string)
			if oldID != newID && s.ApplyDisplay != nil {
				s.ApplyDisplay(newID)
			}
			s.emit("shell:display-changed", nil)
		}
	}
	if s.PrefsChanged != nil {
		s.PrefsChanged(merged)
	}
	return merged, err
}

// ApiKeys returns the family's shared API keys from api.json.
func (s *Shell) ApiKeys() map[string]any {
	return s.keys.Get()
}

// SetApiKeys writes the whole shared key store and returns {ok, keys} or {ok, error}.
func (s *Shell) SetApiKeys(input map[string]any) map[string]any {
	return s.keys.Set(input)
}

// LauncherPlace returns the remembered tab and filters.
func (s *Shell) LauncherPlace() map[string]any {
	return s.place.Get()
}

// SetLauncherPlace saves the tab and filters the page just opened.
func (s *Shell) SetLauncherPlace(input map[string]any) map[string]any {
	return s.place.Set(input)
}

// Recents returns the recently opened entries, newest first.
func (s *Shell) Recents() []map[string]any {
	return s.recents.List()
}

// AddRecent puts one opened entry first in the recent list.
func (s *Shell) AddRecent(entry map[string]any) []map[string]any {
	return s.recents.Add(entry)
}

// ClearRecents empties the recent list.
func (s *Shell) ClearRecents() []map[string]any {
	return s.recents.Clear()
}

// GamingPaths returns the shared games and emulators folders.
func (s *Shell) GamingPaths() map[string]any {
	return s.paths.Describe()
}

// SetGamingPath sets one shared folder directly (roms, emulators or pool).
func (s *Shell) SetGamingPath(kind, folder string) map[string]any {
	return s.paths.Apply(kind, folder)
}

// ChooseGamingPath shows the folder picker for a kind (roms, emulators or pool)
// and applies the choice.
func (s *Shell) ChooseGamingPath(kind string) map[string]any {
	title, button, start, ok := s.paths.Choose(kind)
	if !ok {
		return map[string]any{"ok": false, "error": "That is not a folder NetStar Launcher knows."}
	}
	if s.ChooseFolder == nil {
		return map[string]any{"ok": false, "error": "The folder picker is not available."}
	}
	folder, cancelled := s.ChooseFolder(title, button, start)
	if cancelled || folder == "" {
		return map[string]any{"ok": false, "cancelled": true}
	}
	return s.paths.Apply(kind, folder)
}

// RemoveGamingPool drops one pool folder from the shared paths.
func (s *Shell) RemoveGamingPool(folder string) map[string]any {
	return s.paths.RemovePool(folder)
}

// Media returns the Media Center library: the folders and the films found in
// them.
func (s *Shell) Media() media.Library {
	return s.media.Read()
}

// MediaRescan reads the media folders again and returns the library.
func (s *Shell) MediaRescan() media.Library {
	return s.media.Rescan()
}

// MediaAdd shows the folder picker and adds the chosen folders to the library.
func (s *Shell) MediaAdd() media.Library {
	return s.media.AddPicked()
}

// MediaRemove drops one folder from the library.
func (s *Shell) MediaRemove(folder string) media.Library {
	return s.media.Remove(folder)
}

// MediaPlay starts a film from the Media Center in NetStar Launcher's own
// player and puts the launcher away, as Electron did.
func (s *Shell) MediaPlay(file string) map[string]any {
	if strings.TrimSpace(file) == "" {
		return map[string]any{"ok": false, "error": "No film to play."}
	}
	item, ok := s.media.Find(file)
	if !ok {
		return map[string]any{"ok": false, "error": "That film is not in the media folders."}
	}
	if s.OpenMediaPlayer == nil {
		return map[string]any{"ok": false, "error": "The player is not available."}
	}
	result := s.OpenMediaPlayer(item)
	if result == nil {
		return map[string]any{"ok": false, "error": "That film cannot be played."}
	}
	if played, _ := result["ok"].(bool); played {
		s.Hide()
	}
	return result
}

// MediaPlayerCurrent returns the film on screen for the player page, or an
// empty map when none is open.
func (s *Shell) MediaPlayerCurrent() map[string]any {
	if s.PlayerCurrent == nil {
		return map[string]any{}
	}
	current := s.PlayerCurrent()
	if current == nil {
		return map[string]any{}
	}
	return current
}

// MediaPlayerState takes the playing state the player page reports.
func (s *Shell) MediaPlayerState(playing, ended bool) {
	if s.SetPlayerState != nil {
		s.SetPlayerState(playing, ended)
	}
}

// MediaPlayerFrame takes the picture of the film frame the player page sends
// for the phone's now-playing card. Only a small JPEG data URL is accepted.
func (s *Shell) MediaPlayerFrame(image string) {
	if s.SetPlayerFrame == nil {
		return
	}
	const prefix = "data:image/jpeg;base64,"
	if !strings.HasPrefix(image, prefix) {
		return
	}
	raw, err := base64.StdEncoding.DecodeString(strings.TrimPrefix(image, prefix))
	if err != nil || len(raw) == 0 || len(raw) > 512*1024 {
		return
	}
	s.SetPlayerFrame(raw)
}

// MediaPlayerClose closes the player window when the player page or the pad
// asks for it.
func (s *Shell) MediaPlayerClose() map[string]any {
	if s.CloseMediaPlayer != nil {
		s.CloseMediaPlayer()
	}
	return map[string]any{"ok": true, "open": false}
}

// Parental returns the PIN state and whether the Adult section is open.
func (s *Shell) Parental() map[string]any {
	return s.parental.State()
}

// SetParental sets, changes or removes the PIN, or moves the hide switch.
func (s *Shell) SetParental(input map[string]any) map[string]any {
	if input == nil {
		input = map[string]any{}
	}
	return s.parental.Save(input)
}

// UnlockParental opens the Adult section for this session after a correct PIN.
func (s *Shell) UnlockParental(pin string) map[string]any {
	return s.parental.Unlock(pin)
}

// CheckParental checks a PIN without opening the Adult section.
func (s *Shell) CheckParental(pin string) map[string]any {
	return s.parental.Check(pin)
}

// LockParental closes the Adult section again.
func (s *Shell) LockParental() map[string]any {
	return s.parental.Lock()
}

// Sites returns the Hubs, Web apps, shopping and Adult lists.
func (s *Shell) Sites() map[string]any {
	return s.sites.GetSites(s.adultOpen())
}

// AddSite adds a user website or web application.
func (s *Shell) AddSite(input map[string]any) map[string]any {
	return s.sites.AddSite(input, s.adultOpen())
}

// EditSite updates a user website or web application.
func (s *Shell) EditSite(id string, input map[string]any) map[string]any {
	return s.sites.EditSite(id, input, s.adultOpen())
}

// RemoveSite deletes a user website or web application.
func (s *Shell) RemoveSite(id string) map[string]any {
	return s.sites.RemoveSite(id)
}

// LaunchSite opens a site in a Brave app window.
func (s *Shell) LaunchSite(id string) map[string]any {
	return s.launched(s.sites.LaunchSite(id))
}

// PickIcon shows the image picker and returns the chosen picture as a data
// URL, kept at 256 pixels.
func (s *Shell) PickIcon() map[string]any {
	return s.pickImage("Choose an icon", "Use icon", 256, 0, 400000)
}

// Programs returns the shipped NetStar programs, permanent apps and user programs.
func (s *Shell) Programs() map[string]any {
	return s.programs.List(true)
}

// AddProgram picks a program file and adds it to programs.json.
func (s *Shell) AddProgram(name, category string) map[string]any {
	return s.programs.Add(name, category)
}

// EditProgram updates one user program.
func (s *Shell) EditProgram(id string, input map[string]any) map[string]any {
	return s.programs.Update(id, input)
}

// PickProgramTarget shows the file picker for the edit dialog.
func (s *Shell) PickProgramTarget() map[string]any {
	return s.programs.PickTarget()
}

// RemoveProgram deletes one user program.
func (s *Shell) RemoveProgram(id string) map[string]any {
	return s.programs.Remove(id)
}

// LaunchProgram starts a program or extension and puts the launcher away.
func (s *Shell) LaunchProgram(id string) map[string]any {
	return s.launched(s.programs.Launch(id))
}

// Extensions lists the user and family extension folders.
func (s *Shell) Extensions() []map[string]any {
	return s.extensions.List()
}

// Gaming returns installed launcher games and web games.
func (s *Shell) Gaming() map[string]any {
	return s.gaming.List(s.adultOpen())
}

// LaunchGame starts an installed launcher game or a web game.
func (s *Shell) LaunchGame(id string) map[string]any {
	return s.launched(s.gaming.Launch(id))
}

// MyGames returns the hand-added PC and web games.
func (s *Shell) MyGames() map[string]any {
	return s.games.List()
}

// GamePlatforms returns the platform choices for the game dialogs.
func (s *Shell) GamePlatforms() []map[string]any {
	return s.games.Platforms()
}

// AddPcGame picks a PC game file and adds it to games.json.
func (s *Shell) AddPcGame(name string, options map[string]any) map[string]any {
	return s.games.AddPc(name, options)
}

// AddWebGame adds a user web game.
func (s *Shell) AddWebGame(input map[string]any) map[string]any {
	return s.games.AddWeb(input)
}

// EditGame updates a user game entry.
func (s *Shell) EditGame(id string, input map[string]any) map[string]any {
	return s.games.Update(id, input)
}

// RemoveGame deletes a user game entry.
func (s *Shell) RemoveGame(id string) map[string]any {
	return s.games.Remove(id)
}

// LaunchMyGame starts a hand-added game and puts the launcher away.
func (s *Shell) LaunchMyGame(id string) map[string]any {
	return s.launched(s.games.Launch(id))
}

// RefreshGameArt re-runs the automatic cover lookup for one game.
func (s *Shell) RefreshGameArt(id string) map[string]any {
	return s.games.RefreshArt(id)
}

// RefreshMissingGameArt re-runs the automatic lookup for every game with no
// cover.
func (s *Shell) RefreshMissingGameArt() map[string]any {
	return s.games.RefreshMissingArt()
}

// ScrapeGame searches for a game cover for the manual picker.
func (s *Shell) ScrapeGame(id, query string) map[string]any {
	return s.games.Scrape(id, query)
}

// ApplyGameArt applies one picked cover to a game.
func (s *Shell) ApplyGameArt(id string, candidate map[string]any) map[string]any {
	return s.games.ApplyArt(id, candidate)
}

// Emulation returns the ROM library grouped by platform.
func (s *Shell) Emulation() map[string]any {
	return s.emulation.Scan()
}

// EmulationDetails returns the facts about one ROM file.
func (s *Shell) EmulationDetails(filePath string) map[string]any {
	return s.emulation.Details(filePath)
}

// EmulationManage returns the emulation settings: folders, BIOS, emulators and wiring.
func (s *Shell) EmulationManage() map[string]any {
	return s.emulation.Manage()
}

// WireEmulation sets the emulator for one platform.
func (s *Shell) WireEmulation(slug, id string) map[string]any {
	return s.emulation.Wire(slug, id)
}

// ChooseEmulationBios lets the user pick the BIOS folder.
func (s *Shell) ChooseEmulationBios() map[string]any {
	return s.emulation.ChooseBios()
}

// LaunchEmulation starts a ROM in its wired emulator.
func (s *Shell) LaunchEmulation(slug, romPath string) map[string]any {
	return s.emulation.Launch(slug, romPath)
}

// StartPad starts the controller bridge, loopback feed, pointer mapping and
// pad owner watch. The entry point connects the window callbacks before this
// call.
func (s *Shell) StartPad() map[string]any {
	callbacks := pad.RuntimeCallbacks{
		Injector:          platform.NewInjector(),
		Windowed:          s.windowed,
		EmitEvent:         s.emit,
		LauncherOpen:      s.LauncherOpen,
		ToggleWindow:      s.ToggleWindow,
		KeyboardOpen:      s.keyboardIsOpen,
		PanelOpen:         s.overlayPanelOpen,
		Fullscreen:        s.IsFullscreen,
		IsBraveForeground: s.IsBraveForeground,
		OnGuide: func() {
			s.ToggleMenu()
		},
		PadSample: s.handlePadSample,
		PlayerOpen: func() bool {
			return s.MediaPlayerOpen != nil && s.MediaPlayerOpen()
		},
		PlayerAction: func(action string) {
			if s.MediaPlayerAction != nil {
				s.MediaPlayerAction(action)
			}
		},
		PlayerClose: func() {
			if s.CloseMediaPlayer != nil {
				s.CloseMediaPlayer()
			}
		},
		ControllerChanged: s.syncMenuStyle,
	}
	if callbacks.LauncherOpen == nil {
		callbacks.LauncherOpen = func() bool { return false }
	}
	if callbacks.ToggleWindow == nil {
		callbacks.ToggleWindow = func() {}
	}
	if callbacks.Fullscreen == nil {
		callbacks.Fullscreen = platform.FullscreenAppInFront
	}
	result := s.pad.Start(callbacks)
	s.startPadChargeWatch()
	return result
}

// StopPad stops the pad layer and removes pad-feed.json.
func (s *Shell) StopPad() {
	if s.padChargeStop != nil {
		close(s.padChargeStop)
		s.padChargeStop = nil
	}
	s.pad.Stop()
}

// startPadChargeWatch raises a toast when a controller drops past 15, 10 or
// 5 percent. Charging or removing a pad starts its levels over.
func (s *Shell) startPadChargeWatch() {
	if s.padChargeStop != nil {
		return
	}
	stop := make(chan struct{})
	s.padChargeStop = stop
	go func() {
		said := map[string]int{}
		ticker := time.NewTicker(30 * time.Second)
		defer ticker.Stop()
		for {
			select {
			case <-stop:
				return
			case <-ticker.C:
			}
			pads := s.pad.Batteries()
			here := map[string]bool{}
			for _, pad := range pads {
				here[pad.Name] = true
				if pad.Percent == nil {
					continue
				}
				if pad.State == "charging" || pad.State == "full" || pad.State == "wired" {
					delete(said, pad.Name)
					continue
				}
				level := 0
				for _, limit := range []int{15, 10, 5} {
					if *pad.Percent <= limit {
						level = limit
						break
					}
				}
				if level == 0 {
					delete(said, pad.Name)
					continue
				}
				if previous, ok := said[pad.Name]; ok && level >= previous {
					continue
				}
				said[pad.Name] = level
				s.toasts.Show(toasts.Input{
					Title: "Controller battery low",
					Text:  fmt.Sprintf("%s: %d%% left.", pad.Name, *pad.Percent),
					Icon:  "battery_alert",
				})
			}
			for name := range said {
				if !here[name] {
					delete(said, name)
				}
			}
		}
	}()
}

// ToastCards returns the cards on screen for the toast page.
func (s *Shell) ToastCards() []map[string]any {
	return s.toasts.Cards()
}

// ToastActivate runs a notification's action and takes it away.
func (s *Shell) ToastActivate(id int) map[string]any {
	s.toasts.Activate(id)
	return map[string]any{"ok": true}
}

// StopToasts takes every card away at once on shutdown.
func (s *Shell) StopToasts() {
	s.toasts.Clear()
}

// Leds returns the saved lightbar colour and player dots for the connected
// controller, or the global fallback.
func (s *Shell) Leds() pad.Leds {
	return s.pad.CurrentLeds()
}

// SetLeds saves the lights for the connected controller and applies them.
func (s *Shell) SetLeds(input map[string]any) pad.Leds {
	return s.pad.SetLeds(input)
}

// LedCaps reports what the connected pad's player dots can do.
func (s *Shell) LedCaps() map[string]any {
	return s.pad.LedCaps()
}

// Triggers returns the saved DualSense trigger motor presets.
func (s *Shell) Triggers() pad.Triggers {
	return s.pad.CurrentTriggers()
}

// SetTriggers saves and applies both trigger motor presets.
func (s *Shell) SetTriggers(input map[string]any) pad.Triggers {
	return s.pad.SetTriggers(input)
}

// Pointer returns the cleaned pointer mapping settings.
func (s *Shell) Pointer() pad.PointerSettings {
	return s.pad.Pointer()
}

// SetPointer saves and applies the pointer mapping settings.
func (s *Shell) SetPointer(input map[string]any) pad.PointerSettings {
	return s.pad.SetPointer(input)
}

// Controller returns the controller bridge status.
func (s *Shell) Controller() pad.ControllerStatus {
	return s.pad.Controller()
}

// ControllerBattery returns the charge of up to four controllers.
func (s *Shell) ControllerBattery() []pad.Battery {
	return s.pad.Batteries()
}

// SetSettingsVisible is the page's layout signal: the settings sheet needs
// the whole display, so the shell lays the window out again.
func (s *Shell) SetSettingsVisible(visible bool) {
	s.mu.Lock()
	s.settingsVisible = visible
	settings, pin := s.settingsVisible, s.pinVisible
	s.mu.Unlock()
	if s.LayoutChanged != nil {
		s.LayoutChanged(settings, pin)
	}
}

// SetPinVisible is the page's layout signal: the PIN prompt needs the whole
// display, so the shell lays the window out again.
func (s *Shell) SetPinVisible(visible bool) {
	s.mu.Lock()
	s.pinVisible = visible
	settings, pin := s.settingsVisible, s.pinVisible
	s.mu.Unlock()
	if s.LayoutChanged != nil {
		s.LayoutChanged(settings, pin)
	}
}

// StartPhone starts the NetStar Remote server. A port already in use is
// reported by the error and by LinkState; the rest of the shell keeps working.
func (s *Shell) StartPhone() error {
	return s.phone.Start()
}

// StopPhone stops the NetStar Remote server and closes its phones.
func (s *Shell) StopPhone() {
	s.phone.Stop()
}

// LinkState returns the phone server's address, codes and status.
func (s *Shell) LinkState() map[string]any {
	return s.phone.State()
}

// LinkDevices returns the paired phones.
func (s *Shell) LinkDevices() []map[string]any {
	return s.phone.List()
}

// LinkNewCode makes a new pairing code.
func (s *Shell) LinkNewCode() map[string]any {
	return s.phone.RotateCode()
}

// LinkCheckApp checks for a newer phone app build.
func (s *Shell) LinkCheckApp() map[string]any {
	return s.phone.CheckApp()
}

// LinkRemove forgets one paired phone.
func (s *Shell) LinkRemove(id string) map[string]any {
	return s.phone.RemoveDevice(id)
}

// LinkRemoveAll forgets every paired phone.
func (s *Shell) LinkRemoveAll() map[string]any {
	return s.phone.RemoveAllDevices()
}

// LinkRename renames one paired phone.
func (s *Shell) LinkRename(id, name string) map[string]any {
	return s.phone.RenameDevice(id, name)
}

// LinkClipboard sends text (or the computer's clipboard) to the paired phones.
func (s *Shell) LinkClipboard(text string) map[string]any {
	return s.phone.SendClipboard(text)
}

// LinkPing pings the paired phones.
func (s *Shell) LinkPing() map[string]any {
	return s.phone.Ping()
}

// launched puts the launcher away after a successful start, as Electron does.
func (s *Shell) launched(result map[string]any) map[string]any {
	if result != nil {
		if ok, _ := result["ok"].(bool); ok {
			s.Hide()
		}
	}
	return result
}

// Hide puts the launcher away; the tray icon and hotkey bring it back.
func (s *Shell) Hide() {
	if s.HideWindow != nil {
		s.HideWindow()
	}
}

// Quit stops the launcher completely.
func (s *Shell) Quit() {
	if s.QuitApp != nil {
		s.QuitApp()
	}
}

// Log writes a page-side problem to the launcher's log.
func (s *Shell) Log(message string) {
	log.Printf("netstar page: %s", message)
}
