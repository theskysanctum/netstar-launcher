package pad

import (
	"bufio"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"net"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"syscall"
	"time"
)

const (
	feedHost      = "127.0.0.1"
	feedPortFirst = 45123
	feedPortLast  = 45130
	feedTick      = 33 * time.Millisecond
	feedKeepAlive = 150 * time.Millisecond
)

// Feed publishes the controller samples the bridge already reads on a
// loopback TCP socket, ported from electron/pad-feed.js. The port and a
// one-off token are written to pad-feed.json so a paired program can join.
type Feed struct {
	profileDir string
	// Sample returns the current sample, controller name and GUID. A nil
	// sample means no controller is attached.
	Sample func() (sample *Sample, name, guid string)
	// PadInfo returns the controller name and GUID published beside the
	// port in pad-feed.json.
	PadInfo func() (name, guid string)
	// FirstPort and LastPort override the published port range for tests.
	FirstPort int
	LastPort  int

	mu          sync.Mutex
	started     bool
	stopping    bool
	port        int
	token       string
	listener    net.Listener
	clients     map[*feedClient]bool
	stopCh      chan struct{}
	padOwner    bool
	panelOpen   bool
	lastText    string
	lastSent    time.Time
	lastPadText string
	feedPath    string
}

type feedClient struct {
	conn net.Conn
	mu   sync.Mutex
}

func (c *feedClient) write(line string) error {
	c.mu.Lock()
	defer c.mu.Unlock()
	_ = c.conn.SetWriteDeadline(time.Now().Add(500 * time.Millisecond))
	_, err := c.conn.Write([]byte(line + "\n"))
	return err
}

// NewFeed returns a loopback feed that writes its state file in profileDir.
func NewFeed(profileDir string, sample func() (*Sample, string, string), padInfo func() (string, string)) *Feed {
	return &Feed{
		profileDir: profileDir,
		Sample:     sample,
		PadInfo:    padInfo,
		clients:    map[*feedClient]bool{},
		feedPath:   filepath.Join(profileDir, "pad-feed.json"),
	}
}

// FeedFile is the path of the published state file.
func FeedFile(profileDir string) string { return filepath.Join(profileDir, "pad-feed.json") }

func (f *Feed) File() string { return f.feedPath }

// SetPadOwner tells listeners whether another program currently owns the pad.
func (f *Feed) SetPadOwner(on bool) {
	f.mu.Lock()
	f.padOwner = on
	f.mu.Unlock()
}

// SetPanelOpen tells listeners whether NetStar Launcher's own panel is up and
// pushes the new state at once.
func (f *Feed) SetPanelOpen(on bool) {
	f.mu.Lock()
	if f.panelOpen == on {
		f.mu.Unlock()
		return
	}
	f.panelOpen = on
	started := f.started
	f.mu.Unlock()
	if started {
		f.broadcast(true)
	}
}

func (f *Feed) currentSample() map[string]any {
	f.mu.Lock()
	owner := f.padOwner
	panel := f.panelOpen
	f.mu.Unlock()
	guid := ""
	var current *Sample
	if f.Sample != nil {
		sample, _, sampleGUID := f.Sample()
		current = sample
		guid = sampleGUID
	}
	if current == nil {
		return map[string]any{"connected": false, "owner": owner, "panel": panel, "guid": guid}
	}
	name := current.Name
	if name == "" {
		name = "Controller"
	}
	return map[string]any{
		"connected": true,
		"owner":     owner,
		"panel":     panel,
		"guid":      guid,
		"name":      name,
		"wired":     current.Wired,
		"buttons":   current.Buttons,
		"axes":      current.Axes,
	}
}

func (f *Feed) padInfoLocked() (string, string) {
	if f.PadInfo == nil {
		return "", ""
	}
	return f.PadInfo()
}

func (f *Feed) publishPadLocked() {
	name, guid := f.padInfoLocked()
	pad := map[string]any{"name": name, "guid": guid}
	encoded, _ := json.Marshal(pad)
	text := string(encoded)
	if text == f.lastPadText {
		return
	}
	f.lastPadText = text
	f.writeFileLocked(pad)
}

func (f *Feed) writeFileLocked(pad map[string]any) {
	if f.port == 0 || f.token == "" {
		return
	}
	payload := map[string]any{
		"port":  f.port,
		"token": f.token,
		"pid":   os.Getpid(),
		"pad":   pad,
	}
	if pad == nil {
		pad = map[string]any{}
	}
	data, err := json.Marshal(payload)
	if err != nil {
		return
	}
	data = append(data, '\n')
	if err := os.MkdirAll(filepath.Dir(f.feedPath), 0o755); err != nil {
		log.Printf("Pad feed: could not publish %s: %v", f.feedPath, err)
		return
	}
	temp := filepath.Join(filepath.Dir(f.feedPath), "."+filepath.Base(f.feedPath)+".tmp")
	if err := os.WriteFile(temp, data, 0o644); err != nil {
		log.Printf("Pad feed: could not publish %s: %v", f.feedPath, err)
		return
	}
	if err := os.Rename(temp, f.feedPath); err != nil {
		_ = os.Remove(temp)
		log.Printf("Pad feed: could not publish %s: %v", f.feedPath, err)
	}
}

func (f *Feed) unpublish() {
	_ = os.Remove(f.feedPath)
}

