package pad

import (
	"strings"
	"testing"
	"time"
)

func playerSample(buttons ...int) *Sample {
	sample := &Sample{}
	for _, index := range buttons {
		sample.Buttons[index] = 1
	}
	return sample
}

func TestPlayerPadEdgesAndClose(t *testing.T) {
	var state playerPadState
	actions := []string{}
	closed := 0
	action := func(value string) { actions = append(actions, value) }
	closePlayer := func() { closed++ }
	t0 := time.Unix(0, 0)

	// The first sample after the player opens is the baseline.
	state.step(playerSample(), t0, action, closePlayer)
	state.step(playerSample(ButtonSouth), t0.Add(16*time.Millisecond), action, closePlayer)
	state.step(playerSample(ButtonSouth), t0.Add(66*time.Millisecond), action, closePlayer)
	if strings.Join(actions, ",") != "toggle" {
		t.Fatalf("held A actions = %v, want one toggle", actions)
	}
	state.step(playerSample(), t0.Add(80*time.Millisecond), action, closePlayer)
	state.step(playerSample(ButtonSouth), t0.Add(96*time.Millisecond), action, closePlayer)
	if len(actions) != 2 || actions[1] != "toggle" {
		t.Fatalf("re-pressed A actions = %v", actions)
	}

	state.step(playerSample(), t0.Add(100*time.Millisecond), action, closePlayer)
	state.step(playerSample(ButtonEast), t0.Add(112*time.Millisecond), action, closePlayer)
	state.step(playerSample(ButtonEast), t0.Add(122*time.Millisecond), action, closePlayer)
	if closed != 1 {
		t.Fatalf("held B closed %d times, want 1", closed)
	}
}

func TestPlayerPadIgnoresButtonsHeldAtOpen(t *testing.T) {
	var state playerPadState
	actions := []string{}
	action := func(value string) { actions = append(actions, value) }
	t0 := time.Unix(0, 0)

	// A and left are still held from the launcher when the player window opens.
	state.step(playerSample(ButtonSouth, ButtonLeft), t0, action, nil)
	state.step(playerSample(ButtonSouth, ButtonLeft), t0.Add(500*time.Millisecond), action, nil)
	if len(actions) != 0 {
		t.Fatalf("held buttons at open fired actions = %v", actions)
	}
	state.step(playerSample(), t0.Add(510*time.Millisecond), action, nil)
	state.step(playerSample(ButtonLeft), t0.Add(520*time.Millisecond), action, nil)
	if len(actions) != 1 || actions[0] != "seek-back" {
		t.Fatalf("fresh left press actions = %v", actions)
	}
	state.step(playerSample(), t0.Add(530*time.Millisecond), action, nil)
	state.step(playerSample(ButtonSouth), t0.Add(540*time.Millisecond), action, nil)
	if len(actions) != 2 || actions[1] != "toggle" {
		t.Fatalf("fresh A press actions = %v", actions)
	}
}

func TestPlayerPadSeekAndVolumeRepeat(t *testing.T) {
	var state playerPadState
	actions := []string{}
	action := func(value string) { actions = append(actions, value) }
	t0 := time.Unix(0, 0)
	state.step(playerSample(), t0, action, nil)

	// A fresh left press seeks at once; a held left seeks again only after 220 ms.
	state.step(playerSample(ButtonLeft), t0.Add(10*time.Millisecond), action, nil)
	state.step(playerSample(ButtonLeft), t0.Add(110*time.Millisecond), action, nil)
	if len(actions) != 1 {
		t.Fatalf("seek actions at 100 ms = %v", actions)
	}
	state.step(playerSample(ButtonLeft), t0.Add(10*time.Millisecond+seekRepeat), action, nil)
	if len(actions) != 2 || actions[1] != "seek-back" {
		t.Fatalf("seek actions at repeat = %v", actions)
	}

	// Changing direction resets the repeat; volume repeats after 140 ms.
	t1 := t0.Add(time.Second)
	state.step(playerSample(ButtonUp), t1, action, nil)
	state.step(playerSample(ButtonUp), t1.Add(volumeRepeat), action, nil)
	if len(actions) != 4 || actions[2] != "volume-up" || actions[3] != "volume-up" {
		t.Fatalf("volume actions = %v", actions)
	}

	// Right seeks forward and down lowers volume.
	t2 := t1.Add(time.Second)
	state.step(playerSample(ButtonRight), t2, action, nil)
	t3 := t2.Add(time.Second)
	state.step(playerSample(ButtonDown), t3, action, nil)
	if actions[len(actions)-2] != "seek-forward" || actions[len(actions)-1] != "volume-down" {
		t.Fatalf("direction actions = %v", actions)
	}
}
