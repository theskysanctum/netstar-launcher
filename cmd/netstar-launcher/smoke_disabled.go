//go:build !smoke

package main

import "github.com/theskysanctum/netstar-launcher/internal/core/shell"

// startSmoke is empty in the normal build. The smoke-tagged build (used only
// by the UI smoke test) runs its checks from smoke.go.
func startSmoke(service *shell.Shell, r *runner) {}
