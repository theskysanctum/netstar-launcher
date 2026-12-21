package phone

import (
	"crypto/sha1"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"io/fs"
	"net"
	"net/http"
	"os"
	"path"
	"path/filepath"
	"strconv"
	"strings"
	"time"
)

const wsGUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"

var phoneTypes = map[string]string{
	".html":        "text/html; charset=utf-8",
	".js":          "text/javascript; charset=utf-8",
	".css":         "text/css; charset=utf-8",
	".webmanifest": "application/manifest+json",
	".json":        "application/json",
	".png":         "image/png",
	".svg":         "image/svg+xml",
	".apk":         "application/vnd.android.package-archive",
}

func newHTTPServer(s *Service) *http.Server {
	return &http.Server{
		Handler:           http.HandlerFunc(s.serveHTTP),
		ReadHeaderTimeout: 10 * time.Second,
	}
}

func (s *Service) webFS() fs.FS {
	if s.d != nil && s.d.Assets != nil {
		if sub, err := fs.Sub(s.d.Assets, "src/netstar-remote"); err == nil {
			return sub
		}
	}
	dir := filepath.Join("src", "netstar-remote")
	if info, err := os.Stat(dir); err == nil && info.IsDir() {
		return os.DirFS(dir)
	}
	return nil
}

func (s *Service) serveHTTP(w http.ResponseWriter, r *http.Request) {
	switch r.URL.Path {
	case "/theme.json":
		s.serveTheme(w, r)
	case "/notify":
		s.receiveNotification(w, r)
	case "/now-art":
		s.serveNowArt(w, r)
	case "/netstar-remote.apk":
		s.serveAppFile(w, r)
	case "/ws":
		s.upgrade(w, r)
	default:
		s.serveStatic(w, r)
	}
}

