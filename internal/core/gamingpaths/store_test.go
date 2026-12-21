package gamingpaths

import (
	"os"
	"path/filepath"
	"testing"
)

func writeJSON(t *testing.T, path, text string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(text), 0o644); err != nil {
		t.Fatal(err)
	}
}

func TestLegacyFoldersAreImportedOnce(t *testing.T) {
	appData := t.TempDir()
	store := New(filepath.Join(appData, "netstar-shell"))
	roms := filepath.Join(appData, "LegacyROMs")
	emulators := filepath.Join(appData, "LegacyEmulators")
	writeJSON(t, filepath.Join(appData, "NetStar ROMs", "roms.json"), `{"romsRoot":`+quote(roms)+`}`)
	writeJSON(t, filepath.Join(appData, "NetStar Store", "store.json"), `{"installRoot":`+quote(emulators)+`,"romsRoot":`+quote(filepath.Join(appData, "OtherROMs"))+`}`)

	paths := store.Read()
	if paths.RomsRoot != roms {
		t.Fatalf("romsRoot = %q, want the first legacy value %q", paths.RomsRoot, roms)
	}
	if paths.EmulatorsRoot != emulators {
		t.Fatalf("emulatorsRoot = %q, want the Store installRoot %q", paths.EmulatorsRoot, emulators)
	}
	if _, err := os.Stat(store.File()); err != nil {
		t.Fatalf("gaming.json was not written after import: %v", err)
	}

	// A shared value now wins over every legacy file.
	sharedRoms := filepath.Join(appData, "SharedROMs")
	sharedEmulators := filepath.Join(appData, "SharedEmulators")
	pool := filepath.Join(appData, "Pool")
	store.Write(Paths{RomsRoot: sharedRoms, EmulatorsRoot: sharedEmulators, Pools: []string{sharedRoms, pool}})
	again := store.Read()
	if again.RomsRoot != sharedRoms {
		t.Fatalf("romsRoot = %q, want the shared value %q", again.RomsRoot, sharedRoms)
	}
	if len(again.Pools) != 1 || again.Pools[0] != pool {
		t.Fatalf("pools = %v, want only %q", again.Pools, pool)
	}
}

func TestApplyAndRemovePool(t *testing.T) {
	appData := t.TempDir()
	store := New(filepath.Join(appData, "netstar-shell"))
	if got := store.Apply("pool", "  "); got["ok"] != false {
		t.Fatalf("empty folder accepted: %v", got)
	}
	if got := store.Apply("nope", appData); got["ok"] != false {
		t.Fatalf("unknown kind accepted: %v", got)
	}
	pool := filepath.Join(appData, "Pool")
	added := store.Apply("pool", pool)
	if added["ok"] != true {
		t.Fatalf("pool not added: %v", added)
	}
	if got := store.RemovePool(pool); got["ok"] != true {
		t.Fatalf("pool not removed: %v", got)
	}
	if len(store.Read().Pools) != 0 {
		t.Fatalf("pool still present: %v", store.Read().Pools)
	}
}

// quote writes a JSON string with the backslashes Windows paths contain.
func quote(text string) string {
	out := []byte{'"'}
	for _, r := range text {
		if r == '\\' || r == '"' {
			out = append(out, '\\')
		}
		out = append(out, string(r)...)
	}
	return string(append(out, '"'))
}
