// Package toasts is NetStar Launcher's notification queue: a dark card in the
// top-right corner that leaves after five seconds, plus a short history for a
// notifications panel. It is the Go port of electron/toast.js without the
// window: the entry point hands the cards to the toast page.
package toasts

import (
	"sync"
	"time"
)

const (
	visibleMS  = 5000
	maxCards   = 3
	historyMax = 40
)

// Input is what raises one card.
type Input struct {
	Title    string
	Text     string
	Icon     string
	Duration time.Duration
	Action   func()
	ReplyTo  map[string]any
}

// Entry is one row of the notification history.
type Entry struct {
	ID      int
	Title   string
	Text    string
	Icon    string
	At      int64
	Seen    bool
	Action  func()
	ReplyTo map[string]any
}

type card struct {
	id      int
	title   string
	text    string
	icon    string
	action  func()
	replyTo map[string]any
}

// Service owns the cards on screen, the history and the timers.
type Service struct {
	mu        sync.Mutex
	nextID    int
	cards     []card
	history   []Entry
	timers    map[int]*time.Timer
	listeners []func(map[string]any)

	// OnCards is called with the cards on screen whenever they change. An
	// empty list means the toast window can hide.
	OnCards func([]map[string]any)
	now     func() time.Time
}

// New returns an empty notification service.
func New() *Service {
	return &Service{nextID: 1, timers: map[int]*time.Timer{}, now: time.Now}
}

func clip(text string, limit int) string {
	runes := []rune(text)
	if len(runes) <= limit {
		return text
	}
	return string(runes[:limit])
}

func replyTarget(input map[string]any) map[string]any {
	if input == nil {
		return nil
	}
	id := clip(stringOf(input["id"]), 80)
	if id == "" {
		return nil
	}
	return map[string]any{"id": id, "name": clip(stringOf(input["name"]), 80)}
}

func stringOf(value any) string {
	text, _ := value.(string)
	return text
}

// OnChange adds a listener called with the history state on every change.
func (s *Service) OnChange(callback func(map[string]any)) {
	if callback == nil {
		return
	}
	s.mu.Lock()
	s.listeners = append(s.listeners, callback)
	s.mu.Unlock()
}

func (s *Service) cardPayloadLocked() []map[string]any {
	out := make([]map[string]any, 0, len(s.cards))
	for _, item := range s.cards {
		out = append(out, map[string]any{
			"id": item.id, "title": item.title, "text": item.text, "icon": item.icon,
		})
	}
	return out
}

func (s *Service) stateLocked() map[string]any {
	unread := 0
	items := make([]map[string]any, 0, len(s.history))
	for _, entry := range s.history {
		if !entry.Seen {
			unread++
		}
		item := map[string]any{
			"id": entry.ID, "title": entry.Title, "text": entry.Text, "icon": entry.Icon,
			"at": entry.At, "seen": entry.Seen,
		}
		if entry.ReplyTo != nil {
			item["replyTo"] = entry.ReplyTo
		}
		items = append(items, item)
	}
	return map[string]any{"unread": unread, "items": items}
}

func (s *Service) emitCards(cards []map[string]any) {
	if s.OnCards != nil {
		s.OnCards(cards)
	}
}

func (s *Service) announce() {
	s.mu.Lock()
	state := s.stateLocked()
	listeners := append([]func(map[string]any){}, s.listeners...)
	s.mu.Unlock()
	for _, listener := range listeners {
		listener(state)
	}
}

