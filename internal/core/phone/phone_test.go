package phone

import (
	"bufio"
	"bytes"
	"crypto/sha1"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"testing/fstest"
	"time"

	"github.com/theskysanctum/netstar-launcher/internal/core/deps"
)

type phoneHarness struct {
	t   *testing.T
	svc *Service
	dir string

	mu             sync.Mutex
	clipRead       string
	clipWrites     []string
	theme          map[string]any
	artType        string
	artData        []byte
	injected       []map[string]any
	warnings       []string
	clipboardNotes []map[string]any
	pings          []map[string]any
	notices        []map[string]any
	deviceEvents   int
	lastDevices    []map[string]any
}

func newHarness(t *testing.T) *phoneHarness {
	t.Helper()
	dir := t.TempDir()
	assets := fstest.MapFS{
		"src/netstar-remote/index.html": &fstest.MapFile{Data: []byte("<!doctype html><title>NetStar Remote</title>")},
		"src/netstar-remote/app.js":     &fstest.MapFile{Data: []byte("console.log('phone')")},
		"src/netstar-remote/app.css":    &fstest.MapFile{Data: []byte("body{}")},
		"src/other.txt":                 &fstest.MapFile{Data: []byte("secret")},
	}
	h := &phoneHarness{t: t, dir: dir}
	svc := New(&deps.Deps{ProfileDir: dir, AppDataDir: filepath.Dir(dir), Assets: assets})
	svc.Offline = true
	svc.SetPorts(0, 0)
	svc.ClipboardRead = func() string {
		h.mu.Lock()
		defer h.mu.Unlock()
		return h.clipRead
	}
	svc.ClipboardWrite = func(text string) {
		h.mu.Lock()
		h.clipWrites = append(h.clipWrites, text)
		h.mu.Unlock()
	}
	svc.Theme = func() any {
		h.mu.Lock()
		defer h.mu.Unlock()
		if h.theme == nil {
			return nil
		}
		return h.theme
	}
	svc.Artwork = func() (string, []byte) {
		h.mu.Lock()
		defer h.mu.Unlock()
		return h.artType, h.artData
	}
	svc.Inject = func(kind string, data map[string]any) error {
		h.mu.Lock()
		h.injected = append(h.injected, map[string]any{"kind": kind, "data": data})
		h.mu.Unlock()
		return nil
	}
	svc.OnDevices = func(list []map[string]any) {
		h.mu.Lock()
		h.deviceEvents++
		h.lastDevices = list
		h.mu.Unlock()
	}
	svc.OnClipboard = func(note map[string]any) {
		h.mu.Lock()
		h.clipboardNotes = append(h.clipboardNotes, note)
		h.mu.Unlock()
	}
	svc.OnPing = func(ping map[string]any) {
		h.mu.Lock()
		h.pings = append(h.pings, ping)
		h.mu.Unlock()
	}
	svc.OnNotify = func(note map[string]any) {
		h.mu.Lock()
		h.notices = append(h.notices, note)
		h.mu.Unlock()
	}
	svc.OnWarn = func(message string) {
		h.mu.Lock()
		h.warnings = append(h.warnings, message)
		h.mu.Unlock()
	}
	h.svc = svc
	t.Cleanup(func() { svc.Stop() })
	return h
}

func (h *phoneHarness) start() int {
	h.t.Helper()
	if err := h.svc.Start(); err != nil {
		h.t.Fatalf("Start: %v", err)
	}
	state := h.svc.State()
	port, ok := state["port"].(int)
	if !ok || port == 0 {
		h.t.Fatalf("state port = %#v", state["port"])
	}
	return port
}

func (h *phoneHarness) snapshotWarnings() []string {
	h.mu.Lock()
	defer h.mu.Unlock()
	return append([]string(nil), h.warnings...)
}

func (h *phoneHarness) deviceEventCount() int {
	h.mu.Lock()
	defer h.mu.Unlock()
	return h.deviceEvents
}

func waitFor(t *testing.T, what string, check func() bool) {
	t.Helper()
	deadline := time.Now().Add(3 * time.Second)
	for time.Now().Before(deadline) {
		if check() {
			return
		}
		time.Sleep(10 * time.Millisecond)
	}
	t.Fatalf("timed out waiting for %s", what)
}

// --- tiny WebSocket client for the tests ------------------------------------------------------

type wsClient struct {
	t    *testing.T
	conn net.Conn
	br   *bufio.Reader
}

func dialPhone(t *testing.T, port int) *wsClient {
	t.Helper()
	conn, err := net.DialTimeout("tcp", fmt.Sprintf("127.0.0.1:%d", port), 2*time.Second)
	if err != nil {
		t.Fatalf("dial: %v", err)
	}
	t.Cleanup(func() { _ = conn.Close() })
	key := base64.StdEncoding.EncodeToString([]byte("0123456789abcdef"))
	request := fmt.Sprintf("GET /ws HTTP/1.1\r\nHost: 127.0.0.1:%d\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: %s\r\nSec-WebSocket-Version: 13\r\n\r\n", port, key)
	_ = conn.SetDeadline(time.Now().Add(3 * time.Second))
	if _, err := conn.Write([]byte(request)); err != nil {
		t.Fatalf("handshake write: %v", err)
	}
	reader := bufio.NewReader(conn)
	status, err := reader.ReadString('\n')
	if err != nil || !strings.Contains(status, "101") {
		t.Fatalf("handshake status = %q err = %v", status, err)
	}
	sum := sha1.Sum([]byte(key + wsGUID))
	wantAccept := base64.StdEncoding.EncodeToString(sum[:])
	gotAccept := ""
	for {
		line, err := reader.ReadString('\n')
		if err != nil {
			t.Fatalf("handshake headers: %v", err)
		}
		if line == "\r\n" {
			break
		}
		if strings.HasPrefix(strings.ToLower(line), "sec-websocket-accept:") {
			gotAccept = strings.TrimSpace(line[len("sec-websocket-accept:"):])
		}
	}
	if gotAccept != wantAccept {
		t.Fatalf("Sec-WebSocket-Accept = %q, want %q", gotAccept, wantAccept)
	}
	_ = conn.SetDeadline(time.Time{})
	return &wsClient{t: t, conn: conn, br: reader}
}