func (s *Service) serveTheme(w http.ResponseWriter, r *http.Request) {
	var theme any = map[string]any{}
	if s.Theme != nil {
		if value := s.Theme(); value != nil {
			theme = value
		}
	}
	data, err := json.Marshal(theme)
	if err != nil {
		data = []byte("{}")
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Content-Length", strconv.Itoa(len(data)))
	_, _ = w.Write(data)
}

func (s *Service) serveNowArt(w http.ResponseWriter, r *http.Request) {
	if s.Artwork == nil {
		http.Error(w, "No picture", http.StatusNotFound)
		return
	}
	contentType, data := s.Artwork()
	if len(data) == 0 {
		http.Error(w, "No picture", http.StatusNotFound)
		return
	}
	if contentType == "" {
		contentType = "image/jpeg"
	}
	w.Header().Set("Content-Type", contentType)
	w.Header().Set("Content-Length", strconv.Itoa(len(data)))
	w.Header().Set("Cache-Control", "no-store")
	_, _ = w.Write(data)
}

func (s *Service) serveStatic(w http.ResponseWriter, r *http.Request) {
	name := "index.html"
	if r.URL.Path != "/" {
		name = strings.TrimPrefix(r.URL.Path, "/")
	}
	if name == "" || !fs.ValidPath(name) || strings.Contains(name, "\\") {
		http.Error(w, "Not found", http.StatusNotFound)
		return
	}
	contentType, allowed := phoneTypes[strings.ToLower(path.Ext(name))]
	if !allowed || strings.HasSuffix(name, ".apk") {
		http.Error(w, "Not found", http.StatusNotFound)
		return
	}
	web := s.webFS()
	if web == nil {
		http.Error(w, "Not found", http.StatusNotFound)
		return
	}
	data, err := fs.ReadFile(web, name)
	if err != nil {
		http.Error(w, "Not found", http.StatusNotFound)
		return
	}
	w.Header().Set("Content-Type", contentType)
	w.Header().Set("Content-Length", strconv.Itoa(len(data)))
	w.Header().Set("Cache-Control", "no-store")
	_, _ = w.Write(data)
}

// receiveNotification handles the installed app's background relay: a small
// POST authenticated with the pairing token, which works when the page's
// socket is not open.
func (s *Service) receiveNotification(w http.ResponseWriter, r *http.Request) {
	refuse := func(status int, reason string) {
		w.Header().Set("Content-Type", "text/plain; charset=utf-8")
		w.WriteHeader(status)
		_, _ = io.WriteString(w, reason)
	}
	if r.Method != http.MethodPost {
		refuse(http.StatusMethodNotAllowed, "POST only")
		return
	}
	body, err := io.ReadAll(io.LimitReader(r.Body, 8001))
	if err != nil {
		refuse(http.StatusBadRequest, "Expected JSON")
		return
	}
	if len(body) > 8000 {
		refuse(http.StatusRequestEntityTooLarge, "Too large")
		return
	}
	var message map[string]any
	if err := json.Unmarshal(body, &message); err != nil || message == nil {
		refuse(http.StatusBadRequest, "Expected JSON")
		return
	}
	token := toString(message["token"])
	s.mu.Lock()
	device := s.findDeviceByTokenLocked(token)
	if device == nil {
		s.mu.Unlock()
		refuse(http.StatusUnauthorized, "That token is not a paired phone")
		return
	}
	deviceName := toString(device["name"])
	title := deviceName
	if value, ok := message["title"]; ok && truthy(value) {
		title = toString(value)
	}
	title = sliceRunes(title, 64)
	text := sliceRunes(toString(message["text"]), 200)
	if title == "" && text == "" {
		s.mu.Unlock()
		refuse(http.StatusBadRequest, "Nothing to relay")
		return
	}
	device["lastSeen"] = isoNow()
	device["lastNotify"] = device["lastSeen"]
	saveErr := s.saveDevicesLocked()
	id := toString(device["id"])
	s.mu.Unlock()

	if saveErr != nil {
		s.emitWarn(fmt.Sprintf("could not save the paired phones: %v", saveErr))
	}
	if s.OnNotify != nil {
		s.OnNotify(map[string]any{
			"title":  title,
			"text":   text,
			"device": map[string]any{"id": id, "name": deviceName},
		})
	}
	s.emitDevices()
	w.WriteHeader(http.StatusNoContent)
}

func (s *Service) writeAppFile(w http.ResponseWriter, file string) {
	data, err := os.ReadFile(file)
	if err != nil {
		s.appUnavailable(w, err.Error())
		return
	}
	w.Header().Set("Content-Type", "application/vnd.android.package-archive")
	w.Header().Set("Content-Length", strconv.Itoa(len(data)))
	w.Header().Set("Content-Disposition", `attachment; filename="netstar-remote.apk"`)
	w.Header().Set("Cache-Control", "no-cache")
	_, _ = w.Write(data)
}

func (s *Service) appUnavailable(w http.ResponseWriter, reason string) {
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.WriteHeader(http.StatusServiceUnavailable)
	_, _ = io.WriteString(w, appUnavailablePage(reason))
}

func (s *Service) serveAppFile(w http.ResponseWriter, r *http.Request) {
	if cached := s.cachedApp(); cached != "" {
		// What is on disk goes out immediately; looking for a newer build
		// happens alongside it and reaches the next phone.
		go s.lookForNewerApp()
		s.writeAppFile(w, cached)
		return
	}
	if s.Offline {
		s.appUnavailable(w, "the download of the app is off")
		return
	}
	_, err := s.refreshApp(false)
	if cached := s.cachedApp(); cached != "" {
		s.writeAppFile(w, cached)
		return
	}
	reason := "the app could not be downloaded"
	if err != nil {
		reason = err.Error()
	}
	s.appUnavailable(w, reason)
}

func appUnavailablePage(reason string) string {
	if strings.TrimSpace(reason) == "" {
		reason = "no reason was given"
	}
	why := strings.NewReplacer("&", "&#38;", "<", "&#60;", ">", "&#62;").Replace(reason)
	return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="theme-color" content="#08090b" />
    <title>NetStar Remote is not ready</title>
    <style>
      body {
        margin: 0;
        min-height: 100vh;
        display: grid;
        place-items: center;
        padding: 28px;
        background: #08090b;
        color: #f2f3f5;
        font: 16px/1.55 system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
      }
      main {
        max-width: 30rem;
      }
      h1 {
        margin: 0 0 14px;
        font-size: 1.3rem;
      }
      p {
        margin: 0 0 12px;
        color: #9aa2ad;
      }
      strong {
        color: #f2f3f5;
        font-weight: 600;
      }
    </style>
  </head>
  <body>
    <main>
      <h1>NetStar Remote is not ready yet</h1>
      <p>This computer has not got a copy of the app to give you: ` + why + `.</p>
      <p>
        On the computer, open NetStar Launcher's <strong>Settings → Devices</strong> and press
        <strong>Check now</strong>, then load this address again.
      </p>
    </main>
  </body>
</html>`
}

func remoteAddress(addr net.Addr) string {
	if addr == nil {
		return ""
	}
	host, _, err := net.SplitHostPort(addr.String())
	if err != nil {
		host = addr.String()
	}
	return strings.TrimPrefix(host, "::ffff:")
}

func (s *Service) upgrade(w http.ResponseWriter, r *http.Request) {
	if r.URL.Path != "/ws" {
		http.Error(w, "Not found", http.StatusNotFound)
		return
	}
	key := r.Header.Get("Sec-WebSocket-Key")
	if key == "" {
		http.Error(w, "Bad request", http.StatusBadRequest)
		return
	}
	hijacker, ok := w.(http.Hijacker)
	if !ok {
		http.Error(w, "WebSocket is not supported", http.StatusInternalServerError)
		return
	}
	conn, rw, err := hijacker.Hijack()
	if err != nil {
		return
	}
	sum := sha1.Sum([]byte(key + wsGUID))
	accept := base64.StdEncoding.EncodeToString(sum[:])
	_, err = fmt.Fprintf(rw, "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: %s\r\n\r\n", accept)
	if err == nil {
		err = rw.Flush()
	}
	if err != nil {
		_ = conn.Close()
		return
	}
	p := &peer{
		s:       s,
		conn:    conn,
		reader:  rw.Reader,
		address: remoteAddress(conn.RemoteAddr()),
		held:    make(map[string]bool),
	}
	s.mu.Lock()
	if !s.running {
		s.mu.Unlock()
		_ = conn.Close()
		return
	}
	s.peers[p] = struct{}{}
	s.wg.Add(1)
	s.mu.Unlock()
	go p.readLoop()
}

// --- UDP discovery ---------------------------------------------------------------------------

const discoveryProbe = "NETSTAR-REMOTE/1"

func (s *Service) startDiscovery() {
	s.mu.Lock()
	port := s.discoveryPort
	s.mu.Unlock()
	if port <= 0 {
		return
	}
	conn, err := net.ListenUDP("udp4", &net.UDPAddr{IP: net.IPv4zero, Port: port})
	if err != nil {
		s.emitWarn("the phone search is off: " + err.Error())
		return
	}
	s.mu.Lock()
	if !s.running {
		s.mu.Unlock()
		_ = conn.Close()
		return
	}
	s.discovery = conn
	s.wg.Add(1)
	s.mu.Unlock()
	go s.discoveryLoop(conn)
}

func (s *Service) discoveryLoop(conn *net.UDPConn) {
	defer s.wg.Done()
	buf := make([]byte, 1024)
	for {
		n, remote, err := conn.ReadFromUDP(buf)
		if err != nil {
			return
		}
		text := strings.TrimSpace(string(buf[:n]))
		if text != discoveryProbe && text != discoveryProbe+" FIND" {
			continue
		}
		s.mu.Lock()
		port := s.portLocked()
		s.mu.Unlock()
		reply, err := json.Marshal(map[string]any{"t": "netstar-remote", "name": hostName(), "port": port})
		if err != nil {
			continue
		}
		_, _ = conn.WriteToUDP(reply, remote)
	}
}
