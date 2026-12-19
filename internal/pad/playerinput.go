package pad

import "time"

const (
	seekRepeat   = 220 * time.Millisecond
	volumeRepeat = 140 * time.Millisecond
)

// playerPadState holds the edge and repeat state of the pad while the film
// player is up: A toggles play, B closes, left and right seek ten seconds and
// up and down change the volume. It follows electron/player.js.
type playerPadState struct {
	last      [ButtonCount]bool
	primed    bool
	direction string
	// seeded marks a direction that was already held on the first sample, so
	// it waits for a release before it seeks or changes the volume.
	seeded   bool
	since    time.Time
	lastStep time.Time
}

func (p *playerPadState) step(sample *Sample, now time.Time, action func(string), closePlayer func()) {
	if sample == nil {
		*p = playerPadState{}
		return
	}
	down := func(index int) bool { return sample.Buttons[index] != 0 }
	direction := ""
	if down(ButtonLeft) {
		direction = "left"
	} else if down(ButtonRight) {
		direction = "right"
	} else if down(ButtonUp) {
		direction = "up"
	} else if down(ButtonDown) {
		direction = "down"
	}
	// The button that started the film can still be held on the first sample.
	// Take that sample as the baseline so it does not toggle, seek or repeat
	// until the person lets go and presses again.
	if !p.primed {
		p.primed = true
		for i := range p.last {
			p.last[i] = down(i)
		}
		p.direction = direction
		p.seeded = direction != ""
		p.since = now
		p.lastStep = now
		return
	}
	pressed := func(index int) bool { return down(index) && !p.last[index] }

	if pressed(ButtonSouth) && action != nil {
		action("toggle")
	}
	if pressed(ButtonEast) && closePlayer != nil {
		closePlayer()
	}

	if direction != p.direction {
		p.direction = direction
		p.seeded = false
		p.since = now
		p.lastStep = now
		if direction != "" {
			playerAction(direction, action)
		}
	} else if direction != "" && !p.seeded {
		wait := seekRepeat
		if direction == "up" || direction == "down" {
			wait = volumeRepeat
		}
		if now.Sub(p.since) >= wait && now.Sub(p.lastStep) >= wait {
			p.lastStep = now
			playerAction(direction, action)
		}
	}
	for i := range p.last {
		p.last[i] = down(i)
	}
}

func playerAction(direction string, action func(string)) {
	if action == nil {
		return
	}
	switch direction {
	case "left":
		action("seek-back")
	case "right":
		action("seek-forward")
	case "up":
		action("volume-up")
	case "down":
		action("volume-down")
	}
}