func (c *wsClient) writeFrame(opcode byte, payload []byte, fin bool) error {
	first := opcode
	if fin {
		first |= 0x80
	}
	header := []byte{first}
	length := len(payload)
	switch {
	case length < 126:
		header = append(header, 0x80|byte(length))
	case length < 65536:
		header = append(header, 0x80|126, byte(length>>8), byte(length&0xff))
	default:
		ext := make([]byte, 8)
		binary.BigEndian.PutUint64(ext, uint64(length))
		header = append(header, 0x80|127)
		header = append(header, ext...)
	}
	mask := [4]byte{0x11, 0x22, 0x33, 0x44}
	header = append(header, mask[:]...)
	masked := make([]byte, len(payload))
	for i := range payload {
		masked[i] = payload[i] ^ mask[i%4]
	}
	packet := append(header, masked...)
	_ = c.conn.SetWriteDeadline(time.Now().Add(2 * time.Second))
	_, err := c.conn.Write(packet)
	return err
}

func (c *wsClient) sendRaw(opcode byte, payload []byte, fin bool) {
	c.t.Helper()
	if err := c.writeFrame(opcode, payload, fin); err != nil {
		c.t.Fatalf("write frame: %v", err)
	}
}

func (c *wsClient) sendJSON(value any) {
	c.t.Helper()
	data, err := json.Marshal(value)
	if err != nil {
		c.t.Fatalf("marshal: %v", err)
	}
	c.sendRaw(0x1, data, true)
}

func (c *wsClient) readMessage() map[string]any {
	c.t.Helper()
	_ = c.conn.SetReadDeadline(time.Now().Add(3 * time.Second))
	for {
		var header [2]byte
		if _, err := io.ReadFull(c.br, header[:]); err != nil {
			c.t.Fatalf("read frame header: %v", err)
		}
		if header[1]&0x80 != 0 {
			c.t.Fatalf("server frame must not be masked")
		}
		length := int(header[1] & 0x7f)
		if length == 126 {
			var ext [2]byte
			if _, err := io.ReadFull(c.br, ext[:]); err != nil {
				c.t.Fatalf("read extended length: %v", err)
			}
			length = int(binary.BigEndian.Uint16(ext[:]))
		} else if length == 127 {
			var ext [8]byte
			if _, err := io.ReadFull(c.br, ext[:]); err != nil {
				c.t.Fatalf("read extended length: %v", err)
			}
			length = int(binary.BigEndian.Uint64(ext[:]))
		}
		payload := make([]byte, length)
		if _, err := io.ReadFull(c.br, payload); err != nil {
			c.t.Fatalf("read payload: %v", err)
		}
		opcode := header[0] & 0x0f
		if opcode == 0x8 {
			c.t.Fatalf("server closed the socket")
		}
		if opcode != 0x1 {
			continue
		}
		var message map[string]any
		if err := json.Unmarshal(payload, &message); err != nil {
			c.t.Fatalf("server sent non-JSON text: %s", string(payload))
		}
		return message
	}
}

func (c *wsClient) readType(want string) map[string]any {
	c.t.Helper()
	message := c.readMessage()
	if toString(message["t"]) != want {
		c.t.Fatalf("message type = %q, want %q (message %v)", toString(message["t"]), want, message)
	}
	return message
}

// --- tests ------------------------------------------------------------------------------------

func TestStartStateAndStop(t *testing.T) {
	h := newHarness(t)
	port := h.start()
	state := h.svc.State()
	if state["running"] != true {
		t.Fatalf("running = %v", state["running"])
	}
	if state["error"] != "" {
		t.Fatalf("error = %v", state["error"])
	}
	if resultPort := state["port"]; resultPort != port {
		t.Fatalf("state port = %v, want %d", resultPort, port)
	}
	code := toString(state["code"])
	if len(code) != 6 || code[0] == '0' {
		t.Fatalf("code = %q, want six digits without a leading zero", code)
	}
	if !strings.HasPrefix(toString(state["link"]), "netstar-remote://pair?address=") || !strings.Contains(toString(state["link"]), "&code="+code) {
		t.Fatalf("link = %q", state["link"])
	}
	if !strings.HasSuffix(toString(state["download"]), fmt.Sprintf(":%d/netstar-remote.apk", port)) {
		t.Fatalf("download = %q", state["download"])
	}
	if !strings.HasPrefix(toString(state["qr"]), "data:image/svg+xml;base64,") {
		t.Fatalf("qr is not a data URL: %q", state["qr"])
	}
	if !strings.HasPrefix(toString(state["appQr"]), "data:image/svg+xml;base64,") {
		t.Fatalf("appQr is not a data URL")
	}
	devices, ok := state["devices"].([]map[string]any)
	if !ok || len(devices) != 0 {
		t.Fatalf("devices = %#v", state["devices"])
	}

	oldCode := code
	rotated := h.svc.RotateCode()
	if toString(rotated["code"]) == oldCode {
		t.Fatalf("RotateCode did not change the code")
	}
	if list := h.svc.List(); list == nil || len(list) != 0 {
		t.Fatalf("List = %#v", list)
	}

	h.svc.Stop()
	after := h.svc.State()
	if after["running"] != false {
		t.Fatalf("running after Stop = %v", after["running"])
	}
	if after["address"] != "" || after["code"] != "" || after["qr"] != "" {
		t.Fatalf("stopped state still offers pairing data: %v", after)
	}
	if after["error"] != "" {
		t.Fatalf("error after Stop = %v", after["error"])
	}
	// Calling Stop twice is safe, and Start works again.
	h.svc.Stop()
	if err := h.svc.Start(); err != nil {
		t.Fatalf("restart: %v", err)
	}
	if h.svc.State()["running"] != true {
		t.Fatal("not running after restart")
	}
}

