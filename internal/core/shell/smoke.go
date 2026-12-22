//go:build smoke

package shell

import (
	"sync"
	"time"

	"github.com/theskysanctum/netstar-launcher/internal/core/toasts"
)

var smokeRecordStore = struct {
	sync.Mutex
	values map[string]string
}{values: map[string]string{}}

// SmokeNotify raises a notification for the UI smoke test.
func (s *Shell) SmokeNotify(title, text string) map[string]any {
	id := s.toasts.Show(toasts.Input{
		Title:    title,
		Text:     text,
		Icon:     "notifications",
		Duration: 30 * time.Second,
	})
	return map[string]any{"ok": true, "id": id}
}

// SmokeRecord stores a page-side marker for the UI smoke test.
func (s *Shell) SmokeRecord(key, value string) {
	smokeRecordStore.Lock()
	smokeRecordStore.values[key] = value
	smokeRecordStore.Unlock()
}

// SmokeRecords returns the page-side markers recorded so far.
func (s *Shell) SmokeRecords() map[string]string {
	smokeRecordStore.Lock()
	defer smokeRecordStore.Unlock()
	out := make(map[string]string, len(smokeRecordStore.values))
	for key, value := range smokeRecordStore.values {
		out[key] = value
	}
	return out
}
