package sites

import (
	"archive/zip"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"
)

const (
	// siteIconsBundle is the release asset with the full-size site logos.
	siteIconsBundle = "https://github.com/theskysanctum/netstar-launcher/releases/download/site-icons/site-icons.zip"
	siteIconsMarker = ".ready"
)

// EnsureSiteIcons reads the logo folder and, on a first launch, pulls down the
// bundle once. A failed download leaves no marker, so the next launch tries
// again; the tiles keep their fallback icons in the meantime.
func (s *Service) EnsureSiteIcons() {
	dir := filepath.Join(s.d.ProfileDir, "site-icons")
	if entries, err := os.ReadDir(dir); err == nil {
		for _, entry := range entries {
			if !entry.IsDir() && entry.Name() != siteIconsMarker {
				return
			}
		}
	}
	if _, err := os.Stat(filepath.Join(dir, siteIconsMarker)); err == nil {
		return
	}
	bundle := os.Getenv("NETSTAR_SITE_ICONS_URL")
	if bundle == "" {
		bundle = siteIconsBundle
	}
	client := s.httpClient
	if client == nil {
		client = &http.Client{Timeout: 120 * time.Second}
	}
	resp, err := client.Get(bundle)
	if err != nil {
		return
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 32<<10))
		return
	}
	temp, err := os.CreateTemp("", "netstar-site-icons-*.zip")
	if err != nil {
		return
	}
	tempPath := temp.Name()
	defer os.Remove(tempPath)
	if _, err := io.Copy(temp, io.LimitReader(resp.Body, 256<<20)); err != nil {
		_ = temp.Close()
		return
	}
	if err := temp.Close(); err != nil {
		return
	}
	if !unzipSiteIcons(tempPath, dir) {
		return
	}
	_ = os.WriteFile(filepath.Join(dir, siteIconsMarker), []byte(time.Now().UTC().Format(time.RFC3339)), 0o644)

	s.mu.Lock()
	s.ensureIconsLocked()
	s.siteIcons = loadSiteIcons(s.d.ProfileDir)
	payload := s.buildLocked(s.lastGate)
	s.mu.Unlock()
	if s.OnSitesChanged != nil {
		s.OnSitesChanged(payload)
	}
}

// unzipSiteIcons writes the bundle's image files into the logo folder. Files
// are taken by base name, so a bundle made with a folder around the images
// still lands where the reader looks.
func unzipSiteIcons(zipPath, dir string) bool {
	reader, err := zip.OpenReader(zipPath)
	if err != nil {
		return false
	}
	defer reader.Close()
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return false
	}
	wrote := false
	for _, file := range reader.File {
		if file.FileInfo().IsDir() {
			continue
		}
		name := filepath.Base(strings.ReplaceAll(file.Name, `\`, "/"))
		if name == "" || name == "." || name == ".." || name == siteIconsMarker {
			continue
		}
		ext := strings.ToLower(filepath.Ext(name))
		if _, known := siteIconMimes[ext]; !known {
			continue
		}
		if file.UncompressedSize64 > 10<<20 {
			continue
		}
		src, err := file.Open()
		if err != nil {
			continue
		}
		dst, err := os.OpenFile(filepath.Join(dir, name), os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o644)
		if err != nil {
			_ = src.Close()
			continue
		}
		_, copyErr := io.Copy(dst, io.LimitReader(src, 10<<20))
		_ = dst.Close()
		_ = src.Close()
		if copyErr == nil {
			wrote = true
		}
	}
	return wrote
}