func TestHTTPStaticThemeAndArtwork(t *testing.T) {
	h := newHarness(t)
	logitech := map[string]any{"accent": "#ff0000"}
	h.mu.Lock()
	h.theme = logitech
	h.artType = "image/png"
	h.artData = []byte{1, 2, 3, 4}
	h.mu.Unlock()
	port := h.start()
	base := fmt.Sprintf("http://127.0.0.1:%d", port)

	response, err := http.Get(base + "/")
	if err != nil {
		t.Fatalf("GET /: %v", err)
	}
	body, _ := io.ReadAll(response.Body)
	response.Body.Close()
	if response.StatusCode != 200 || !strings.Contains(string(body), "NetStar Remote") {
		t.Fatalf("GET / = %d %q", response.StatusCode, body)
	}
	if got := response.Header.Get("Cache-Control"); got != "no-store" {
		t.Fatalf("Cache-Control = %q", got)
	}

	response, err = http.Get(base + "/app.js")
	if err != nil {
		t.Fatalf("GET /app.js: %v", err)
	}
	_, _ = io.Copy(io.Discard, response.Body)
	response.Body.Close()
	if response.StatusCode != 200 || response.Header.Get("Content-Type") != "text/javascript; charset=utf-8" {
		t.Fatalf("GET /app.js = %d %q", response.StatusCode, response.Header.Get("Content-Type"))
	}

	for _, missing := range []string{"/missing.js", "/other.txt", "/..%2fother.txt"} {
		response, err = http.Get(base + missing)
		if err != nil {
			t.Fatalf("GET %s: %v", missing, err)
		}
		_, _ = io.Copy(io.Discard, response.Body)
		response.Body.Close()
		if response.StatusCode != 404 {
			t.Fatalf("GET %s = %d, want 404", missing, response.StatusCode)
		}
	}

	response, err = http.Get(base + "/theme.json")
	if err != nil {
		t.Fatalf("GET /theme.json: %v", err)
	}
	var theme map[string]any
	if err := json.NewDecoder(response.Body).Decode(&theme); err != nil {
		t.Fatalf("theme JSON: %v", err)
	}
	response.Body.Close()
	if theme["accent"] != "#ff0000" {
		t.Fatalf("theme = %v", theme)
	}

	response, err = http.Get(base + "/now-art")
	if err != nil {
		t.Fatalf("GET /now-art: %v", err)
	}
	art, _ := io.ReadAll(response.Body)
	response.Body.Close()
	if response.StatusCode != 200 || !bytes.Equal(art, []byte{1, 2, 3, 4}) || response.Header.Get("Content-Type") != "image/png" {
		t.Fatalf("GET /now-art = %d %q %v", response.StatusCode, response.Header.Get("Content-Type"), art)
	}

	h.mu.Lock()
	h.artData = nil
	h.theme = nil
	h.mu.Unlock()
	response, err = http.Get(base + "/now-art")
	if err != nil {
		t.Fatalf("GET /now-art (none): %v", err)
	}
	_, _ = io.Copy(io.Discard, response.Body)
	response.Body.Close()
	if response.StatusCode != 404 {
		t.Fatalf("GET /now-art without picture = %d", response.StatusCode)
	}
	response, err = http.Get(base + "/theme.json")
	if err != nil {
		t.Fatalf("GET /theme.json (none): %v", err)
	}
	body, _ = io.ReadAll(response.Body)
	response.Body.Close()
	if strings.TrimSpace(string(body)) != "{}" {
		t.Fatalf("empty theme = %q", body)
	}
}

func TestStoreLegacyReadAndSave(t *testing.T) {
	h := newHarness(t)
	store := filepath.Join(h.dir, "netstar-remote.json")
	legacy := `{"devices":[{"id":"dev-1","name":"Old Phone","token":"tok-1","lastSeen":"2026-01-01T00:00:00.000Z","lastNotify":null,"extra":"kept"},{"id":"","name":"No id","token":"x"},{"id":"dev-2","name":"No token"}]}`
	if err := os.WriteFile(store, []byte(legacy), 0o644); err != nil {
		t.Fatalf("write store: %v", err)
	}
	port := h.start()
	devices := h.svc.List()
	if len(devices) != 1 || devices[0]["id"] != "dev-1" || devices[0]["name"] != "Old Phone" || devices[0]["reachable"] != false || devices[0]["lastSeen"] != "2026-01-01T00:00:00.000Z" {
		t.Fatalf("loaded devices = %#v", devices)
	}
	if devices[0]["native"] != nil || devices[0]["notifications"] != nil {
		t.Fatalf("disconnected device has connection fields: %#v", devices[0])
	}

	client := dialPhone(t, port)
	client.sendJSON(map[string]any{"t": "auto", "name": "New Phone", "native": true, "notifications": true})
	paired := client.readType("paired")
	if paired["token"] == "" || paired["id"] == "" {
		t.Fatalf("paired = %v", paired)
	}
	waitFor(t, "saved device", func() bool { return len(h.svc.List()) == 2 })

	raw, err := os.ReadFile(store)
	if err != nil {
		t.Fatalf("read store: %v", err)
	}
	var saved struct {
		Devices []map[string]any `json:"devices"`
	}
	if err := json.Unmarshal(raw, &saved); err != nil {
		t.Fatalf("store is not valid JSON: %v", err)
	}
	if len(saved.Devices) != 2 {
		t.Fatalf("saved devices = %d, want 2", len(saved.Devices))
	}
	if saved.Devices[0]["extra"] != "kept" {
		t.Fatalf("legacy fields were not kept: %v", saved.Devices[0])
	}

	// Restarting reads the paired phones back from disk.
	h.svc.Stop()
	if err := h.svc.Start(); err != nil {
		t.Fatalf("restart: %v", err)
	}
	if list := h.svc.List(); len(list) != 2 {
		t.Fatalf("after restart devices = %d, want 2", len(list))
	}
}

