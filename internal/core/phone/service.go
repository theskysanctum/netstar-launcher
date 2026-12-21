// Package phone holds the portable NetStar Remote server: the small phone app
// served on the local network, its WebSocket protocol, pairing, paired device
// storage and clipboard, notification and ping relays.
//
// The package has no Electron or OS-input dependency. The shell connects the
// callbacks on Service (clipboard, theme, artwork, input injection and the
// launcher's own API map) when it starts the server.
package phone

import (
	"crypto/rand"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"math"
	"math/big"
	"net"
	"net/http"
	"net/url"
	"os"
	"regexp"
	"strings"
	"sync"
	"syscall"
	"time"

	"github.com/theskysanctum/netstar-launcher/internal/core/deps"
)

const (
	defaultHTTPPort      = 8787
	defaultDiscoveryPort = 8786
	maxText              = 64 * 1024
	replyMax             = 1000
	pairTries            = 5
	pairWaitMS           = 10 * 60 * 1000
	addressCheckInterval = 15 * time.Second
)

// Service is the NetStar Remote server. Create it with New, connect the
// callbacks you need, then call Start. Stop closes the server and its phones.
type Service struct {
	d *deps.Deps

	// Offline turns off the GitHub check for a newer phone app (tests and
	// offline use). It must be set before Start.
	Offline bool

	// ClipboardRead returns the computer's clipboard text, and ClipboardWrite
	// puts text on it. The shell connects these to the platform clipboard.
	ClipboardRead  func() string
	ClipboardWrite func(string)

	// Theme returns the launcher's colours and typeface for /theme.json, or nil.
	Theme func() any

	// Artwork returns the content type and bytes of the picture playing now
	// for /now-art. A nil callback, or empty bytes, answers 404.
	Artwork func() (contentType string, data []byte)

	// Inject sends a phone gesture to the input layer. kind is one of "move"
	// (dx, dy), "mouse" (button, down), "click" (button), "wheel" (amount),
	// "type" (text), "key" (vk) or "combo" (vk, modifiers). A nil callback
	// ignores gestures.
	Inject func(kind string, data map[string]any) error

	// OnDevices is called with the fresh device list when a phone connects,
	// drops, pairs, is forgotten or is renamed, or when the address or app
	// check changes.
	OnDevices func([]map[string]any)
	// OnClipboard is called with {device:{name}, text} when a phone sends text.
	OnClipboard func(map[string]any)
	// OnPing is called with {name} when a phone pings the computer.
	OnPing func(map[string]any)
	// OnNotify is called with {title, text, device:{id,name}} for a phone
	// notification.
	OnNotify func(map[string]any)
	// OnWarn is called with a problem the pane or log should know about.
	OnWarn func(string)

	lifeMu sync.Mutex

	mu            sync.Mutex
	running       bool
	startErr      string
	httpPort      int
	discoveryPort int
	boundPort     int
	code          string
	devices       []map[string]any
	peers         map[*peer]struct{}
	live          map[string]*peer
	wrongCodes    map[string]*pairAttempt
	localOnly     bool
	routed        string
	shownAddress  string
	pairQR        string
	appQR         string
	server        *http.Server
	listener      net.Listener
	discovery     *net.UDPConn
	stopCh        chan struct{}
	wg            sync.WaitGroup
	api           map[string]func(args ...any) any
	appMu         sync.Mutex
	inputFailed   bool
}

type pairAttempt struct {
	count int
	at    int64
	until int64
}

// New returns the phone server for the given folders and platform callbacks.
func New(d *deps.Deps) *Service {
	if d == nil {
		d = &deps.Deps{}
	}
	return &Service{
		d:             d,
		httpPort:      defaultHTTPPort,
		discoveryPort: defaultDiscoveryPort,
		devices:       make([]map[string]any, 0),
		peers:         make(map[*peer]struct{}),
		live:          make(map[string]*peer),
		wrongCodes:    make(map[string]*pairAttempt),
		api:           make(map[string]func(args ...any) any),
	}
}

// SetPorts changes the HTTP and discovery ports before Start. A port of 0
// picks a free port (the real port is then reported by State); a discovery
// port of 0 or less turns the UDP search off. Calls while the server is
// running are ignored.
func (s *Service) SetPorts(httpPort, discoveryPort int) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.running {
		return
	}
	s.httpPort = httpPort
	s.discoveryPort = discoveryPort
}

