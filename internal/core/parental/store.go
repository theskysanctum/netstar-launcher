// Package parental guards the Adult section with a PIN.
//
// Only a salted scrypt hash of the PIN is stored. The shelf is a session:
// the PIN opens it, and putting the launcher away, leaving the section or
// changing the PIN locks it again. Five wrong tries start a wait that doubles
// each time, up to five minutes, and the wait is saved so closing the launcher
// is not a way to start over.
package parental

import (
	"crypto/rand"
	"crypto/subtle"
	"encoding/hex"
	"math"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"time"

	"golang.org/x/crypto/scrypt"

	"github.com/theskysanctum/netstar-launcher/internal/core/storefile"
)

// FileName is the parental settings file inside the profile folder.
const FileName = "parental.json"

const (
	freeTries  = 5
	blockMS    = 30 * 1000
	blockMaxMS = 5 * 60 * 1000
)

var pinPattern = regexp.MustCompile(`^\d{4,8}$`)

// Store is parental.json plus the unlocked state of this session.
type Store struct {
	mu       sync.Mutex
	dir      string
	saved    state
	loaded   bool
	open     bool
	OnChange func(unlocked bool)
}

type state struct {
	pinSet       bool
	salt         string
	hash         string
	hidden       bool
	attempts     int
	blockedUntil int64
}

// New returns the parental store in the given profile folder.
func New(dir string) *Store {
	return &Store{dir: dir}
}

// File returns the path of parental.json.
func (s *Store) File() string { return filepath.Join(s.dir, FileName) }

// State returns what the settings pane and the Games tab ask: whether a PIN
// is set, whether the Adult section is hidden, and whether this session is open.
func (s *Store) State() map[string]any {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.loadLocked()
	return map[string]any{
		"pinSet":   s.saved.pinSet,
		"hidden":   s.saved.hidden,
		"unlocked": s.open,
	}
}

// Unlock checks a PIN and, when it is right, opens the Adult section for this session.
func (s *Store) Unlock(pin string) map[string]any {
	if result, ok := s.attempt(pin); !ok {
		return result
	}
	s.mu.Lock()
	was := s.open
	s.open = true
	s.mu.Unlock()
	if !was {
		s.emit()
	}
	return map[string]any{"ok": true, "state": s.State()}
}

// Check checks a PIN without opening the Adult section (used for kiosk mode).
func (s *Store) Check(pin string) map[string]any {
	result, _ := s.attempt(pin)
	return result
}

// Lock closes the Adult section again.
func (s *Store) Lock() map[string]any {
	s.mu.Lock()
	was := s.open
	s.open = false
	s.mu.Unlock()
	if was {
		s.emit()
	}
	return map[string]any{"unlocked": false}
}

// Save sets or changes the PIN, moves the hide switch, or removes the PIN.
// With no PIN set, the digits in pin become the new PIN. With a PIN set, pin
// is the current PIN and every change needs it.
func (s *Store) Save(input map[string]any) map[string]any {
	pin := strings.TrimSpace(asString(input["pin"]))
	next := strings.TrimSpace(asString(input["newPin"]))

	s.mu.Lock()
	s.loadLocked()
	hasPin := s.saved.pinSet
	s.mu.Unlock()

	if hasPin {
		if result, ok := s.attempt(pin); !ok {
			return result
		}
	}

	remove, _ := input["remove"].(bool)
	if remove {
		s.Lock()
		s.mu.Lock()
		s.saved = state{}
		s.loaded = true
		_ = storefile.WriteJSON(s.File(), map[string]any{
			"pinSet": false, "salt": "", "hash": "", "hidden": false, "attempts": 0, "blockedUntil": 0,
		}, true)
		s.mu.Unlock()
		return map[string]any{"ok": true, "state": s.State()}
	}

	chosen := next
	if !hasPin {
		chosen = pin
	}
	if !hasPin && chosen == "" {
		return map[string]any{"ok": false, "error": "Choose a PIN of 4 to 8 digits."}
	}
	if chosen != "" && !validPin(chosen) {
		return map[string]any{"ok": false, "error": "A PIN is 4 to 8 digits."}
	}

	s.mu.Lock()
	salt, hash := s.saved.salt, s.saved.hash
	if chosen != "" {
		salt = newSalt()
		hash = hashPin(chosen, salt)
	}
	hidden, _ := input["hidden"].(bool)
	s.saved = clean(map[string]any{
		"pinSet": true, "salt": salt, "hash": hash, "hidden": hidden,
	})
	s.loaded = true
	snapshot := s.saved
	s.mu.Unlock()

	s.Lock()
	s.write(snapshot)
	return map[string]any{"ok": true, "state": s.State()}
}

