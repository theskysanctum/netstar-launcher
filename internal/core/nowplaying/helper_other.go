//go:build !windows

package nowplaying

// startChild has no Windows media session to read on other platforms, so the
// service stays idle and the phone shows nothing.
func (s *Service) startChild() {
	s.mu.Lock()
	s.unavailable = true
	s.mu.Unlock()
}

// Start is the cross-platform entry point; Current calls it.
func (s *Service) Start() {
	s.mu.Lock()
	s.stopped = false
	s.unavailable = true
	s.mu.Unlock()
}

// Stop marks the service stopped.
func (s *Service) Stop() {
	s.mu.Lock()
	s.stopped = true
	s.mu.Unlock()
}