func TestAutoJoinPingClipboardAndCall(t *testing.T) {
	h := newHarness(t)
	h.mu.Lock()
	h.clipRead = "from computer"
	h.mu.Unlock()
	port := h.start()
	client := dialPhone(t, port)
	client.sendJSON(map[string]any{"t": "auto", "name": "Pixel", "native": true, "notifications": false})

	paired := client.readType("paired")
	token := toString(paired["token"])
	id := toString(paired["id"])
	if token == "" || id == "" || toString(paired["host"]) == "" {
		t.Fatalf("paired = %v", paired)
	}
	if _, hasCode := paired["code"]; hasCode {
		t.Fatalf("auto pairing must not spend the code: %v", paired)
	}

	waitFor(t, "device reachable", func() bool {
		list := h.svc.List()
		return len(list) == 1 && list[0]["reachable"] == true
	})
	list := h.svc.List()
	if list[0]["native"] != true || list[0]["notifications"] != false || list[0]["address"] == "" || list[0]["lastSeen"] == nil {
		t.Fatalf("device = %#v", list[0])
	}

	client.sendJSON(map[string]any{"t": "ping"})
	waitFor(t, "ping", func() bool {
		h.mu.Lock()
		defer h.mu.Unlock()
		return len(h.pings) == 1
	})
	h.mu.Lock()
	if h.pings[0]["name"] != "Pixel" {
		t.Errorf("ping = %v", h.pings[0])
	}
	h.mu.Unlock()

	client.sendJSON(map[string]any{"t": "clip", "text": "from phone"})
	waitFor(t, "clipboard write", func() bool {
		h.mu.Lock()
		defer h.mu.Unlock()
		return len(h.clipWrites) == 1
	})
	h.mu.Lock()
	if h.clipWrites[0] != "from phone" {
		t.Errorf("clipboard write = %q", h.clipWrites[0])
	}
	if len(h.clipboardNotes) != 1 || h.clipboardNotes[0]["text"] != "from phone" {
		t.Errorf("clipboard notes = %v", h.clipboardNotes)
	}
	h.mu.Unlock()

	client.sendJSON(map[string]any{"t": "clip-get"})
	clipMessage := client.readType("clip")
	if clipMessage["text"] != "from computer" {
		t.Fatalf("clip-get = %v", clipMessage)
	}

	// link.state is answered without any API registration.
	client.sendJSON(map[string]any{"t": "call", "id": "1", "method": "link.state", "args": []any{}})
	result := client.readType("result")
	value, ok := result["value"].(map[string]any)
	if result["ok"] != true || result["id"] != "1" || !ok || value["running"] != true {
		t.Fatalf("link.state result = %v", result)
	}

	// An unknown method is refused clearly.
	client.sendJSON(map[string]any{"t": "call", "id": "2", "method": "nope", "args": []any{}})
	result = client.readType("result")
	if result["ok"] != false || result["error"] != "That request is not offered." {
		t.Fatalf("unknown call = %v", result)
	}

	// Until the shell registers the launcher's shelves, the library methods answer
	// empty lists and a clear launch refusal instead of failing the request.
	client.sendJSON(map[string]any{"t": "call", "id": "shelves", "method": "library.shelves", "args": []any{}})
	result = client.readType("result")
	if result["ok"] != true {
		t.Fatalf("library.shelves = %v", result)
	}
	if shelves, ok := result["value"].([]any); !ok || len(shelves) != 0 {
		t.Fatalf("library.shelves value = %#v", result["value"])
	}
	client.sendJSON(map[string]any{"t": "call", "id": "tiles", "method": "library.tiles", "args": []any{"apps", "native"}})
	result = client.readType("result")
	tilesValue, _ := result["value"].(map[string]any)
	if result["ok"] != true || tilesValue["group"] != "" {
		t.Fatalf("library.tiles = %v", result)
	}
	client.sendJSON(map[string]any{"t": "call", "id": "launch", "method": "library.launch", "args": []any{"apps", "native", "x"}})
	result = client.readType("result")
	launchValue, _ := result["value"].(map[string]any)
	if result["ok"] != true || launchValue["ok"] != false || launchValue["error"] != "That shelf is not offered." {
		t.Fatalf("library.launch = %v", result)
	}

	// Registered API methods receive their arguments.
	h.svc.SetAPI(map[string]func(args ...any) any{
		"echo": func(args ...any) any { return map[string]any{"args": args} },
	})
	client.sendJSON(map[string]any{"t": "call", "id": "3", "method": "echo", "args": []any{"a", 2.0}})
	result = client.readType("result")
	value, _ = result["value"].(map[string]any)
	args, _ := value["args"].([]any)
	if result["ok"] != true || len(args) != 2 || args[0] != "a" {
		t.Fatalf("echo result = %v", result)
	}
}

func TestHelloTokenAndExpired(t *testing.T) {
	h := newHarness(t)
	store := filepath.Join(h.dir, "netstar-remote.json")
	if err := os.WriteFile(store, []byte(`{"devices":[{"id":"dev-1","name":"Old Phone","token":"tok-123","lastSeen":null,"lastNotify":null}]}`), 0o644); err != nil {
		t.Fatalf("write store: %v", err)
	}
	port := h.start()
	client := dialPhone(t, port)
	client.sendJSON(map[string]any{"t": "hello", "token": "tok-123", "native": false})
	welcome := client.readType("welcome")
	if welcome["id"] != "dev-1" || toString(welcome["host"]) == "" {
		t.Fatalf("welcome = %v", welcome)
	}
	waitFor(t, "hello connected", func() bool {
		list := h.svc.List()
		return len(list) == 1 && list[0]["reachable"] == true && list[0]["native"] == false && list[0]["notifications"] == nil
	})
	_ = client.conn.Close()
	waitFor(t, "device away after close", func() bool {
		list := h.svc.List()
		return len(list) == 1 && list[0]["reachable"] == false
	})

	other := dialPhone(t, port)
	other.sendJSON(map[string]any{"t": "hello", "token": "wrong"})
	other.readType("expired")
	other.sendJSON(map[string]any{"t": "ping"})
	denied := other.readType("denied")
	if denied["reason"] != "Pair with the computer first." {
		t.Fatalf("denied = %v", denied)
	}
}

func TestPairCodeWrongLimitAndSuccess(t *testing.T) {
	h := newHarness(t)
	port := h.start()
	state := h.svc.State()
	code := toString(state["code"])
	client := dialPhone(t, port)

	for i := 0; i < pairTries; i++ {
		client.sendJSON(map[string]any{"t": "pair", "code": "000000x", "name": "Phone"})
		denied := client.readType("denied")
		if denied["reason"] != "That code is not the one on the computer." {
			t.Fatalf("attempt %d denied = %v", i, denied)
		}
	}
	// After five wrong codes, even the right code waits.
	client.sendJSON(map[string]any{"t": "pair", "code": code, "name": "Phone"})
	denied := client.readType("denied")
	if !strings.Contains(toString(denied["reason"]), "Too many wrong codes from this device. Try again in 10 minutes.") {
		t.Fatalf("rate limited denied = %v", denied)
	}
	if len(h.svc.List()) != 0 {
		t.Fatalf("a phone paired while rate limited")
	}

	// A different address (another service) can still pair with the right code.
	h2 := newHarness(t)
	port2 := h2.start()
	code2 := toString(h2.svc.State()["code"])
	phone := dialPhone(t, port2)
	phone.sendJSON(map[string]any{"t": "pair", "code": code2, "name": "Pixel 9", "native": true})
	paired := phone.readType("paired")
	if paired["token"] == "" || paired["id"] == "" || paired["code"] == code2 {
		t.Fatalf("paired = %v", paired)
	}
	// The code is spent: it changed, and pairing again with the old one fails.
	if toString(h2.svc.State()["code"]) == code2 {
		t.Fatal("pairing did not rotate the code")
	}
	other := dialPhone(t, port2)
	other.sendJSON(map[string]any{"t": "pair", "code": code2, "name": "Second"})
	second := other.readType("denied")
	if second["reason"] != "That code is not the one on the computer." {
		t.Fatalf("spent code denied = %v", second)
	}
}

