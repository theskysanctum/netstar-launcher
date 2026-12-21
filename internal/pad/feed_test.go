package pad

import (
	"bufio"
	"encoding/json"
	"fmt"
	"net"
	"os"
	"path/filepath"
	"sync"
	"testing"
	"time"
)

func freeFeedPort(t *testing.T) int {
	t.Helper()
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("find free port: %v", err)
	}
	port := listener.Addr().(*net.TCPAddr).Port
	_ = listener.Close()
	return port
}

func startTestFeed(t *testing.T, dir string, sample func() (*Sample, string, string), padInfo func() (string, string)) (*Feed, int, string) {
	t.Helper()
	for attempt := 0; attempt < 5; attempt++ {
		port := freeFeedPort(t)
		feed := NewFeed(dir, sample, padInfo)
		feed.FirstPort = port
		feed.LastPort = port
		result := feed.Start()
		if running, _ := result["running"].(bool); running {
			raw, err := os.ReadFile(FeedFile(dir))
			if err != nil {
				t.Fatalf("read feed file: %v", err)
			}
			var state struct {
				Port  int    `json:"port"`
				Token string `json:"token"`
				PID   int    `json:"pid"`
				Pad   struct {
					Name string `json:"name"`
					GUID string `json:"guid"`
				} `json:"pad"`
			}
			if err := json.Unmarshal(raw, &state); err != nil {
				t.Fatalf("parse feed file: %v\n%s", err, raw)
			}
			if state.Port != port || len(state.Token) != 32 || state.PID != os.Getpid() {
				t.Fatalf("feed state = %#v", state)
			}
			return feed, port, state.Token
		}
	}
	t.Fatal("feed did not start on any free port")
	return nil, 0, ""
}

func readFeedLine(t *testing.T, reader *bufio.Reader, want func(map[string]any) bool) map[string]any {
	t.Helper()
	deadline := time.Now().Add(2 * time.Second)
	for time.Now().Before(deadline) {
		line, err := reader.ReadString('\n')
		if err != nil {
			t.Fatalf("read feed line: %v", err)
		}
		var payload map[string]any
		if err := json.Unmarshal([]byte(line), &payload); err != nil {
			t.Fatalf("bad feed json %q: %v", line, err)
		}
		if want == nil || want(payload) {
			return payload
		}
	}
	t.Fatal("timed out waiting for feed payload")
	return nil
}