// Show raises a notification. It goes on top of the others and disappears
// after five seconds unless the caller asks for longer. It stays in the
// history after it leaves the screen.
func (s *Service) Show(input Input) int {
	icon := input.Icon
	if icon == "" {
		icon = "notifications"
	}
	s.mu.Lock()
	id := s.nextID
	s.nextID++
	item := card{
		id:      id,
		title:   clip(input.Title, 120),
		text:    clip(input.Text, 300),
		icon:    clip(icon, 40),
		action:  input.Action,
		replyTo: replyTarget(input.ReplyTo),
	}
	s.cards = append(s.cards, item)
	for len(s.cards) > maxCards {
		gone := s.cards[0]
		s.cards = s.cards[1:]
		if timer, ok := s.timers[gone.id]; ok {
			timer.Stop()
			delete(s.timers, gone.id)
		}
	}
	entry := Entry{
		ID: id, Title: item.title, Text: item.text, Icon: item.icon,
		At: s.now().UnixMilli(), Action: item.action, ReplyTo: item.replyTo, Seen: false,
	}
	s.history = append([]Entry{entry}, s.history...)
	if len(s.history) > historyMax {
		s.history = s.history[:historyMax]
	}
	duration := input.Duration
	if duration <= 0 {
		duration = visibleMS * time.Millisecond
	}
	s.timers[id] = time.AfterFunc(duration, func() {
		s.Remove(id)
	})
	cards := s.cardPayloadLocked()
	s.mu.Unlock()
	s.emitCards(cards)
	s.announce()
	return id
}

// Remove takes one card off the screen.
func (s *Service) Remove(id int) {
	s.mu.Lock()
	index := -1
	for i, item := range s.cards {
		if item.id == id {
			index = i
			break
		}
	}
	if index < 0 {
		s.mu.Unlock()
		return
	}
	s.cards = append(s.cards[:index], s.cards[index+1:]...)
	if timer, ok := s.timers[id]; ok {
		timer.Stop()
		delete(s.timers, id)
	}
	cards := s.cardPayloadLocked()
	s.mu.Unlock()
	s.emitCards(cards)
}

// Cards returns the cards on screen for the toast page.
func (s *Service) Cards() []map[string]any {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.cardPayloadLocked()
}

// State returns the history and its unread count.
func (s *Service) State() map[string]any {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.stateLocked()
}

// Find returns one history row's title and reply target.
func (s *Service) Find(id int) (string, map[string]any, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	for _, entry := range s.history {
		if entry.ID == id {
			return entry.Title, entry.ReplyTo, true
		}
	}
	return "", nil, false
}

// Seen marks every history row as read.
func (s *Service) Seen() map[string]any {
	s.mu.Lock()
	changed := false
	for i := range s.history {
		if !s.history[i].Seen {
			s.history[i].Seen = true
			changed = true
		}
	}
	state := s.stateLocked()
	s.mu.Unlock()
	if changed {
		s.announce()
	}
	return state
}

// Dismiss takes one notification out of the history and off the screen.
func (s *Service) Dismiss(id int) map[string]any {
	s.mu.Lock()
	index := -1
	for i, entry := range s.history {
		if entry.ID == id {
			index = i
			break
		}
	}
	if index >= 0 {
		s.history = append(s.history[:index], s.history[index+1:]...)
	}
	state := s.stateLocked()
	s.mu.Unlock()
	s.Remove(id)
	s.announce()
	return state
}

// Activate runs a notification's action and then dismisses it.
func (s *Service) Activate(id int) map[string]any {
	s.mu.Lock()
	var action func()
	for _, entry := range s.history {
		if entry.ID == id {
			action = entry.Action
			break
		}
	}
	s.mu.Unlock()
	if action != nil {
		func() {
			defer func() { _ = recover() }()
			action()
		}()
	}
	return s.Dismiss(id)
}

// ClearHistory empties the list. Cards on screen keep their own timers.
func (s *Service) ClearHistory() map[string]any {
	s.mu.Lock()
	s.history = nil
	state := s.stateLocked()
	s.mu.Unlock()
	s.announce()
	return state
}

// Clear takes every card away at once, for a shell that is closing.
func (s *Service) Clear() {
	s.mu.Lock()
	for _, timer := range s.timers {
		timer.Stop()
	}
	s.timers = map[int]*time.Timer{}
	s.cards = nil
	s.mu.Unlock()
	s.emitCards([]map[string]any{})
}