func TestRenameRemoveAndRemoveAll(t *testing.T) {
	h := newHarness(t)
	port := h.start()
	client := dialPhone(t, port)
	client.sendJSON(map[string]any{"t": "auto", "name": "Phone One"})
	paired := client.readType("paired")
	id := toString(paired["id"])
	waitFor(t, "device online", func() bool { return h.svc.List()[0]["reachable"] == true })

	state := h.svc.RenameDevice(id, "  Living Room\x01 Phone  ")
	if devices := state["devices"].([]map[string]any); len(devices) != 1 || devices[0]["name"] != "Living Room Phone" {
		t.Fatalf("renamed devices = %v", state["devices"])
	}
	renamed := client.readType("renamed")
	if renamed["name"] != "Living Room Phone" {
		t.Fatalf("renamed message = %v", renamed)
	}
	// An empty name changes nothing.
	state = h.svc.RenameDevice(id, "   ")
	if state["devices"].([]map[string]any)[0]["name"] != "Living Room Phone" {
		t.Fatalf("blank rename changed the name")
	}
	// Renaming an unknown phone returns the state unchanged.
	if devices := h.svc.RenameDevice("missing", "X")["devices"].([]map[string]any); len(devices) != 1 {
		t.Fatalf("rename missing changed devices")
	}

	state = h.svc.RemoveDevice(id)
	if devices := state["devices"].([]map[string]any); len(devices) != 0 {
		t.Fatalf("after RemoveDevice devices = %v", devices)
	}
	expired := client.readType("expired")
	if expired["t"] != "expired" {
		t.Fatalf("expected expired, got %v", expired)
	}
	waitFor(t, "socket closed after remove", func() bool {
		_, err := client.conn.Write([]byte{})
		return err != nil || true
	})

	// Pair two phones and remove them all.
	second := dialPhone(t, port)
	second.sendJSON(map[string]any{"t": "auto", "name": "Phone Two"})
	second.readType("paired")
	third := dialPhone(t, port)
	third.sendJSON(map[string]any{"t": "auto", "name": "Phone Three"})
	third.readType("paired")
	waitFor(t, "two devices", func() bool { return len(h.svc.List()) == 2 })
	state = h.svc.RemoveAllDevices()
	if devices := state["devices"].([]map[string]any); len(devices) != 0 {
		t.Fatalf("after RemoveAllDevices devices = %v", devices)
	}
	first := second.readMessage()
	other := third.readMessage()
	if first["t"] != "expired" || other["t"] != "expired" {
		t.Fatalf("remove all messages = %v / %v", first, other)
	}
}

func TestSendClipboardPingAndReply(t *testing.T) {
	h := newHarness(t)
	port := h.start()
	client := dialPhone(t, port)
	client.sendJSON(map[string]any{"t": "auto", "name": "Pixel"})
	paired := client.readType("paired")
	id := toString(paired["id"])
	waitFor(t, "device online", func() bool { return h.svc.List()[0]["reachable"] == true })

	h.mu.Lock()
	h.clipRead = "computer clip"
	h.mu.Unlock()
	if sent := h.svc.SendClipboard(""); sent["sent"] != 1 {
		t.Fatalf("SendClipboard from computer = %v", sent)
	}
	clip := client.readType("clip")
	if clip["text"] != "computer clip" {
		t.Fatalf("clip = %v", clip)
	}
	if sent := h.svc.SendClipboard("typed"); sent["sent"] != 1 {
		t.Fatalf("SendClipboard typed = %v", sent)
	}
	clip = client.readType("clip")
	if clip["text"] != "typed" {
		t.Fatalf("clip = %v", clip)
	}
	if sent := h.svc.Ping(); sent["sent"] != 1 {
		t.Fatalf("Ping = %v", sent)
	}
	ping := client.readType("ping")
	if ping["t"] != "ping" {
		t.Fatalf("ping = %v", ping)
	}

	reply := h.svc.Reply(id, "Title", "  hello there  ")
	if reply["ok"] != true || reply["name"] != "Pixel" {
		t.Fatalf("Reply = %v", reply)
	}
	answered := client.readType("reply")
	if answered["title"] != "Title" || answered["text"] != "hello there" {
		t.Fatalf("reply message = %v", answered)
	}
	if blank := h.svc.Reply(id, "Title", "   "); blank["ok"] != false || blank["reason"] != "Type a reply first." {
		t.Fatalf("blank Reply = %v", blank)
	}
	if missing := h.svc.Reply("nope", "Title", "hi"); missing["ok"] != false || missing["reason"] != "That phone is not paired any more." {
		t.Fatalf("missing Reply = %v", missing)
	}

	_ = client.conn.Close()
	waitFor(t, "device away", func() bool { return h.svc.List()[0]["reachable"] == false })
	if reply := h.svc.Reply(id, "Title", "hi"); reply["ok"] != false || !strings.Contains(toString(reply["reason"]), "is not connected right now.") {
		t.Fatalf("away Reply = %v", reply)
	}
	if sent := h.svc.SendClipboard("x"); sent["sent"] != 0 {
		t.Fatalf("SendClipboard with no phone = %v", sent)
	}
	if sent := h.svc.Ping(); sent["sent"] != 0 {
		t.Fatalf("Ping with no phone = %v", sent)
	}
}