// Start listens on the first free loopback port and starts the 33 ms ticker.
func (f *Feed) Start() map[string]any {
	f.mu.Lock()
	if f.started {
		f.mu.Unlock()
		return map[string]any{"running": true}
	}
	first, last := f.FirstPort, f.LastPort
	if first == 0 {
		first = feedPortFirst
	}
	if last == 0 {
		last = feedPortLast
	}
	tokenBytes := make([]byte, 16)
	if _, err := rand.Read(tokenBytes); err != nil {
		f.mu.Unlock()
		return map[string]any{"running": false, "error": fmt.Sprintf("could not make a feed token: %v", err)}
	}
	f.token = hex.EncodeToString(tokenBytes)
	f.stopping = false
	f.clients = map[*feedClient]bool{}
	f.lastText = ""
	f.lastSent = time.Time{}
	f.lastPadText = ""
	var listener net.Listener
	var listenErr error
	for candidate := first; candidate <= last; candidate++ {
		l, err := net.Listen("tcp", fmt.Sprintf("%s:%d", feedHost, candidate))
		if err == nil {
			listener = l
			f.port = candidate
			break
		}
		listenErr = err
		if !errors.Is(err, syscall.EADDRINUSE) {
			break
		}
	}
	if listener == nil {
		message := "no loopback port was free"
		if listenErr != nil {
			message = listenErr.Error()
		}
		f.mu.Unlock()
		log.Printf("Pad feed: %s", message)
		return map[string]any{"running": false, "error": message}
	}
	f.listener = listener
	f.started = true
	f.stopCh = make(chan struct{})
	f.writeFileLocked(map[string]any{"name": "", "guid": ""})
	port := f.port
	f.mu.Unlock()

	go f.acceptLoop(listener)
	go f.tickLoop()
	return map[string]any{"running": true, "port": port}
}

func (f *Feed) acceptLoop(listener net.Listener) {
	for {
		conn, err := listener.Accept()
		if err != nil {
			f.mu.Lock()
			stopping := f.stopping
			f.mu.Unlock()
			if stopping {
				return
			}
			continue
		}
		go f.handleConn(conn)
	}
}

func (f *Feed) handleConn(conn net.Conn) {
	if tcp, ok := conn.(*net.TCPConn); ok {
		_ = tcp.SetNoDelay(true)
	}
	f.mu.Lock()
	token := f.token
	f.mu.Unlock()
	reader := bufio.NewReaderSize(conn, 512)
	_ = conn.SetReadDeadline(time.Now().Add(5 * time.Second))
	intro := make([]byte, 0, 64)
	for len(intro) < 64 {
		b, err := reader.ReadByte()
		if err != nil {
			_ = conn.Close()
			return
		}
		intro = append(intro, b)
		if strings.TrimSpace(string(intro)) == token || b == '\n' {
			break
		}
	}
	_ = conn.SetReadDeadline(time.Time{})
	if token == "" || strings.TrimSpace(string(intro)) != token {
		_ = conn.Close()
		return
	}
	client := &feedClient{conn: conn}
	f.mu.Lock()
	if f.stopping {
		f.mu.Unlock()
		_ = conn.Close()
		return
	}
	f.clients[client] = true
	f.mu.Unlock()
	f.broadcast(true)
	// After the introduction, listeners only read. Keep reading until close
	// so a dropped client is removed.
	go func() {
		buf := make([]byte, 256)
		for {
			if _, err := reader.Read(buf); err != nil {
				break
			}
		}
		f.mu.Lock()
		delete(f.clients, client)
		f.mu.Unlock()
		_ = conn.Close()
	}()
}

func (f *Feed) tickLoop() {
	ticker := time.NewTicker(feedTick)
	defer ticker.Stop()
	for {
		select {
		case <-f.stopCh:
			return
		case <-ticker.C:
			f.broadcast(false)
		}
	}
}

func (f *Feed) broadcast(force bool) {
	f.mu.Lock()
	if !f.started {
		f.mu.Unlock()
		return
	}
	f.publishPadLocked()
	clients := make([]*feedClient, 0, len(f.clients))
	for client := range f.clients {
		clients = append(clients, client)
	}
	f.mu.Unlock()
	if len(clients) == 0 {
		return
	}
	sample := f.currentSample()
	textBytes, _ := json.Marshal(sample)
	text := string(textBytes)
	now := time.Now()
	f.mu.Lock()
	if !force && text == f.lastText && now.Sub(f.lastSent) < feedKeepAlive {
		f.mu.Unlock()
		return
	}
	f.lastText = text
	f.lastSent = now
	f.mu.Unlock()
	for _, client := range clients {
		if err := client.write(text); err != nil {
			_ = client.conn.Close()
			f.mu.Lock()
			delete(f.clients, client)
			f.mu.Unlock()
		}
	}
}

// Stop closes the listener and clients, and removes pad-feed.json.
func (f *Feed) Stop() {
	f.mu.Lock()
	if !f.started {
		f.mu.Unlock()
		return
	}
	f.stopping = true
	close(f.stopCh)
	clients := make([]*feedClient, 0, len(f.clients))
	for client := range f.clients {
		clients = append(clients, client)
	}
	f.clients = map[*feedClient]bool{}
	listener := f.listener
	f.listener = nil
	f.started = false
	f.mu.Unlock()
	for _, client := range clients {
		_ = client.conn.Close()
	}
	if listener != nil {
		_ = listener.Close()
	}
	f.unpublish()
	f.mu.Lock()
	f.lastText = ""
	f.lastSent = time.Time{}
	f.lastPadText = ""
	f.port = 0
	f.token = ""
	f.mu.Unlock()
}
