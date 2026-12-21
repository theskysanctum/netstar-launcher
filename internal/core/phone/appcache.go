package phone

import (
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"time"

	"github.com/theskysanctum/netstar-launcher/internal/core/storefile"
)

// The phone app comes from its own release, not from a checkout of the shell:
// the newest build is always at the same two addresses.
const (
	appURL        = "https://github.com/theskysanctum/netstar-remote/releases/latest/download/netstar-remote.apk"
	appReleaseURL = "https://api.github.com/repos/theskysanctum/netstar-remote/releases/latest"
	// How often the release is asked whether it has moved on.
	appCheckMS = 10 * 60 * 1000
)

func (s *Service) appCachePath() string {
	return filepath.Join(s.d.ProfileDir, "netstar-remote.apk")
}

func (s *Service) appMetaPath() string {
	return s.appCachePath() + ".json"
}

// cachedApp returns the app already on disk when a whole one is there.
func (s *Service) cachedApp() string {
	info, err := os.Stat(s.appCachePath())
	if err == nil && info.Size() > 1024 {
		return s.appCachePath()
	}
	return ""
}

func (s *Service) readAppMeta() map[string]any {
	raw := storefile.ReadJSON(s.appMetaPath(), nil)
	if meta, ok := raw.(map[string]any); ok && meta != nil {
		return meta
	}
	return map[string]any{}
}

func (s *Service) writeAppMeta(meta map[string]any) {
	if err := storefile.WriteJSON(s.appMetaPath(), meta, true); err != nil {
		log.Printf("NetStar Remote: could not record the app's release: %v", err)
	}
}

func cloneMeta(meta map[string]any) map[string]any {
	copy := make(map[string]any, len(meta)+2)
	for key, value := range meta {
		copy[key] = value
	}
	return copy
}

// latestRelease asks GitHub for the newest release's tag and the digest it
// publishes for netstar-remote.apk.
func (s *Service) latestRelease() (tag, digest string, err error) {
	client := &http.Client{Timeout: 10 * time.Second}
	request, err := http.NewRequest(http.MethodGet, appReleaseURL, nil)
	if err != nil {
		return "", "", err
	}
	request.Header.Set("Accept", "application/vnd.github+json")
	request.Header.Set("User-Agent", "NetStar Launcher")
	response, err := client.Do(request)
	if err != nil {
		return "", "", fmt.Errorf("GitHub could not be reached (%v)", err)
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		return "", "", fmt.Errorf("GitHub answered HTTP %d", response.StatusCode)
	}
	var release struct {
		TagName string `json:"tag_name"`
		Assets  []struct {
			Name   string `json:"name"`
			Digest string `json:"digest"`
		} `json:"assets"`
	}
	if err := json.NewDecoder(response.Body).Decode(&release); err != nil {
		return "", "", fmt.Errorf("GitHub sent an unreadable answer (%v)", err)
	}
	for _, asset := range release.Assets {
		if asset.Name == "netstar-remote.apk" {
			return release.TagName, asset.Digest, nil
		}
	}
	return release.TagName, "", nil
}

// downloadApp fetches the app, checks the digest the release publishes, and
// only then moves the whole file into place.
func (s *Service) downloadApp(tag, digest string) error {
	if digest == "" {
		return errors.New("the release publishes no digest for the app, so the download cannot be trusted")
	}
	client := &http.Client{Timeout: 60 * time.Second}
	response, err := client.Get(appURL)
	if err != nil {
		return fmt.Errorf("GitHub could not be reached (%v)", err)
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		return fmt.Errorf("GitHub answered HTTP %d", response.StatusCode)
	}
	bytesData, err := io.ReadAll(io.LimitReader(response.Body, 64*1024*1024))
	if err != nil {
		return fmt.Errorf("the download stopped early (%v)", err)
	}
	sum := sha256.Sum256(bytesData)
	got := "sha256:" + hex.EncodeToString(sum[:])
	if got != digest {
		return fmt.Errorf("the downloaded app hashes to %s, not %s", got, digest)
	}
	cached := s.appCachePath()
	if err := os.MkdirAll(filepath.Dir(cached), 0o755); err != nil {
		return err
	}
	var random [4]byte
	_, _ = rand.Read(random[:])
	incoming := fmt.Sprintf("%s.%d-%d-%s.incoming", cached, os.Getpid(), time.Now().UnixNano(), hex.EncodeToString(random[:]))
	if err := os.WriteFile(incoming, bytesData, 0o644); err != nil {
		return err
	}
	if err := os.Rename(incoming, cached); err != nil {
		_ = os.Remove(incoming)
		return err
	}
	s.writeAppMeta(map[string]any{"tag": tag, "checkedAt": time.Now().UnixMilli()})
	log.Printf("NetStar Remote: app %s verified and written to %s", tag, cached)
	return nil
}

// refreshApp asks the release for its newest tag and replaces the copy on disk
// when it changed. It returns the cached app path (empty when none is usable)
// and the check or download error, if any.
func (s *Service) refreshApp(force bool) (string, error) {
	s.appMu.Lock()
	defer s.appMu.Unlock()
	cached := s.cachedApp()
	meta := s.readAppMeta()
	now := time.Now().UnixMilli()
	lastTry := numberToInt64(meta["checkedAt"])
	if failedAt := numberToInt64(meta["failedAt"]); failedAt > lastTry {
		lastTry = failedAt
	}
	if !force && cached != "" && now-lastTry < appCheckMS {
		return cached, nil
	}
	tag, digest, err := s.latestRelease()
	if err != nil {
		s.recordAppFailure(meta, now, err)
		return cached, err
	}
	if cached == "" || tag != toString(meta["tag"]) {
		if err := s.downloadApp(tag, digest); err != nil {
			s.recordAppFailure(meta, now, err)
			return cached, err
		}
		return s.cachedApp(), nil
	}
	s.writeAppMeta(map[string]any{"tag": tag, "checkedAt": now})
	return cached, nil
}

func (s *Service) recordAppFailure(meta map[string]any, now int64, err error) {
	failed := cloneMeta(meta)
	failed["failedAt"] = now
	failed["failedWhy"] = err.Error()
	s.writeAppMeta(failed)
	log.Printf("NetStar Remote: could not check for a newer app: %v", err)
}

// lookForNewerApp never holds anyone up: a phone waiting for its download
// already has the build that is here.
func (s *Service) lookForNewerApp() {
	if s.Offline {
		return
	}
	_, _ = s.refreshApp(false)
	s.emitDevices()
}