func TestFeedAuthBroadcastAndStop(t *testing.T) {
	dir := t.TempDir()
	var mu sync.Mutex
	sample := &Sample{Wired: true}
	sample.Name = "Controller One"
	sample.Buttons[ButtonSouth] = 1
	sample.Axes[AxisLeftX] = 1234
	name, guid := "DualSense", "0123456789abcdef0123456789abcdef"
	padName, padGUID := name, guid
	feed, port, token := startTestFeed(t, dir,
		func() (*Sample, string, string) {
			mu.Lock()
			defer mu.Unlock()
			if sample == nil {
				return nil, name, guid
			}
			copySample := *sample
			return &copySample, name, guid
		},
		func() (string, string) {
			mu.Lock()
			defer mu.Unlock()
			return padName, padGUID
		},
	)
	defer feed.Stop()

	// Publishing a panel change writes the controller info to the state file.
	feed.SetPanelOpen(true)
	raw, err := os.ReadFile(FeedFile(dir))
	if err != nil {
		t.Fatalf("read feed file: %v", err)
	}
	var state struct {
		Port  int    `json:"port"`
		Token string `json:"token"`
		Pad   struct {
			Name string `json:"name"`
			GUID string `json:"guid"`
		} `json:"pad"`
	}
	if err := json.Unmarshal(raw, &state); err != nil {
		t.Fatalf("parse feed file: %v", err)
	}
	if state.Port != port || state.Token != token || state.Pad.Name != "DualSense" || state.Pad.GUID != guid {
		t.Fatalf("state file after pad update = %#v", state)
	}

	// A wrong token is dropped without a sample.
	bad, err := net.Dial("tcp", fmt.Sprintf("127.0.0.1:%d", port))
	if err != nil {
		t.Fatalf("dial bad client: %v", err)
	}
	_ = bad.SetDeadline(time.Now().Add(time.Second))
	_, _ = bad.Write([]byte("wrong-token\n"))
	buf := make([]byte, 64)
	if n, err := bad.Read(buf); err == nil && n > 0 {
		t.Fatalf("wrong token received data: %q", buf[:n])
	}
	_ = bad.Close()

	// A good token receives the current state at once.
	client, err := net.Dial("tcp", fmt.Sprintf("127.0.0.1:%d", port))
	if err != nil {
		t.Fatalf("dial feed: %v", err)
	}
	defer client.Close()
	_ = client.SetDeadline(time.Now().Add(3 * time.Second))
	if _, err := fmt.Fprintf(client, "%s\n", token); err != nil {
		t.Fatalf("write token: %v", err)
	}
	reader := bufio.NewReader(client)
	payload := readFeedLine(t, reader, func(p map[string]any) bool { return p["connected"] == true })
	if payload["name"] != "Controller One" || payload["guid"] != guid || payload["wired"] != true {
		t.Fatalf("sample payload = %#v", payload)
	}
	if payload["owner"] != false || payload["panel"] != true {
		t.Fatalf("owner/panel flags = %#v", payload)
	}
	buttons, _ := payload["buttons"].([]any)
	if len(buttons) != ButtonCount || buttons[ButtonSouth] != float64(1) {
		t.Fatalf("buttons = %#v", payload["buttons"])
	}

	// A changed sample reaches the listener.
	mu.Lock()
	sample = &Sample{Name: "Controller Two"}
	sample.Wired = false
	sample.Buttons[ButtonEast] = 1
	mu.Unlock()
	payload = readFeedLine(t, reader, func(p map[string]any) bool { return p["wired"] == false && p["name"] == "Controller Two" })
	buttons, _ = payload["buttons"].([]any)
	if buttons[ButtonEast] != float64(1) {
		t.Fatalf("updated buttons = %#v", payload["buttons"])
	}

	// A pad owner is published on the next tick.
	feed.SetPadOwner(true)
	payload = readFeedLine(t, reader, func(p map[string]any) bool { return p["owner"] == true })
	if payload["connected"] != true {
		t.Fatalf("owner payload = %#v", payload)
	}

	// A disconnected pad sends the short shape.
	mu.Lock()
	sample = nil
	mu.Unlock()
	payload = readFeedLine(t, reader, func(p map[string]any) bool { return p["connected"] == false })
	if _, hasButtons := payload["buttons"]; hasButtons {
		t.Fatalf("disconnected payload should have no buttons: %#v", payload)
	}
	if payload["guid"] != guid || payload["owner"] != true {
		t.Fatalf("disconnected payload = %#v", payload)
	}

	// Stopping closes the client, stops listening and removes the file.
	feed.Stop()
	if _, err := os.Stat(FeedFile(dir)); !os.IsNotExist(err) {
		t.Fatalf("feed file still exists after Stop: %v", err)
	}
	again, err := net.DialTimeout("tcp", fmt.Sprintf("127.0.0.1:%d", port), 300*time.Millisecond)
	if err == nil {
		_ = again.Close()
		t.Fatal("feed still accepts connections after Stop")
	}
}

func TestFeedTokenWithoutNewlineAndRestart(t *testing.T) {
	dir := t.TempDir()
	sample := &Sample{}
	feed, port, token := startTestFeed(t, dir,
		func() (*Sample, string, string) { copySample := *sample; return &copySample, "Pad", "guid" },
		func() (string, string) { return "Pad", "guid" },
	)
	client, err := net.Dial("tcp", fmt.Sprintf("127.0.0.1:%d", port))
	if err != nil {
		t.Fatalf("dial: %v", err)
	}
	_ = client.SetDeadline(time.Now().Add(2 * time.Second))
	if _, err := client.Write([]byte(token)); err != nil {
		t.Fatalf("write token: %v", err)
	}
	payload := readFeedLine(t, bufio.NewReader(client), func(p map[string]any) bool { return p["connected"] == true })
	if payload["name"] != "Controller" || payload["guid"] != "guid" {
		t.Fatalf("payload = %#v", payload)
	}
	_ = client.Close()
	feed.Stop()
	feed.SetPadOwner(false)
	// Start after Stop listens again on the same configured port and republishes.
	result := feed.Start()
	if running, _ := result["running"].(bool); !running {
		t.Fatalf("restart = %#v", result)
	}
	if _, err := os.Stat(filepath.Join(dir, "pad-feed.json")); err != nil {
		t.Fatalf("file after restart: %v", err)
	}
	stopResult := feed.Start()
	if running, _ := stopResult["running"].(bool); !running {
		t.Fatalf("second Start = %#v", stopResult)
	}
	feed.Stop()
	feed.Stop()
}