// SetAPI sets the methods a paired phone may call with {t:'call'}. The map is
// copied. "link.state" is always answered with State() when the map does not
// override it.
func (s *Service) SetAPI(api map[string]func(args ...any) any) {
	copyMap := make(map[string]func(args ...any) any, len(api))
	for name, fn := range api {
		if fn != nil {
			copyMap[name] = fn
		}
	}
	s.mu.Lock()
	s.api = copyMap
	s.mu.Unlock()
}

func (s *Service) emitDevices() {
	if callback := s.OnDevices; callback != nil {
		callback(s.List())
	}
}

func (s *Service) emitWarn(message string) {
	if callback := s.OnWarn; callback != nil {
		callback(message)
	}
}

func isLoopbackAddr(addr net.Addr) bool {
	tcp, ok := addr.(*net.TCPAddr)
	if !ok || tcp.IP == nil {
		return false
	}
	return tcp.IP.IsLoopback()
}

func (s *Service) portLocked() int {
	if s.running && s.boundPort > 0 {
		return s.boundPort
	}
	return s.httpPort
}

// addressLocked returns the address the phone should open. The routed address
// wins over any listed adapter, and the listed fallback skips virtual, VPN and
// loopback adapters.
func (s *Service) addressLocked() string {
	if s.routed != "" {
		return s.routed
	}
	return listedAddress()
}

var virtualAdapter = regexp.MustCompile(`(?i)virtualbox|vmware|hyper-?v|vethernet|tailscale|zerotier|loopback|bluetooth|wsl|docker|npcap`)

// listedAddress returns a private IPv4 address of a physical-looking adapter,
// or 127.0.0.1 when there is none.
func listedAddress() string {
	type candidate struct {
		name string
		ip   string
	}
	all := make([]candidate, 0)
	interfaces, err := net.Interfaces()
	if err != nil {
		return "127.0.0.1"
	}
	for _, iface := range interfaces {
		addrs, err := iface.Addrs()
		if err != nil {
			continue
		}
		for _, addr := range addrs {
			var ip net.IP
			switch value := addr.(type) {
			case *net.IPNet:
				ip = value.IP
			case *net.IPAddr:
				ip = value.IP
			}
			if ip == nil || ip.To4() == nil || ip.IsLoopback() || ip.IsUnspecified() {
				continue
			}
			if strings.HasPrefix(ip.String(), "169.254.") {
				continue
			}
			all = append(all, candidate{name: iface.Name, ip: ip.String()})
		}
	}
	candidates := make([]candidate, 0, len(all))
	for _, item := range all {
		if !virtualAdapter.MatchString(item.name) {
			candidates = append(candidates, item)
		}
	}
	if len(candidates) == 0 {
		candidates = all
	}
	private := regexp.MustCompile(`^(192\.168\.|10\.|172\.(1[6-9]|2[0-9]|3[01])\.)`)
	for _, item := range candidates {
		if private.MatchString(item.ip) {
			return item.ip
		}
	}
	if len(candidates) > 0 {
		return candidates[0].ip
	}
	return "127.0.0.1"
}

// probeAddress finds the address the network actually routes through. A UDP
// socket is connected without sending a packet; its local address is the one
// in use.
func probeAddress() string {
	conn, err := net.DialTimeout("udp4", "8.8.8.8:53", 800*time.Millisecond)
	if err != nil {
		return ""
	}
	defer conn.Close()
	if addr, ok := conn.LocalAddr().(*net.UDPAddr); ok && addr.IP != nil && !addr.IP.IsUnspecified() {
		return addr.IP.String()
	}
	return ""
}

func (s *Service) pageURLLocked() string {
	return fmt.Sprintf("http://%s:%d/", s.addressLocked(), s.portLocked())
}

func (s *Service) linkLocked() string {
	return "netstar-remote://pair?address=" + url.QueryEscape(s.pageURLLocked()) + "&code=" + s.code
}

func (s *Service) downloadURLLocked() string {
	return fmt.Sprintf("http://%s:%d/netstar-remote.apk", s.addressLocked(), s.portLocked())
}

