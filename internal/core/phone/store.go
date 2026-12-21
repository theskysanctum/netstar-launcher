package phone

import (
	"crypto/rand"
	"encoding/hex"
	"fmt"
	"path/filepath"

	"github.com/theskysanctum/netstar-launcher/internal/core/storefile"
)

const storeFileName = "netstar-remote.json"

func (s *Service) storePath() string {
	return filepath.Join(s.d.ProfileDir, storeFileName)
}

// loadDevices reads the paired phones from netstar-remote.json. The Electron
// store kept entries it could not understand out of the list, so only records
// with a text id and token are kept.
func (s *Service) loadDevices() []map[string]any {
	devices := make([]map[string]any, 0)
	raw := storefile.ReadJSON(s.storePath(), nil)
	object, ok := raw.(map[string]any)
	if !ok {
		return devices
	}
	list, ok := object["devices"].([]any)
	if !ok {
		return devices
	}
	for _, item := range list {
		device, ok := item.(map[string]any)
		if !ok {
			continue
		}
		id, _ := device["id"].(string)
		token, _ := device["token"].(string)
		if id == "" || token == "" {
			continue
		}
		if name, ok := device["name"].(string); !ok || name == "" {
			device["name"] = "Phone"
		}
		if _, ok := device["lastSeen"]; !ok {
			device["lastSeen"] = nil
		}
		if _, ok := device["lastNotify"]; !ok {
			device["lastNotify"] = nil
		}
		devices = append(devices, device)
	}
	return devices
}

func (s *Service) saveDevices(devices []map[string]any) error {
	if devices == nil {
		devices = make([]map[string]any, 0)
	}
	return storefile.WriteJSON(s.storePath(), map[string]any{"devices": devices}, true)
}

// newUUID returns a random RFC 4122 version 4 identifier.
func newUUID() string {
	var b [16]byte
	if _, err := rand.Read(b[:]); err != nil {
		// crypto/rand failing is fatal for pairing; the zero value would still
		// be unique enough to avoid a crash, but this path is not expected.
		return "00000000-0000-4000-8000-000000000000"
	}
	b[6] = (b[6] & 0x0f) | 0x40
	b[8] = (b[8] & 0x3f) | 0x80
	return fmt.Sprintf("%x-%x-%x-%x-%x", b[0:4], b[4:6], b[6:8], b[8:10], b[10:16])
}

// newToken returns 24 random bytes as 48 hex characters, like randomBytes(24).
func newToken() string {
	var b [24]byte
	if _, err := rand.Read(b[:]); err != nil {
		return ""
	}
	return hex.EncodeToString(b[:])
}