// attempt checks the digits against the saved PIN with the saved backoff.
func (s *Store) attempt(pin string) (map[string]any, bool) {
	s.mu.Lock()
	s.loadLocked()
	current := s.saved
	s.mu.Unlock()

	if !current.pinSet {
		return map[string]any{"ok": false, "error": "No PIN is set."}, false
	}
	now := time.Now().UnixMilli()
	if current.blockedUntil > now {
		return map[string]any{
			"ok":      false,
			"error":   waitMessage(current.blockedUntil, now),
			"blocked": true,
		}, false
	}
	if matches(current, strings.TrimSpace(pin)) {
		if current.attempts != 0 || current.blockedUntil != 0 {
			current.attempts = 0
			current.blockedUntil = 0
			s.write(current)
		}
		return map[string]any{"ok": true}, true
	}
	current.attempts++
	if current.attempts >= freeTries {
		wait := int64(blockMS) * int64(math.Pow(2, float64(current.attempts-freeTries)))
		if wait > blockMaxMS {
			wait = blockMaxMS
		}
		current.blockedUntil = now + wait
	} else {
		current.blockedUntil = 0
	}
	s.write(current)
	if current.blockedUntil > 0 {
		return map[string]any{
			"ok":      false,
			"error":   waitMessage(current.blockedUntil, now),
			"blocked": true,
		}, false
	}
	return map[string]any{"ok": false, "error": "That PIN is not right."}, false
}

func (s *Store) write(next state) {
	s.mu.Lock()
	s.saved = next
	s.loaded = true
	dir := s.dir
	s.mu.Unlock()
	_ = storefile.WriteJSON(filepath.Join(dir, FileName), map[string]any{
		"pinSet":       next.pinSet,
		"salt":         next.salt,
		"hash":         next.hash,
		"hidden":       next.hidden,
		"attempts":     next.attempts,
		"blockedUntil": next.blockedUntil,
	}, true)
}

func (s *Store) emit() {
	s.mu.Lock()
	callback := s.OnChange
	open := s.open
	s.mu.Unlock()
	if callback != nil {
		callback(open)
	}
}

func (s *Store) loadLocked() {
	if s.loaded {
		return
	}
	s.loaded = true
	raw, _ := storefile.ReadJSON(filepath.Join(s.dir, FileName), nil).(map[string]any)
	s.saved = clean(raw)
}

func clean(raw map[string]any) state {
	salt := asString(raw["salt"])
	hash := asString(raw["hash"])
	pinSet := salt != "" && hash != ""
	wanted := false
	if raw != nil {
		if hidden, ok := raw["hidden"].(bool); ok {
			wanted = hidden
		} else if enabled, ok := raw["enabled"].(bool); ok {
			// Files written when the PIN and the switch were one setting said `enabled`.
			wanted = enabled
		}
	}
	attempts := intFrom(raw["attempts"])
	if attempts < 0 {
		attempts = 0
	}
	if attempts > 1000 {
		attempts = 1000
	}
	blocked := int64From(raw["blockedUntil"])
	if blocked < 0 {
		blocked = 0
	}
	return state{
		pinSet:       pinSet,
		salt:         ifThen(pinSet, salt, ""),
		hash:         ifThen(pinSet, hash, ""),
		hidden:       pinSet && wanted,
		attempts:     attempts,
		blockedUntil: blocked,
	}
}

func ifThen(condition bool, whenTrue, whenFalse string) string {
	if condition {
		return whenTrue
	}
	return whenFalse
}

func waitMessage(blockedUntil, now int64) string {
	seconds := int(math.Ceil(float64(blockedUntil-now) / 1000))
	if seconds < 1 {
		seconds = 1
	}
	return "Too many tries. Wait " + itoa(seconds) + " seconds and try again."
}

func itoa(n int) string {
	if n == 0 {
		return "0"
	}
	var digits []byte
	for n > 0 {
		digits = append([]byte{byte('0' + n%10)}, digits...)
		n /= 10
	}
	return string(digits)
}

func asString(value any) string {
	text, _ := value.(string)
	return text
}

func intFrom(value any) int {
	return int(floatFrom(value))
}

func int64From(value any) int64 {
	return int64(floatFrom(value))
}

func floatFrom(value any) float64 {
	switch number := value.(type) {
	case float64:
		return number
	case int:
		return float64(number)
	case int64:
		return float64(number)
	}
	return 0
}

// validPin reports whether the PIN is 4 to 8 digits.
func validPin(pin string) bool {
	return pinPattern.MatchString(pin)
}

func newSalt() string {
	raw := make([]byte, 16)
	if _, err := rand.Read(raw); err != nil {
		return ""
	}
	return hex.EncodeToString(raw)
}

// hashPin matches Electron's crypto.scryptSync(pin, salt, 32) with the default
// cost N=16384, r=8, p=1. The salt is the hex string as stored, not decoded.
func hashPin(pin, salt string) string {
	key, err := scrypt.Key([]byte(pin), []byte(salt), 16384, 8, 1, 32)
	if err != nil {
		return ""
	}
	return hex.EncodeToString(key)
}

func matches(saved state, pin string) bool {
	if !saved.pinSet {
		return true
	}
	candidate, err := hex.DecodeString(hashPin(pin, saved.salt))
	if err != nil {
		return false
	}
	known, err := hex.DecodeString(saved.hash)
	if err != nil || len(known) != len(candidate) {
		return false
	}
	return subtle.ConstantTimeCompare(known, candidate) == 1
}