func (s *Service) refreshQRLocked() {
	if !s.running || s.localOnly {
		s.pairQR = ""
		s.appQR = ""
		return
	}
	if image, err := qrDataURL(s.linkLocked()); err == nil {
		s.pairQR = image
	} else {
		logWarn("could not draw the pairing code: " + err.Error())
	}
	if image, err := qrDataURL(s.downloadURLLocked()); err == nil {
		s.appQR = image
	} else {
		logWarn("could not draw the app code: " + err.Error())
	}
}

// logWarn is used under s.mu where calling the OnWarn callback could call back
// into the service.
func logWarn(message string) {
	log.Printf("NetStar Remote: %s", message)
}

func randomCode() string {
	limit := big.NewInt(900000)
	if value, err := rand.Int(rand.Reader, limit); err == nil {
		return fmt.Sprintf("%d", value.Int64()+100000)
	}
	return fmt.Sprintf("%d", time.Now().UnixNano()%900000+100000)
}

func (s *Service) newCodeLocked() {
	s.code = randomCode()
	s.refreshQRLocked()
}

func (s *Service) addDeviceLocked(name string) map[string]any {
	device := map[string]any{
		"id":         newUUID(),
		"name":       name,
		"token":      newToken(),
		"lastSeen":   nil,
		"lastNotify": nil,
	}
	s.devices = append(s.devices, device)
	return device
}

func (s *Service) saveDevicesLocked() error {
	return s.saveDevices(s.devices)
}

func (s *Service) findDeviceLocked(id string) (map[string]any, int) {
	for index, device := range s.devices {
		if toString(device["id"]) == id {
			return device, index
		}
	}
	return nil, -1
}

func (s *Service) findDeviceByTokenLocked(token string) map[string]any {
	for _, device := range s.devices {
		if toString(device["token"]) == token {
			return device
		}
	}
	return nil
}

func (s *Service) listLocked() []map[string]any {
	list := make([]map[string]any, 0, len(s.devices))
	for _, device := range s.devices {
		id := toString(device["id"])
		connected := s.live[id]
		reachable := connected != nil
		address := ""
		var native, notifications any
		if connected != nil {
			address = connected.address
			if connected.native != nil {
				native = *connected.native
			}
			if connected.notifications != nil {
				notifications = *connected.notifications
			}
		}
		list = append(list, map[string]any{
			"id":            id,
			"name":          device["name"],
			"paired":        true,
			"reachable":     reachable,
			"address":       address,
			"lastSeen":      device["lastSeen"],
			"lastNotify":    device["lastNotify"],
			"native":        native,
			"notifications": notifications,
		})
	}
	return list
}

// List returns the paired phones with their live connection state.
func (s *Service) List() []map[string]any {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.listLocked()
}

// State returns everything Settings → Devices draws: the address, pairing code,
// links and QR images, the app build status and the paired phones. When the
// server is not running it also carries running=false and the error.
func (s *Service) State() map[string]any {
	s.mu.Lock()
	running := s.running
	startErr := s.startErr
	localOnly := s.localOnly
	port := s.portLocked()
	devices := s.listLocked()
	address := ""
	code := ""
	link := ""
	download := ""
	qr := ""
	appQR := ""
	if running && !localOnly {
		address = s.addressLocked()
		code = s.code
		link = s.linkLocked()
		download = s.downloadURLLocked()
		qr = s.pairQR
		appQR = s.appQR
	}
	s.mu.Unlock()

	meta := s.readAppMeta()
	return map[string]any{
		"localOnly":        localOnly,
		"address":          address,
		"port":             port,
		"code":             code,
		"link":             link,
		"download":         download,
		"appBuild":         toString(meta["tag"]),
		"appCheckedAt":     numberToInt64(meta["checkedAt"]),
		"appCheckFailedAt": numberToInt64(meta["failedAt"]),
		"appCheckWhy":      toString(meta["failedWhy"]),
		"qr":               qr,
		"appQr":            appQR,
		"devices":          devices,
		"running":          running,
		"error":            startErr,
	}
}

// RotateCode makes a new six-digit pairing code, redraws the QR code and
// returns the new state.
func (s *Service) RotateCode() map[string]any {
	s.mu.Lock()
	s.newCodeLocked()
	s.mu.Unlock()
	s.emitDevices()
	return s.State()
}