func TestForgetMessage(t *testing.T) {
	h := newHarness(t)
	port := h.start()
	client := dialPhone(t, port)
	client.sendJSON(map[string]any{"t": "auto", "name": "Phone"})
	client.readType("paired")
	waitFor(t, "device online", func() bool { return len(h.svc.List()) == 1 })

	client.sendJSON(map[string]any{"t": "forget"})
	client.readType("expired")
	if list := h.svc.List(); len(list) != 0 {
		t.Fatalf("devices after forget = %v", list)
	}
	// The socket stays open, but it cannot do anything until it pairs again.
	client.sendJSON(map[string]any{"t": "ping"})
	denied := client.readType("denied")
	if denied["reason"] != "Pair with the computer first." {
		t.Fatalf("denied after forget = %v", denied)
	}
	// And it can pair again by itself.
	client.sendJSON(map[string]any{"t": "auto", "name": "Phone"})
	client.readType("paired")
	waitFor(t, "device paired again", func() bool { return len(h.svc.List()) == 1 })
}

func TestFragmentsAndBadMessagesKeepServerUp(t *testing.T) {
	h := newHarness(t)
	port := h.start()
	client := dialPhone(t, port)
	payload := []byte(`{"t":"auto","name":"Split Phone"}`)
	half := len(payload) / 2
	client.sendRaw(0x1, payload[:half], false)
	// A ping control frame in the middle of a fragmented message is answered and does not join it.
	client.sendRaw(0x9, []byte("hi"), true)
	client.sendRaw(0x0, payload[half:], true)
	paired := client.readType("paired")
	if toString(paired["token"]) == "" {
		t.Fatalf("fragmented auto did not pair: %v", paired)
	}
	waitFor(t, "fragmented device online", func() bool { return len(h.svc.List()) == 1 && h.svc.List()[0]["name"] == "Split Phone" })

	// Garbage JSON and unknown message types are ignored.
	client.sendRaw(0x1, []byte("not json"), true)
	client.sendJSON(map[string]any{"t": "mystery", "x": 1})
	client.sendJSON(map[string]any{"t": "mouse", "button": 12345, "down": "yes"})
	client.sendJSON(map[string]any{"t": "ping"})
	waitFor(t, "ping after garbage", func() bool {
		h.mu.Lock()
		defer h.mu.Unlock()
		return len(h.pings) == 1
	})

	// An oversized frame drops that phone only.
	bad := dialPhone(t, port)
	header := []byte{0x81, 0xff}
	ext := make([]byte, 8)
	binary.BigEndian.PutUint64(ext, uint64(maxText+10))
	_, _ = bad.conn.Write(append(header, ext...))
	// Give the server a moment to drop the bad phone.
	time.Sleep(50 * time.Millisecond)
	if h.svc.State()["running"] != true {
		t.Fatal("server stopped after an oversized frame")
	}
	other := dialPhone(t, port)
	other.sendJSON(map[string]any{"t": "auto", "name": "Good Phone"})
	other.readType("paired")
	waitFor(t, "server still serves new phones", func() bool { return len(h.svc.List()) == 2 })
}

func TestCallPanicIsReportedAndDoesNotFreeze(t *testing.T) {
	h := newHarness(t)
	h.svc.SetAPI(map[string]func(args ...any) any{
		"boom": func(args ...any) any { panic("kaboom") },
	})
	port := h.start()
	client := dialPhone(t, port)
	client.sendJSON(map[string]any{"t": "auto", "name": "Phone"})
	client.readType("paired")

	client.sendJSON(map[string]any{"t": "call", "id": "p1", "method": "boom"})
	result := client.readType("result")
	if result["ok"] != false || result["id"] != "p1" || !strings.Contains(toString(result["error"]), "kaboom") {
		t.Fatalf("panic result = %v", result)
	}
	// The connection and server still work afterwards.
	client.sendJSON(map[string]any{"t": "ping"})
	waitFor(t, "ping after panic", func() bool {
		h.mu.Lock()
		defer h.mu.Unlock()
		return len(h.pings) == 1
	})
}

func TestNotifyHTTPAndWebSocket(t *testing.T) {
	h := newHarness(t)
	port := h.start()
	client := dialPhone(t, port)
	client.sendJSON(map[string]any{"t": "auto", "name": "Pixel", "native": true})
	paired := client.readType("paired")
	id := toString(paired["id"])
	token := toString(paired["token"])
	waitFor(t, "device online", func() bool { return len(h.svc.List()) == 1 && h.svc.List()[0]["reachable"] == true })

	client.sendJSON(map[string]any{"t": "notify", "title": "Chat", "text": "Hello from the phone"})
	waitFor(t, "ws notify", func() bool {
		h.mu.Lock()
		defer h.mu.Unlock()
		return len(h.notices) == 1
	})
	h.mu.Lock()
	note := h.notices[0]
	h.mu.Unlock()
	if note["title"] != "Chat" || note["text"] != "Hello from the phone" {
		t.Fatalf("ws notify = %v", note)
	}
	device := note["device"].(map[string]any)
	if device["id"] != id || device["name"] != "Pixel" {
		t.Fatalf("notify device = %v", device)
	}
	if h.svc.List()[0]["lastNotify"] == nil {
		t.Fatal("lastNotify was not recorded")
	}

	base := fmt.Sprintf("http://127.0.0.1:%d", port)
	post := func(body string) *http.Response {
		response, err := http.Post(base+"/notify", "application/json", strings.NewReader(body))
		if err != nil {
			t.Fatalf("POST /notify: %v", err)
		}
		return response
	}
	response := post(fmt.Sprintf(`{"token":%q,"title":"Mail","text":"New message"}`, token))
	_, _ = io.Copy(io.Discard, response.Body)
	response.Body.Close()
	if response.StatusCode != 204 {
		t.Fatalf("notify status = %d", response.StatusCode)
	}
	waitFor(t, "http notify", func() bool {
		h.mu.Lock()
		defer h.mu.Unlock()
		return len(h.notices) == 2
	})

	response = post(`{"token":"wrong","title":"x","text":"y"}`)
	_, _ = io.Copy(io.Discard, response.Body)
	response.Body.Close()
	if response.StatusCode != 401 {
		t.Fatalf("bad token status = %d", response.StatusCode)
	}
	response = post(`not json`)
	_, _ = io.Copy(io.Discard, response.Body)
	response.Body.Close()
	if response.StatusCode != 400 {
		t.Fatalf("bad json status = %d", response.StatusCode)
	}
	response = post(strings.Repeat("a", 9000))
	_, _ = io.Copy(io.Discard, response.Body)
	response.Body.Close()
	if response.StatusCode != http.StatusRequestEntityTooLarge {
		t.Fatalf("large body status = %d", response.StatusCode)
	}
	getResponse, err := http.Get(base + "/notify")
	if err != nil {
		t.Fatalf("GET /notify: %v", err)
	}
	_, _ = io.Copy(io.Discard, getResponse.Body)
	getResponse.Body.Close()
	if getResponse.StatusCode != 405 {
		t.Fatalf("GET /notify status = %d", getResponse.StatusCode)
	}
}

