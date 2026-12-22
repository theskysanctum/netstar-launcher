// Package nowplaying reads what the computer is playing for the phone's media
// remote: the title, artist, app and picture from Windows' own media session.
// It is the Go port of electron/now-playing.js and scripts/media-session.ps1.
package nowplaying

import (
	"crypto/sha1"
	_ "embed"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"os/exec"
	"regexp"
	"strings"
	"sync"
	"time"
)

//go:embed media-session.ps1
var helperScript []byte

// Picture is the last picture a player offered, and the key the phone asks
// for it with. A new key is a new picture.
type Picture struct {
	Key   string
	Type  string
	Bytes []byte
}

type lineSignal struct {
	ch   chan struct{}
	once sync.Once
}

func newLineSignal() *lineSignal {
	return &lineSignal{ch: make(chan struct{})}
}

func (l *lineSignal) done() {
	l.once.Do(func() { close(l.ch) })
}

// Service holds the latest media session answer and the helper process.
type Service struct {
	mu        sync.Mutex
	latest    map[string]any
	picture   *Picture
	heard     bool
	firstLine *lineSignal

	stopped     bool
	unavailable bool
	child       *exec.Cmd
	scriptPath  string
}

// New returns an idle now-playing service. Start runs lazily on the first
// Current call.
func New() *Service {
	return &Service{latest: idleAnswer()}
}

func idleAnswer() map[string]any {
	return map[string]any{
		"idle": true, "title": "", "artist": "", "album": "", "app": "", "status": "", "artKey": "",
	}
}

func cloneAnswer(answer map[string]any) map[string]any {
	out := make(map[string]any, len(answer))
	for key, value := range answer {
		out[key] = value
	}
	return out
}

var (
	exeSuffix    = regexp.MustCompile(`(?i)\.exe$`)
	packageHash  = regexp.MustCompile(`(?i)_[a-z0-9]{13}$`)
	electronName = regexp.MustCompile(`(?i)^electron$`)
)

// appName turns the app id Windows gives into a name a person reads. A
// package family name carries a publisher hash and the app's own id after a
// "!". The launcher itself can hold a media session, and "electron" says
// nothing to a person.
func appName(raw string) string {
	name := strings.TrimSpace(raw)
	if name == "" {
		return ""
	}
	if index := strings.Index(name, "!"); index >= 0 {
		name = name[index+1:]
	}
	name = exeSuffix.ReplaceAllString(name, "")
	name = packageHash.ReplaceAllString(name, "")
	if electronName.MatchString(name) {
		return "NetStar Launcher"
	}
	return name
}

func textOf(value any) string {
	text, _ := value.(string)
	return text
}

// handleLine consumes one JSON line from the helper.
func (s *Service) handleLine(line string) {
	var info map[string]any
	if err := json.Unmarshal([]byte(line), &info); err != nil {
		return
	}
	idle, _ := info["idle"].(bool)
	title := textOf(info["title"])
	if idle || title == "" {
		s.mu.Lock()
		s.latest = idleAnswer()
		s.picture = nil
		s.heardLineLocked()
		s.mu.Unlock()
		return
	}
	var picture *Picture
	if art := textOf(info["art"]); art != "" {
		if bytes, err := base64.StdEncoding.DecodeString(art); err == nil && len(bytes) > 0 {
			sum := sha1.Sum(bytes)
			kind := textOf(info["artType"])
			if kind == "" {
				kind = "image/jpeg"
			}
			picture = &Picture{
				Key:   hex.EncodeToString(sum[:])[:12],
				Type:  kind,
				Bytes: bytes,
			}
		}
	}
	artKey := ""
	if picture != nil {
		artKey = picture.Key
	}
	latest := map[string]any{
		"idle":   false,
		"title":  title,
		"artist": textOf(info["artist"]),
		"album":  textOf(info["album"]),
		"app":    appName(textOf(info["app"])),
		"status": textOf(info["status"]),
		"artKey": artKey,
	}
	s.mu.Lock()
	s.latest = latest
	s.picture = picture
	s.heardLineLocked()
	s.mu.Unlock()
}

func (s *Service) heardLineLocked() {
	s.heard = true
	if s.firstLine != nil {
		s.firstLine.done()
	}
}

// Current returns what is playing now. The first ask waits up to 2.5 seconds
// for the helper's first line, so the phone draws the track rather than
// "nothing" while the helper is starting.
func (s *Service) Current() map[string]any {
	s.Start()
	s.mu.Lock()
	if s.unavailable {
		answer := cloneAnswer(s.latest)
		s.mu.Unlock()
		return answer
	}
	if !s.heard {
		if s.firstLine == nil {
			signal := newLineSignal()
			s.firstLine = signal
			time.AfterFunc(2500*time.Millisecond, signal.done)
		}
		wait := s.firstLine.ch
		s.mu.Unlock()
		<-wait
		s.mu.Lock()
	}
	answer := cloneAnswer(s.latest)
	s.mu.Unlock()
	return answer
}

// Artwork returns the last picture, for /now-art. nil when the player offers
// none.
func (s *Service) Artwork() (string, []byte) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.picture == nil || len(s.picture.Bytes) == 0 {
		return "", nil
	}
	return s.picture.Type, append([]byte(nil), s.picture.Bytes...)
}

// handleLine is used by the platform helper code.
var _ = (*Service).handleLine