// CheckApp asks the release for a newer phone app now and returns the state.
// Offline skips the network call.
func (s *Service) CheckApp() map[string]any {
	if !s.Offline {
		_, _ = s.refreshApp(true)
	}
	s.emitDevices()
	return s.State()
}

// RemoveDevice forgets one paired phone.
func (s *Service) RemoveDevice(id string) map[string]any {
	s.mu.Lock()
	_, index := s.findDeviceLocked(id)
	if index < 0 {
		s.mu.Unlock()
		return s.State()
	}
	deviceID := toString(s.devices[index]["id"])
	s.devices = append(s.devices[:index], s.devices[index+1:]...)
	connected := s.live[deviceID]
	delete(s.live, deviceID)
	saveErr := s.saveDevicesLocked()
	s.mu.Unlock()

	if connected != nil {
		connected.send(map[string]any{"t": "expired"})
		s.mu.Lock()
		if connected.deviceID == deviceID {
			connected.deviceID = ""
		}
		s.mu.Unlock()
		s.dropPeer(connected)
	}
	if saveErr != nil {
		s.emitWarn(fmt.Sprintf("could not save the paired phones: %v", saveErr))
	}
	s.emitDevices()
	return s.State()
}

// RemoveAllDevices forgets every paired phone, telling each open phone so it
// pairs again instead of retrying a dropped token.
func (s *Service) RemoveAllDevices() map[string]any {
	s.mu.Lock()
	devices := s.devices
	s.devices = make([]map[string]any, 0)
	connectedPeers := make([]*peer, 0, len(devices))
	for _, device := range devices {
		id := toString(device["id"])
		if connected := s.live[id]; connected != nil {
			connectedPeers = append(connectedPeers, connected)
			if connected.deviceID == id {
				connected.deviceID = ""
			}
		}
		delete(s.live, id)
	}
	saveErr := s.saveDevicesLocked()
	s.mu.Unlock()

	for _, connected := range connectedPeers {
		connected.send(map[string]any{"t": "expired"})
		s.dropPeer(connected)
	}
	if saveErr != nil {
		s.emitWarn(fmt.Sprintf("could not save the paired phones: %v", saveErr))
	}
	s.emitDevices()
	return s.State()
}

// RenameDevice changes a paired phone's name, keeping its token, history and
// open connection.
func (s *Service) RenameDevice(id, name string) map[string]any {
	s.mu.Lock()
	device, index := s.findDeviceLocked(id)
	if index < 0 {
		s.mu.Unlock()
		return s.State()
	}
	wanted := cleanDeviceName(name)
	if wanted == "" {
		s.mu.Unlock()
		return s.State()
	}
	device["name"] = wanted
	connected := s.live[toString(device["id"])]
	saveErr := s.saveDevicesLocked()
	s.mu.Unlock()

	if connected != nil {
		connected.send(map[string]any{"t": "renamed", "name": wanted})
	}
	if saveErr != nil {
		s.emitWarn(fmt.Sprintf("could not save the paired phones: %v", saveErr))
	}
	s.emitDevices()
	return s.State()
}

// Reply sends an answer to a phone's notification.
func (s *Service) Reply(deviceID, title, text string) map[string]any {
	s.mu.Lock()
	device, index := s.findDeviceLocked(deviceID)
	if index < 0 {
		s.mu.Unlock()
		return map[string]any{"ok": false, "reason": "That phone is not paired any more."}
	}
	id := toString(device["id"])
	name := toString(device["name"])
	connected := s.live[id]
	s.mu.Unlock()
	if connected == nil {
		return map[string]any{"ok": false, "reason": fmt.Sprintf("%s is not connected right now.", name)}
	}
	body := sliceRunes(strings.TrimSpace(text), replyMax)
	if body == "" {
		return map[string]any{"ok": false, "reason": "Type a reply first."}
	}
	connected.send(map[string]any{"t": "reply", "title": sliceRunes(title, 64), "text": body})
	return map[string]any{"ok": true, "name": name}
}

