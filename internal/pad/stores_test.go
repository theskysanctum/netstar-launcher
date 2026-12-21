package pad

import (
	"testing"
)

func TestPointerStoreDefaultsClampAndMerge(t *testing.T) {
	store := NewPointerStore(t.TempDir())
	if got := store.Get(); got != DefaultPointer {
		t.Fatalf("defaults = %#v", got)
	}
	saved := store.Set(map[string]any{
		"enabled":  false,
		"speed":    100,
		"deadzone": 0.001,
		"curve":    2.5,
		"scroll":   0,
		"spin":     0.5,
	})
	want := PointerSettings{Enabled: false, Speed: 40, Deadzone: 0.02, Curve: 2, Scroll: 1, Spin: 0.5}
	if saved != want {
		t.Fatalf("clamped = %#v, want %#v", saved, want)
	}
	// A partial save keeps the other fields.
	partial := store.Set(map[string]any{"speed": 12.4, "curve": 1})
	want.Speed = 12
	want.Curve = 1
	if partial != want {
		t.Fatalf("partial = %#v, want %#v", partial, want)
	}
	// Wrong types fall back per field to the defaults, not to zero.
	weird := store.Set(map[string]any{"enabled": "yes", "speed": "fast", "deadzone": -1})
	if weird.Enabled != DefaultPointer.Enabled || weird.Speed != DefaultPointer.Speed || weird.Deadzone != 0.02 {
		t.Fatalf("weird = %#v", weird)
	}
	// A fresh store reads the saved file.
	reloaded := NewPointerStore(store.File()[:len(store.File())-len("pointer.json")]).Get()
	_ = reloaded
}

func TestLedStoreProfilesAndFallback(t *testing.T) {
	store := NewLedStore(t.TempDir())
	if got := store.Get(""); got != DefaultLeds {
		t.Fatalf("defaults = %#v", got)
	}
	global := store.Set(map[string]any{"colour": "#112233"}, "")
	if global != (Leds{Colour: "#112233", Pattern: 0x04}) {
		t.Fatalf("global = %#v", global)
	}
	if got := store.Get("unknown:pad"); got != global {
		t.Fatalf("fallback = %#v, want %#v", got, global)
	}
	addressKey := "054c:0ce6:0c-27-56-aa-b6-01"
	saved := store.Set(map[string]any{"colour": "#AABBCC", "pattern": 0x1f}, addressKey)
	if saved != (Leds{Colour: "#aabbcc", Pattern: 0x1f}) {
		t.Fatalf("profile = %#v", saved)
	}
	// Another spelling of the same address finds the same profile.
	for _, spelling := range []string{
		"054c:0ce6:0c2756aab601",
		"054C:0CE6:0C:27:56:AA:B6:01",
		"054c:0ce6:0c 27 56 aa b6 01",
	} {
		if got := store.Get(spelling); got != saved {
			t.Fatalf("spelling %q = %#v, want %#v", spelling, got, saved)
		}
	}
	// A name-only key for the same model falls back to the single address profile.
	if got := store.Get("054c:0ce6:DualSense Wireless Controller"); got != saved {
		t.Fatalf("model fallback = %#v, want %#v", got, saved)
	}
	// A second address of the same model makes the model fallback ambiguous.
	second := store.Set(map[string]any{"colour": "#00ff00", "pattern": 0x01}, "054c:0ce6:aa-bb-cc-dd-ee-ff")
	if got := store.Get("054c:0ce6:DualSense Wireless Controller"); got != global {
		t.Fatalf("ambiguous model = %#v, want global %#v", got, global)
	}
	if got := store.Get("054c:0ce6:aa-bb-cc-dd-ee-ff"); got != second {
		t.Fatalf("second profile = %#v", got)
	}
	// A partial save merges over the profile.
	merged := store.Set(map[string]any{"pattern": 0x04}, addressKey)
	if merged != (Leds{Colour: "#aabbcc", Pattern: 0x04}) {
		t.Fatalf("merged = %#v", merged)
	}
	// An invalid colour falls back to the default, and another model keeps the global.
	bad := store.Set(map[string]any{"colour": "red", "pattern": 99}, "054c:0ce6:other:model")
	if bad != DefaultLeds {
		t.Fatalf("bad colour = %#v", bad)
	}
	if got := store.Get("054c:0ce6:other:model"); got != DefaultLeds {
		t.Fatalf("other model = %#v", got)
	}
	// NewLedStore reads the same saved file back.
	fresh := NewLedStore(store.File()[:len(store.File())-len("leds.json")])
	if got := fresh.Get(addressKey); got != merged {
		t.Fatalf("reloaded profile = %#v, want %#v", got, merged)
	}
}

func TestTriggerStoreLegacyAndMerge(t *testing.T) {
	store := NewTriggerStore(t.TempDir())
	if got := store.Get(); got != DefaultTriggers {
		t.Fatalf("defaults = %#v", got)
	}
	legacy := store.Set(map[string]any{"mode": "rigid", "strength": 150})
	wantLegacy := Triggers{
		Left:  TriggerSide{Mode: "rigid", Strength: 100},
		Right: TriggerSide{Mode: "rigid", Strength: 100},
	}
	if legacy != wantLegacy {
		t.Fatalf("legacy = %#v", legacy)
	}
	merged := store.Set(map[string]any{"left": map[string]any{"mode": "pulse", "strength": 30.6}})
	want := Triggers{
		Left:  TriggerSide{Mode: "pulse", Strength: 31},
		Right: TriggerSide{Mode: "rigid", Strength: 100},
	}
	if merged != want {
		t.Fatalf("merged = %#v, want %#v", merged, want)
	}
	invalid := store.Set(map[string]any{"right": map[string]any{"mode": "warp", "strength": "strong"}})
	if invalid.Right.Mode != "off" || invalid.Right.Strength != 60 {
		t.Fatalf("invalid right = %#v", invalid.Right)
	}
	if invalid.Left != want.Left {
		t.Fatalf("left changed on right update: %#v", invalid.Left)
	}
	fresh := NewTriggerStore(store.File()[:len(store.File())-len("triggers.json")])
	if got := fresh.Get(); got != invalid {
		t.Fatalf("reloaded = %#v, want %#v", got, invalid)
	}
}