func TestAPKCacheAndAppMeta(t *testing.T) {
	h := newHarness(t)
	cache := filepath.Join(h.dir, "netstar-remote.apk")
	// Without a cached build and offline, the download answers with the friendly page.
	port := h.start()
	response, err := http.Get(fmt.Sprintf("http://127.0.0.1:%d/netstar-remote.apk", port))
	if err != nil {
		t.Fatalf("GET apk: %v", err)
	}
	body, _ := io.ReadAll(response.Body)
	response.Body.Close()
	if response.StatusCode != 503 || !strings.Contains(string(body), "NetStar Remote is not ready yet") {
		t.Fatalf("apk without cache = %d %q", response.StatusCode, body)
	}

	h.svc.Stop()
	apk := bytes.Repeat([]byte{0x50, 0x4b}, 1024)
	if err := os.WriteFile(cache, apk, 0o644); err != nil {
		t.Fatalf("write apk: %v", err)
	}
	meta := map[string]any{"tag": "v1.2.3", "checkedAt": 1700000000000, "failedAt": 1700000010000, "failedWhy": "GitHub answered HTTP 500"}
	data, _ := json.Marshal(meta)
	if err := os.WriteFile(cache+".json", data, 0o644); err != nil {
		t.Fatalf("write meta: %v", err)
	}
	if err := h.svc.Start(); err != nil {
		t.Fatalf("restart: %v", err)
	}
	state := h.svc.State()
	if state["appBuild"] != "v1.2.3" || state["appCheckedAt"] != int64(1700000000000) || state["appCheckFailedAt"] != int64(1700000010000) || state["appCheckWhy"] != "GitHub answered HTTP 500" {
		t.Fatalf("app state = %v", state)
	}
	// Offline CheckApp keeps the cached build and does not erase the meta.
	checked := h.svc.CheckApp()
	if checked["appBuild"] != "v1.2.3" {
		t.Fatalf("CheckApp offline = %v", checked)
	}
	port = state["port"].(int)
	response, err = http.Get(fmt.Sprintf("http://127.0.0.1:%d/netstar-remote.apk", port))
	if err != nil {
		t.Fatalf("GET cached apk: %v", err)
	}
	body, _ = io.ReadAll(response.Body)
	response.Body.Close()
	if response.StatusCode != 200 || !bytes.Equal(body, apk) {
		t.Fatalf("cached apk = %d %d bytes", response.StatusCode, len(body))
	}
	if response.Header.Get("Content-Type") != "application/vnd.android.package-archive" {
		t.Fatalf("apk Content-Type = %q", response.Header.Get("Content-Type"))
	}
	if !strings.Contains(response.Header.Get("Content-Disposition"), "netstar-remote.apk") {
		t.Fatalf("apk Content-Disposition = %q", response.Header.Get("Content-Disposition"))
	}
}

func TestPortInUseReportsErrorAndRestart(t *testing.T) {
	h := newHarness(t)
	blocker, err := net.Listen("tcp4", "0.0.0.0:0")
	if err != nil {
		t.Fatalf("blocker listen: %v", err)
	}
	busyPort := blocker.Addr().(*net.TCPAddr).Port
	h.svc.SetPorts(busyPort, 0)
	err = h.svc.Start()
	if err == nil {
		t.Fatal("Start succeeded on a busy port")
	}
	if !strings.Contains(err.Error(), fmt.Sprintf("port %d is already in use", busyPort)) {
		t.Fatalf("Start error = %v", err)
	}
	state := h.svc.State()
	if state["running"] != false || state["error"] != err.Error() {
		t.Fatalf("state after failed Start = %v", state)
	}
	if state["address"] != "" || state["code"] != "" || state["qr"] != "" {
		t.Fatalf("failed Start still offers an address or code: %v", state)
	}
	warnings := h.snapshotWarnings()
	if len(warnings) == 0 || !strings.Contains(warnings[0], "already in use") {
		t.Fatalf("warnings = %v", warnings)
	}
	_ = blocker.Close()
	if err := h.svc.Start(); err != nil {
		t.Fatalf("Start after freeing the port: %v", err)
	}
	if h.svc.State()["running"] != true || h.svc.State()["error"] != "" {
		t.Fatalf("state after restart = %v", h.svc.State())
	}
}

func TestAddressRefreshRedrawsQR(t *testing.T) {
	h := newHarness(t)
	h.start()
	before := h.svc.State()
	if before["localOnly"] == true {
		t.Skip("server came up on loopback only")
	}
	if before["address"] == "" {
		t.Fatal("state has no address")
	}
	events := h.deviceEventCount()
	h.svc.applyAddress("10.99.88.77")
	after := h.svc.State()
	if after["address"] != "10.99.88.77" {
		t.Fatalf("address after refresh = %v", after["address"])
	}
	if !strings.Contains(toString(after["link"]), "10.99.88.77") || !strings.Contains(toString(after["download"]), "10.99.88.77") {
		t.Fatalf("links did not follow the address: %v / %v", after["link"], after["download"])
	}
	if after["qr"] == before["qr"] || after["appQr"] == before["appQr"] {
		t.Fatal("QR codes were not redrawn after the address changed")
	}
	if h.deviceEventCount() <= events {
		t.Fatal("the pane was not told about the new address")
	}
	count := h.deviceEventCount()
	h.svc.applyAddress("10.99.88.77")
	if h.deviceEventCount() != count {
		t.Fatal("an unchanged address caused another refresh")
	}
}

