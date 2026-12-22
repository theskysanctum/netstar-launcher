//go:build windows

package nowplaying

import (
	"bufio"
	"io"
	"log"
	"os"
	"os/exec"
	"strings"
	"syscall"
	"time"
)

// Start runs the media session helper. It is safe to call more than once.
func (s *Service) Start() {
	s.mu.Lock()
	s.stopped = false
	s.mu.Unlock()
	s.startChild()
}

// Stop kills the helper process and removes its temporary script.
func (s *Service) Stop() {
	s.mu.Lock()
	s.stopped = true
	cmd := s.child
	s.child = nil
	script := s.scriptPath
	s.scriptPath = ""
	s.mu.Unlock()
	if cmd != nil && cmd.Process != nil {
		_ = cmd.Process.Kill()
	}
	if script != "" {
		_ = os.Remove(script)
	}
}

func (s *Service) startChild() {
	s.mu.Lock()
	if s.child != nil || s.stopped || s.unavailable {
		s.mu.Unlock()
		return
	}
	script := s.scriptPath
	if script == "" {
		file, err := os.CreateTemp("", "netstar-media-session-*.ps1")
		if err != nil {
			s.unavailable = true
			s.mu.Unlock()
			log.Printf("netstar: now playing helper could not be written: %v", err)
			return
		}
		_, writeErr := file.Write(helperScript)
		closeErr := file.Close()
		if writeErr != nil || closeErr != nil {
			name := file.Name()
			s.unavailable = true
			s.mu.Unlock()
			_ = os.Remove(name)
			log.Printf("netstar: now playing helper could not be written")
			return
		}
		s.scriptPath = file.Name()
		script = s.scriptPath
	}

	cmd := exec.Command(
		"powershell.exe",
		"-NoProfile", "-NonInteractive", "-NoLogo", "-ExecutionPolicy", "Bypass",
		"-File", script,
	)
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true}
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		s.mu.Unlock()
		log.Printf("netstar: now playing helper could not start: %v", err)
		s.scheduleRestart()
		return
	}
	if err := cmd.Start(); err != nil {
		s.mu.Unlock()
		log.Printf("netstar: now playing helper could not start: %v", err)
		s.scheduleRestart()
		return
	}
	s.child = cmd
	s.mu.Unlock()
	go s.readOutput(cmd, stdout)
}

func (s *Service) readOutput(cmd *exec.Cmd, stdout io.Reader) {
	reader := bufio.NewReaderSize(stdout, 64*1024)
	for {
		line, err := reader.ReadString('\n')
		if trimmed := strings.TrimSpace(line); trimmed != "" {
			s.handleLine(trimmed)
		}
		if err != nil {
			break
		}
	}
	_ = cmd.Wait()
	s.mu.Lock()
	if s.child == cmd {
		s.child = nil
	}
	retry := !s.stopped && !s.unavailable
	s.mu.Unlock()
	if retry {
		s.scheduleRestart()
	}
}

func (s *Service) scheduleRestart() {
	time.AfterFunc(1500*time.Millisecond, s.startChild)
}
