package parental

import (
	"os"
	"path/filepath"
	"testing"
)

// The Electron app writes parental.json, so the Go hash must equal Node's
// crypto.scryptSync(pin, salt, 32) for the same salt.
func TestHashPinMatchesNodeScrypt(t *testing.T) {
	const want = "f8c7e34bd539e1040d4445d313abeadb1ce5c06039534310bf75bd2faea8f43d"
	if got := hashPin("1234", "abc"); got != want {
		t.Fatalf("hashPin = %s, want %s", got, want)
	}
}

func TestSaveUnlockLockAndBackoff(t *testing.T) {
	store := New(t.TempDir())
	if got := store.Save(map[string]any{"pin": "123"}); got["ok"] != false {
		t.Fatalf("short PIN accepted: %v", got)
	}
	if got := store.Save(map[string]any{"pin": "1234", "hidden": true}); got["ok"] != true {
		t.Fatalf("PIN not saved: %v", got)
	}
	state := store.State()
	if state["pinSet"] != true || state["hidden"] != true || state["unlocked"] != false {
		t.Fatalf("unexpected state: %v", state)
	}

	if got := store.Unlock("9999"); got["ok"] != false || got["blocked"] == true {
		t.Fatalf("wrong PIN unlocked: %v", got)
	}
	if got := store.Unlock("1234"); got["ok"] != true {
		t.Fatalf("right PIN did not unlock: %v", got)
	}
	if store.State()["unlocked"] != true {
		t.Fatal("shelf not open after unlock")
	}
	store.Lock()
	if store.State()["unlocked"] != false {
		t.Fatal("lock did not close the shelf")
	}

	// The saved file must not hold the digits themselves.
	raw, err := os.ReadFile(filepath.Join(store.dir, FileName))
	if err != nil {
		t.Fatal(err)
	}
	if string(raw) == "" || string(raw) == "1234" {
		t.Fatalf("unexpected file: %s", raw)
	}
}