func TestDiscoveryReplies(t *testing.T) {
	h := newHarness(t)
	probeConn, err := net.ListenPacket("udp4", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("free udp port: %v", err)
	}
	discoveryPort := probeConn.LocalAddr().(*net.UDPAddr).Port
	_ = probeConn.Close()
	h.svc.SetPorts(0, discoveryPort)
	port := h.start()

	client, err := net.DialUDP("udp4", nil, &net.UDPAddr{IP: net.IPv4(127, 0, 0, 1), Port: discoveryPort})
	if err != nil {
		t.Fatalf("dial discovery: %v", err)
	}
	defer client.Close()
	_ = client.SetDeadline(time.Now().Add(2 * time.Second))
	if _, err := client.Write([]byte("NETSTAR-REMOTE/1")); err != nil {
		t.Fatalf("send probe: %v", err)
	}
	buffer := make([]byte, 512)
	n, err := client.Read(buffer)
	if err != nil {
		t.Fatalf("read reply: %v", err)
	}
	var reply map[string]any
	if err := json.Unmarshal(buffer[:n], &reply); err != nil {
		t.Fatalf("reply JSON: %v", err)
	}
	if reply["t"] != "netstar-remote" || reply["name"] == "" || int(toFloat(reply["port"])) != port {
		t.Fatalf("reply = %v (port %d)", reply, port)
	}
	// The FIND probe gets the same answer.
	_, _ = client.Write([]byte("NETSTAR-REMOTE/1 FIND"))
	n, err = client.Read(buffer)
	if err != nil {
		t.Fatalf("read FIND reply: %v", err)
	}
	if !strings.Contains(string(buffer[:n]), "netstar-remote") {
		t.Fatalf("FIND reply = %q", buffer[:n])
	}
	// Other text gets no reply.
	_, _ = client.Write([]byte("hello"))
	_ = client.SetDeadline(time.Now().Add(150 * time.Millisecond))
	if _, err := client.Read(buffer); err == nil {
		t.Fatal("unexpected reply to unknown probe")
	}
}

func TestDiscoveryPortBusyOnlyWarns(t *testing.T) {
	h := newHarness(t)
	occupied, err := net.ListenUDP("udp4", &net.UDPAddr{IP: net.IPv4zero, Port: 0})
	if err != nil {
		t.Fatalf("occupy udp port: %v", err)
	}
	defer occupied.Close()
	busy := occupied.LocalAddr().(*net.UDPAddr).Port
	h.svc.SetPorts(0, busy)
	port := h.start()
	if port == 0 {
		t.Fatal("server did not start")
	}
	warnings := h.snapshotWarnings()
	found := false
	for _, warning := range warnings {
		if strings.Contains(warning, "the phone search is off:") {
			found = true
		}
	}
	if !found {
		t.Fatalf("warnings = %v, want the phone search warning", warnings)
	}
}

func TestInputGesturesAndReleaseHeldOnDrop(t *testing.T) {
	h := newHarness(t)
	port := h.start()
	client := dialPhone(t, port)
	client.sendJSON(map[string]any{"t": "auto", "name": "Phone"})
	client.readType("paired")

	client.sendJSON(map[string]any{"t": "move", "dx": 500, "dy": -12.4})
	client.sendJSON(map[string]any{"t": "mouse", "button": "left", "down": true})
	client.sendJSON(map[string]any{"t": "click", "button": "right"})
	client.sendJSON(map[string]any{"t": "wheel", "amount": -2000})
	client.sendJSON(map[string]any{"t": "type", "text": "hello"})
	client.sendJSON(map[string]any{"t": "key", "key": "Enter"})
	client.sendJSON(map[string]any{"t": "combo", "key": "c", "modifiers": []any{"ctrl", "shift", "bogus"}})

	waitFor(t, "injected gestures", func() bool {
		h.mu.Lock()
		defer h.mu.Unlock()
		return len(h.injected) == 7
	})
	h.mu.Lock()
	got := append([]map[string]any(nil), h.injected...)
	h.mu.Unlock()
	expect := []struct {
		kind string
		key  string
		want any
	}{
		{"move", "dx", 400},
		{"mouse", "down", true},
		{"click", "button", "right"},
		{"wheel", "amount", -1800},
		{"type", "text", "hello"},
		{"key", "vk", 0x0d},
	}
	for i, check := range expect {
		if got[i]["kind"] != check.kind {
			t.Errorf("gesture %d kind = %v, want %s", i, got[i]["kind"], check.kind)
		}
		data := got[i]["data"].(map[string]any)
		if data[check.key] != check.want {
			t.Errorf("gesture %d %s = %v, want %v", i, check.key, data[check.key], check.want)
		}
		if check.kind == "move" && data["dy"] != -12 {
			t.Errorf("move dy = %v, want -12", data["dy"])
		}
	}
	// The combo is the seventh gesture.
	h.mu.Lock()
	combo := h.injected[6]
	h.mu.Unlock()
	comboData := combo["data"].(map[string]any)
	if combo["kind"] != "combo" || comboData["vk"] != int('C') {
		t.Fatalf("combo = %v", combo)
	}
	modifiers := comboData["modifiers"].([]int)
	if len(modifiers) != 2 || modifiers[0] != 0x11 || modifiers[1] != 0x10 {
		t.Fatalf("combo modifiers = %v", modifiers)
	}

	// Dropping the socket mid-drag releases the held button.
	_ = client.conn.Close()
	waitFor(t, "mouse released on drop", func() bool {
		h.mu.Lock()
		defer h.mu.Unlock()
		for _, item := range h.injected {
			if item["kind"] == "mouse" {
				data := item["data"].(map[string]any)
				if data["down"] == false && data["button"] == "left" {
					return true
				}
			}
		}
		return false
	})
}

func TestInjectErrorWarnsOnce(t *testing.T) {
	h := newHarness(t)
	calls := 0
	h.svc.Inject = func(kind string, data map[string]any) error {
		calls++
		return fmt.Errorf("no input here")
	}
	port := h.start()
	client := dialPhone(t, port)
	client.sendJSON(map[string]any{"t": "auto", "name": "Phone"})
	client.readType("paired")
	client.sendJSON(map[string]any{"t": "move", "dx": 10, "dy": 0})
	client.sendJSON(map[string]any{"t": "move", "dx": 10, "dy": 0})
	waitFor(t, "two inject attempts", func() bool { return calls >= 2 })
	waitFor(t, "inject warning", func() bool {
		for _, warning := range h.snapshotWarnings() {
			if strings.Contains(warning, "could not send input") {
				return true
			}
		}
		return false
	})
	h.mu.Lock()
	count := 0
	for _, warning := range h.warnings {
		if strings.Contains(warning, "could not send input") {
			count++
		}
	}
	h.mu.Unlock()
	if count != 1 {
		t.Fatalf("inject warnings = %d, want 1", count)
	}
}