// SendClipboard sends text to every connected phone. Empty text sends the
// computer's own clipboard. The answer carries how many phones received it.
func (s *Service) SendClipboard(text string) map[string]any {
	if text == "" && s.ClipboardRead != nil {
		text = s.ClipboardRead()
	}
	value := sliceRunes(text, maxText)
	if value == "" {
		return map[string]any{"sent": 0}
	}
	s.mu.Lock()
	targets := make([]*peer, 0, len(s.devices))
	for _, device := range s.devices {
		if connected := s.live[toString(device["id"])]; connected != nil {
			targets = append(targets, connected)
		}
	}
	s.mu.Unlock()
	sent := 0
	for _, connected := range targets {
		connected.send(map[string]any{"t": "clip", "text": value})
		sent++
	}
	return map[string]any{"sent": sent}
}

// Ping sends a ping to every connected phone and returns how many got it.
func (s *Service) Ping() map[string]any {
	s.mu.Lock()
	targets := make([]*peer, 0, len(s.devices))
	for _, device := range s.devices {
		if connected := s.live[toString(device["id"])]; connected != nil {
			targets = append(targets, connected)
		}
	}
	s.mu.Unlock()
	sent := 0
	for _, connected := range targets {
		connected.send(map[string]any{"t": "ping"})
		sent++
	}
	return map[string]any{"sent": sent}
}

// Start loads the paired phones, binds the HTTP port and the phone-search
// port, and starts serving. It returns a clear error when the HTTP port is in
// use; State reports the same error. Discovery failure only turns the search
// off.
func (s *Service) Start() error {
	s.lifeMu.Lock()
	defer s.lifeMu.Unlock()

	s.mu.Lock()
	if s.running {
		s.mu.Unlock()
		return nil
	}
	wantedPort := s.httpPort
	s.mu.Unlock()

	address := fmt.Sprintf("0.0.0.0:%d", wantedPort)
	listener, err := net.Listen("tcp4", address)
	if err != nil {
		message := err.Error()
		if isAddressInUse(err) {
			message = fmt.Sprintf("port %d is already in use", wantedPort)
		}
		s.mu.Lock()
		s.running = false
		s.startErr = message
		s.mu.Unlock()
		s.emitWarn(message)
		return errors.New(message)
	}
	actualPort := 0
	if tcp, ok := listener.Addr().(*net.TCPAddr); ok {
		actualPort = tcp.Port
	}

	s.mu.Lock()
	if s.boundPort != 0 {
		s.boundPort = 0
	}
	s.devices = s.loadDevices()
	s.listener = listener
	s.boundPort = actualPort
	s.localOnly = isLoopbackAddr(listener.Addr())
	s.routed = probeAddress()
	s.shownAddress = s.addressLocked()
	s.pairQR = ""
	s.appQR = ""
	s.server = newHTTPServer(s)
	s.stopCh = make(chan struct{})
	s.running = true
	s.startErr = ""
	s.newCodeLocked()
	stopCh := s.stopCh
	server := s.server
	s.wg.Add(1)
	s.mu.Unlock()

	go func() {
		defer s.wg.Done()
		if err := server.Serve(listener); err != nil && !errors.Is(err, http.ErrServerClosed) {
			// A closed listener is the normal stop; another error is logged.
			logWarn(fmt.Sprintf("the phone server stopped: %v", err))
		}
	}()

	if !s.localOnly {
		// Look the address up again so a new lease or network never leaves the
		// code pointing at the old one.
		s.wg.Add(1)
		go s.addressLoop(stopCh)
	}
	s.startDiscovery()
	s.emitDevices()
	if !s.localOnly && !s.Offline {
		go s.lookForNewerApp()
	}
	return nil
}

// Stop closes the phone server, the phone search, open phone sockets and the
// background loops.
func (s *Service) Stop() {
	s.lifeMu.Lock()
	defer s.lifeMu.Unlock()

	s.mu.Lock()
	if !s.running && s.server == nil {
		s.mu.Unlock()
		return
	}
	s.running = false
	server := s.server
	s.server = nil
	s.listener = nil
	discovery := s.discovery
	s.discovery = nil
	stopCh := s.stopCh
	s.stopCh = nil
	peers := make([]*peer, 0, len(s.peers))
	for connected := range s.peers {
		peers = append(peers, connected)
	}
	s.mu.Unlock()

	if stopCh != nil {
		close(stopCh)
	}
	if discovery != nil {
		_ = discovery.Close()
	}
	for _, connected := range peers {
		s.dropPeer(connected)
	}
	if server != nil {
		_ = server.Close()
	}
	s.wg.Wait()

	s.mu.Lock()
	s.boundPort = 0
	s.localOnly = false
	s.live = make(map[string]*peer)
	s.pairQR = ""
	s.appQR = ""
	s.mu.Unlock()
}

