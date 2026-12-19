package media

import (
	"crypto/rand"
	"crypto/sha1"
	"crypto/subtle"
	"encoding/hex"
	"sync"
)

// Film is the film the player window shows: the file path, its title and the
// local URL the page says to play. The URL carries a one-use token instead of
// the path, so the page never sees the file's folder.
type Film struct {
	File  string `json:"file"`
	Title string `json:"title"`
	Src   string `json:"src"`
}

// readRandom is crypto/rand.Read. Tests replace it to check the failure path.
var readRandom = rand.Read

// Player is the state of the one film on screen. The entry point owns the
// window; this holds the film and a random token for the local stream.
type Player struct {
	mu       sync.Mutex
	open     bool
	token    string
	file     string
	title    string
	playing  bool
	ended    bool
	frame    []byte
	frameKey string
}

// NewPlayer returns an empty player state.
func NewPlayer() *Player { return &Player{} }

// Open puts a film on screen and returns its path, title and stream URL. A new
// token is made for every open, so an old URL stops working. When no secure
// token can be made, Open leaves the player empty without a window.
func (p *Player) Open(file, title string) Film {
	token, ok := newToken()
	p.mu.Lock()
	defer p.mu.Unlock()
	if !ok {
		p.resetLocked()
		return Film{}
	}
	p.open = true
	p.token = token
	p.file = file
	p.title = title
	p.playing = false
	p.ended = false
	p.frame = nil
	p.frameKey = ""
	return Film{File: file, Title: title, Src: "/media/film/" + token}
}

func (p *Player) resetLocked() {
	p.open = false
	p.token = ""
	p.file = ""
	p.title = ""
	p.playing = false
	p.ended = false
	p.frame = nil
	p.frameKey = ""
}

// Current returns the film on screen, or an empty Film when none is open.
func (p *Player) Current() Film {
	p.mu.Lock()
	defer p.mu.Unlock()
	if !p.open || p.token == "" {
		return Film{}
	}
	return Film{File: p.file, Title: p.title, Src: "/media/film/" + p.token}
}

// File returns the file behind a stream token while that token is current.
func (p *Player) File(token string) (string, bool) {
	p.mu.Lock()
	defer p.mu.Unlock()
	if !p.open || p.token == "" || token == "" {
		return "", false
	}
	if subtle.ConstantTimeCompare([]byte(token), []byte(p.token)) != 1 {
		return "", false
	}
	return p.file, true
}

// SetState records what the page says the film is doing.
func (p *Player) SetState(playing, ended bool) {
	p.mu.Lock()
	if p.open {
		p.playing = playing
		p.ended = ended
	}
	p.mu.Unlock()
}

// IsOpen reports whether a film is open.
func (p *Player) IsOpen() bool {
	p.mu.Lock()
	defer p.mu.Unlock()
	return p.open
}

// State returns the film and what it is doing, as the phone's media remote reads it.
func (p *Player) State() map[string]any {
	p.mu.Lock()
	defer p.mu.Unlock()
	if !p.open {
		return map[string]any{
			"open": false, "file": "", "title": "", "playing": false, "ended": false,
		}
	}
	return map[string]any{
		"open": true, "file": p.file, "title": p.title, "playing": p.playing, "ended": p.ended,
	}
}

// SetFrame keeps a small JPEG of the film frame for the phone's now-playing
// card. The key changes with the picture, so the phone asks for the new one.
func (p *Player) SetFrame(jpeg []byte) {
	p.mu.Lock()
	defer p.mu.Unlock()
	if !p.open || len(jpeg) == 0 {
		return
	}
	p.frame = append([]byte(nil), jpeg...)
	sum := sha1.Sum(jpeg)
	p.frameKey = hex.EncodeToString(sum[:])[:12]
}

// Artwork returns the last film frame for the phone's /now-art route.
func (p *Player) Artwork() (string, []byte) {
	p.mu.Lock()
	defer p.mu.Unlock()
	if !p.open || len(p.frame) == 0 {
		return "", nil
	}
	return "image/jpeg", append([]byte(nil), p.frame...)
}

// IdleNowPlaying is the phone's now-playing answer when nothing is playing.
func IdleNowPlaying() map[string]any {
	return map[string]any{
		"idle": true, "title": "", "artist": "", "album": "", "app": "", "status": "", "artKey": "",
	}
}

// NowPlaying is the phone's now-playing answer for a film in the player: its
// title, its status and the key of the last frame picture.
func (p *Player) NowPlaying() map[string]any {
	p.mu.Lock()
	defer p.mu.Unlock()
	if !p.open || p.file == "" {
		return IdleNowPlaying()
	}
	status := "Paused"
	if p.playing {
		status = "Playing"
	} else if p.ended {
		status = "Ended"
	}
	key := ""
	if len(p.frame) > 0 {
		key = p.frameKey
	}
	return map[string]any{
		"idle": false, "title": p.title, "artist": "", "album": "",
		"app": "NetStar Launcher", "status": status, "artKey": key,
	}
}

// Close clears the film and retires its stream token.
func (p *Player) Close() {
	p.mu.Lock()
	p.resetLocked()
	p.mu.Unlock()
}

func newToken() (string, bool) {
	buf := make([]byte, 16)
	if _, err := readRandom(buf); err != nil {
		return "", false
	}
	return hex.EncodeToString(buf), true
}