func (s *Service) addressLoop(stopCh <-chan struct{}) {
	defer s.wg.Done()
	ticker := time.NewTicker(addressCheckInterval)
	defer ticker.Stop()
	for {
		select {
		case <-stopCh:
			return
		case <-ticker.C:
			s.refreshAddress()
		}
	}
}

// refreshAddress looks the address up again and redraws the codes when it
// moved. The pane is told so the address field follows too.
func (s *Service) refreshAddress() {
	s.applyAddress(probeAddress())
}

// applyAddress sets the routed address and refreshes the codes if the shown
// address changed.
func (s *Service) applyAddress(routed string) {
	s.mu.Lock()
	s.routed = routed
	if s.localOnly {
		s.mu.Unlock()
		return
	}
	current := s.addressLocked()
	if current == s.shownAddress {
		s.mu.Unlock()
		return
	}
	s.shownAddress = current
	s.refreshQRLocked()
	port := s.portLocked()
	s.mu.Unlock()
	logWarn(fmt.Sprintf("now http://%s:%d", current, port))
	s.emitDevices()
}

// isAddressInUse recognises the busy-port error on every OS. On Windows the
// error message says "Only one usage of each socket address ... is normally
// permitted" rather than "address already in use".
func isAddressInUse(err error) bool {
	if errors.Is(err, syscall.EADDRINUSE) {
		return true
	}
	message := strings.ToLower(err.Error())
	return strings.Contains(message, "address already in use") ||
		strings.Contains(message, "only one usage of each socket address") ||
		strings.Contains(message, "eaddrinuse")
}

// helpers shared by the server and the peer protocol.

func toString(value any) string {
	switch typed := value.(type) {
	case string:
		return typed
	case nil:
		return ""
	case float64:
		return fmt.Sprintf("%v", typed)
	case bool:
		if typed {
			return "true"
		}
		return "false"
	default:
		return fmt.Sprint(typed)
	}
}

func numberToInt64(value any) int64 {
	switch typed := value.(type) {
	case float64:
		return int64(typed)
	case int64:
		return typed
	case int:
		return int64(typed)
	case json.Number:
		if n, err := typed.Int64(); err == nil {
			return n
		}
	}
	return 0
}

func toFloat(value any) float64 {
	switch typed := value.(type) {
	case float64:
		return typed
	case int:
		return float64(typed)
	case int64:
		return float64(typed)
	case json.Number:
		if n, err := typed.Float64(); err == nil {
			return n
		}
	}
	return 0
}

func truthy(value any) bool {
	switch typed := value.(type) {
	case bool:
		return typed
	case float64:
		return typed != 0
	case int:
		return typed != 0
	case string:
		return typed != ""
	case nil:
		return false
	}
	return true
}

func toBool(value any) bool {
	if b, ok := value.(bool); ok {
		return b
	}
	return false
}

func clamp(value any, min, max int) int {
	n := int(math.Round(toFloat(value)))
	if n < min {
		return min
	}
	if n > max {
		return max
	}
	return n
}

func sliceRunes(text string, limit int) string {
	if limit <= 0 {
		return ""
	}
	runes := []rune(text)
	if len(runes) <= limit {
		return text
	}
	return string(runes[:limit])
}

func cleanDeviceName(name string) string {
	cleaned := make([]rune, 0, len(name))
	for _, r := range name {
		if r < 0x20 {
			continue
		}
		cleaned = append(cleaned, r)
	}
	return sliceRunes(strings.TrimSpace(string(cleaned)), 40)
}

func isoNow() string {
	return time.Now().UTC().Format("2006-01-02T15:04:05.000Z")
}

func hostName() string {
	name, err := os.Hostname()
	if err != nil {
		return "computer"
	}
	return name
}
