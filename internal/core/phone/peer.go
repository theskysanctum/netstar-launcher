package phone

import (
	"bufio"
	"encoding/binary"
	"encoding/json"
	"fmt"
	"io"
	"math"
	"net"
	"strings"
	"sync"
	"time"
	"unicode"
)

// --- WebSocket, as much of it as this needs: text frames in, text frames out ---

type peer struct {
	s       *Service
	conn    net.Conn
	reader  *bufio.Reader
	address string

	writeMu   sync.Mutex
	closeOnce sync.Once

	// deviceID, native, notifications and held are guarded by s.mu.
	deviceID      string
	native        *bool
	notifications *bool
	held          map[string]bool

	// fragments and fragmentBytes belong to the peer's read loop.
	fragments     [][]byte
	fragmentBytes int
}

const peerReadTimeout = 15 * time.Minute

func readFrame(reader *bufio.Reader) (fin bool, opcode byte, payload []byte, err error) {
	var header [2]byte
	if _, err = io.ReadFull(reader, header[:]); err != nil {
		return
	}
	fin = header[0]&0x80 != 0
	opcode = header[0] & 0x0f
	masked := header[1]&0x80 != 0
	length := int(header[1] & 0x7f)
	if length == 126 {
		var ext [2]byte
		if _, err = io.ReadFull(reader, ext[:]); err != nil {
			return
		}
		length = int(binary.BigEndian.Uint16(ext[:]))
	} else if length == 127 {
		var ext [8]byte
		if _, err = io.ReadFull(reader, ext[:]); err != nil {
			return
		}
		value := binary.BigEndian.Uint64(ext[:])
		if value > maxText {
			err = fmt.Errorf("frame too large")
			return
		}
		length = int(value)
	}
	if length > maxText {
		err = fmt.Errorf("frame too large")
		return
	}
	var mask [4]byte
	if masked {
		if _, err = io.ReadFull(reader, mask[:]); err != nil {
			return
		}
	}
	payload = make([]byte, length)
	if _, err = io.ReadFull(reader, payload); err != nil {
		return
	}
	if masked {
		for i := range payload {
			payload[i] ^= mask[i%4]
		}
	}
	return
}

func (p *peer) writeFrame(opcode byte, payload []byte) error {
	length := len(payload)
	var header []byte
	switch {
	case length < 126:
		header = []byte{0x80 | opcode, byte(length)}
	case length < 65536:
		header = []byte{0x80 | opcode, 126, byte(length >> 8), byte(length & 0xff)}
	default:
		header = make([]byte, 10)
		header[0] = 0x80 | opcode
		header[1] = 127
		binary.BigEndian.PutUint64(header[2:], uint64(length))
	}
	p.writeMu.Lock()
	defer p.writeMu.Unlock()
	if p.conn == nil {
		return fmt.Errorf("closed")
	}
	_ = p.conn.SetWriteDeadline(time.Now().Add(10 * time.Second))
	buffer := make([]byte, 0, len(header)+length)
	buffer = append(buffer, header...)
	buffer = append(buffer, payload...)
	for len(buffer) > 0 {
		n, err := p.conn.Write(buffer)
		if err != nil {
			return err
		}
		buffer = buffer[n:]
	}
	return nil
}

func (p *peer) send(message any) {
	data, err := json.Marshal(message)
	if err != nil {
		return
	}
	if err := p.writeFrame(0x1, data); err != nil {
		p.s.dropPeer(p)
	}
}

func (p *peer) readLoop() {
	defer p.s.wg.Done()
	defer p.s.dropPeer(p)
	for {
		_ = p.conn.SetReadDeadline(time.Now().Add(peerReadTimeout))
		fin, opcode, payload, err := readFrame(p.reader)
		if err != nil {
			return
		}
		switch opcode {
		case 0x8: // close
			return
		case 0x9: // ping
			_ = p.writeFrame(0xa, payload)
		case 0xa: // pong
			continue
		case 0x1: // text
			p.fragments = nil
			p.fragmentBytes = 0
			if fin {
				p.handleText(string(payload))
			} else {
				p.fragments = append(p.fragments, payload)
				p.fragmentBytes = len(payload)
			}
		case 0x0: // continuation
			if p.fragments == nil {
				continue
			}
			p.fragments = append(p.fragments, payload)
			p.fragmentBytes += len(payload)
			if p.fragmentBytes > maxText {
				return
			}
			if fin {
				text := string(joinFragments(p.fragments))
				p.fragments = nil
				p.fragmentBytes = 0
				p.handleText(text)
			}
		}
	}
}

func joinFragments(parts [][]byte) []byte {
	total := 0
	for _, part := range parts {
		total += len(part)
	}
	out := make([]byte, 0, total)
	for _, part := range parts {
		out = append(out, part...)
	}
	return out
}

func (p *peer) handleText(text string) {
	var message map[string]any
	if err := json.Unmarshal([]byte(text), &message); err != nil || message == nil {
		return
	}
	kind, ok := message["t"].(string)
	if !ok {
		return
	}
	defer func() {
		if recovered := recover(); recovered != nil {
			// One message that goes wrong must not take the shell with it.
			p.s.emitWarn(fmt.Sprintf("a message from a phone failed: %v", recovered))
		}
	}()
	p.s.handleMessage(p, kind, message)
}

func (s *Service) noteConnectionLocked(p *peer, device map[string]any, message map[string]any) {
	device["lastSeen"] = isoNow()
	if native, ok := message["native"].(bool); ok {
		value := native
		p.native = &value
	} else {
		p.native = nil
	}
	if p.native != nil && !*p.native {
		p.notifications = nil
	} else if notifications, ok := message["notifications"].(bool); ok {
		value := notifications
		p.notifications = &value
	} else {
		p.notifications = nil
	}
}

func (s *Service) pairWaitLocked(address string, now int64) int64 {
	attempt := s.wrongCodes[address]
	if attempt == nil {
		return 0
	}
	if attempt.until > now {
		return attempt.until - now
	}
	// A failed run that has aged out is forgotten.
	if now-attempt.at > pairWaitMS {
		delete(s.wrongCodes, address)
	}
	return 0
}

func (s *Service) noteWrongCodeLocked(address string, now int64) string {
	attempt := s.wrongCodes[address]
	if attempt == nil {
		attempt = &pairAttempt{at: now}
	}
	attempt.count++
	attempt.at = now
	warning := ""
	if attempt.count >= pairTries {
		attempt.count = 0
		attempt.until = now + pairWaitMS
		warning = fmt.Sprintf("%d wrong pairing codes from %s, which now waits ten minutes", pairTries, address)
	}
	s.wrongCodes[address] = attempt
	return warning
}

func deviceMessageName(value any) string {
	name := ""
	if truthy(value) {
		name = toString(value)
	}
	if name == "" {
		name = "Phone"
	}
	name = sliceRunes(name, 40)
	if name == "" {
		name = "Phone"
	}
	return name
}

// handleMessage is the phone protocol. kind is the message's "t" field.
func (s *Service) handleMessage(p *peer, kind string, message map[string]any) {
	now := time.Now().UnixMilli()

	if kind == "pair" {
		s.mu.Lock()
		wait := s.pairWaitLocked(p.address, now)
		if wait > 0 {
			minutes := int(math.Ceil(float64(wait) / 60000))
			word := "s"
			if minutes == 1 {
				word = ""
			}
			s.mu.Unlock()
			p.send(map[string]any{"t": "denied", "reason": fmt.Sprintf("Too many wrong codes from this device. Try again in %d minute%s.", minutes, word)})
			return
		}
		if strings.TrimSpace(toString(message["code"])) != s.code {
			warning := s.noteWrongCodeLocked(p.address, now)
			s.mu.Unlock()
			if warning != "" {
				s.emitWarn(warning)
			}
			p.send(map[string]any{"t": "denied", "reason": "That code is not the one on the computer."})
			return
		}
		delete(s.wrongCodes, p.address)
		device := s.addDeviceLocked(deviceMessageName(message["name"]))
		id := toString(device["id"])
		p.deviceID = id
		s.live[id] = p
		s.noteConnectionLocked(p, device, message)
		// The code is spent: a screenshot of it cannot pair a second phone.
		s.newCodeLocked()
		reply := map[string]any{"t": "paired", "token": device["token"], "id": id, "host": hostName(), "code": s.code}
		saveErr := s.saveDevicesLocked()
		s.mu.Unlock()
		p.send(reply)
		if saveErr != nil {
			s.emitWarn(fmt.Sprintf("could not save the paired phones: %v", saveErr))
		}
		s.emitDevices()
		return
	}

	if kind == "auto" {
		s.mu.Lock()
		device := s.addDeviceLocked(deviceMessageName(message["name"]))
		id := toString(device["id"])
		p.deviceID = id
		s.live[id] = p
		s.noteConnectionLocked(p, device, message)
		saveErr := s.saveDevicesLocked()
		s.mu.Unlock()
		p.send(map[string]any{"t": "paired", "token": device["token"], "id": id, "host": hostName()})
		if saveErr != nil {
			s.emitWarn(fmt.Sprintf("could not save the paired phones: %v", saveErr))
		}
		s.emitDevices()
		return
	}

	if kind == "hello" {
		token := toString(message["token"])
		s.mu.Lock()
		device := s.findDeviceByTokenLocked(token)
		if device == nil {
			s.mu.Unlock()
			p.send(map[string]any{"t": "expired"})
			return
		}
		id := toString(device["id"])
		p.deviceID = id
		s.live[id] = p
		s.noteConnectionLocked(p, device, message)
		saveErr := s.saveDevicesLocked()
		s.mu.Unlock()
		p.send(map[string]any{"t": "welcome", "id": id, "host": hostName()})
		if saveErr != nil {
			s.emitWarn(fmt.Sprintf("could not save the paired phones: %v", saveErr))
		}
		s.emitDevices()
		return
	}

	s.mu.Lock()
	device := s.peerDeviceLocked(p)
	if device == nil {
		s.mu.Unlock()
		p.send(map[string]any{"t": "denied", "reason": "Pair with the computer first."})
		return
	}
	deviceID := toString(device["id"])
	deviceName := toString(device["name"])
	s.mu.Unlock()

	switch kind {
	case "call":
		callID := toString(message["id"])
		method := toString(message["method"])
		s.mu.Lock()
		fn := s.api[method]
		s.mu.Unlock()
		if fn == nil {
			switch method {
			case "link.state":
				fn = func(...any) any { return s.State() }
			case "library.shelves":
				// The shell replaces these with the launcher's own shelves. Until it
				// does (or when the server runs on its own), they answer empty instead
				// of leaving the phone without an answer.
				fn = func(...any) any { return []any{} }
			case "library.tiles":
				fn = func(...any) any {
					return map[string]any{"groups": []any{}, "tiles": []any{}, "group": ""}
				}
			case "library.launch":
				fn = func(...any) any {
					return map[string]any{"ok": false, "error": "That shelf is not offered."}
				}
			}
		}
		if fn == nil {
			p.send(map[string]any{"t": "result", "id": callID, "ok": false, "error": "That request is not offered."})
			return
		}
		args, _ := message["args"].([]any)
		if args == nil {
			args = []any{}
		}
		go func() {
			defer func() {
				if recovered := recover(); recovered != nil {
					p.send(map[string]any{"t": "result", "id": callID, "ok": false, "error": fmt.Sprintf("%v", recovered)})
				}
			}()
			value := fn(args...)
			p.send(map[string]any{"t": "result", "id": callID, "ok": true, "value": value})
		}()

	case "move":
		dx := clamp(message["dx"], -400, 400)
		dy := clamp(message["dy"], -400, 400)
		if dx != 0 || dy != 0 {
			s.inject("move", map[string]any{"dx": dx, "dy": dy})
		}

	case "mouse":
		button := toString(message["button"])
		if button == "" {
			button = "left"
		}
		if button != "left" && button != "right" {
			return
		}
		down := truthy(message["down"])
		s.mu.Lock()
		if down {
			p.held[button] = true
		} else {
			delete(p.held, button)
		}
		s.mu.Unlock()
		s.inject("mouse", map[string]any{"button": button, "down": down})

	case "click":
		button := toString(message["button"])
		if button == "" {
			button = "left"
		}
		if button != "left" && button != "right" {
			return
		}
		s.inject("click", map[string]any{"button": button})

	case "wheel":
		amount := clamp(message["amount"], -1800, 1800)
		if amount != 0 {
			s.inject("wheel", map[string]any{"amount": amount})
		}

	case "type":
		text := sliceRunes(toString(message["text"]), 4000)
		if text != "" {
			s.inject("type", map[string]any{"text": text})
		}

	case "key":
		if vk := vkOf(message["key"]); vk != 0 {
			s.inject("key", map[string]any{"vk": vk})
		}

	case "combo":
		vk := vkOf(message["key"])
		modifiers := make([]int, 0)
		if list, ok := message["modifiers"].([]any); ok {
			for _, item := range list {
				if modifier := vkOf(item); modifier != 0 {
					modifiers = append(modifiers, modifier)
				}
			}
		}
		if vk != 0 {
			s.inject("combo", map[string]any{"vk": vk, "modifiers": modifiers})
		}

	case "ping":
		if s.OnPing != nil {
			s.OnPing(map[string]any{"name": deviceName})
		}

	case "clip":
		text := sliceRunes(toString(message["text"]), maxText)
		if text == "" {
			return
		}
		if s.ClipboardWrite != nil {
			s.ClipboardWrite(text)
		}
		if s.OnClipboard != nil {
			s.OnClipboard(map[string]any{
				"device": map[string]any{"name": deviceName},
				"text":   text,
			})
		}

	case "clip-get":
		text := ""
		if s.ClipboardRead != nil {
			text = s.ClipboardRead()
		}
		p.send(map[string]any{"t": "clip", "text": sliceRunes(text, maxText)})

	case "notify":
		title := deviceName
		if value, ok := message["title"]; ok && truthy(value) {
			title = toString(value)
		}
		title = sliceRunes(title, 64)
		text := sliceRunes(toString(message["text"]), 200)
		s.mu.Lock()
		if current, _ := s.findDeviceLocked(deviceID); current != nil {
			current["lastNotify"] = isoNow()
		}
		saveErr := s.saveDevicesLocked()
		s.mu.Unlock()
		if saveErr != nil {
			s.emitWarn(fmt.Sprintf("could not save the paired phones: %v", saveErr))
		}
		if s.OnNotify != nil {
			s.OnNotify(map[string]any{
				"title":  title,
				"text":   text,
				"device": map[string]any{"id": deviceID, "name": deviceName},
			})
		}

	case "forget":
		s.mu.Lock()
		id := p.deviceID
		saveErr := error(nil)
		if id != "" {
			remaining := make([]map[string]any, 0, len(s.devices))
			for _, item := range s.devices {
				if toString(item["id"]) != id {
					remaining = append(remaining, item)
				}
			}
			s.devices = remaining
			if s.live[id] == p {
				delete(s.live, id)
			}
			p.deviceID = ""
			saveErr = s.saveDevicesLocked()
		}
		s.mu.Unlock()
		p.send(map[string]any{"t": "expired"})
		s.releaseHeld(p)
		if saveErr != nil {
			s.emitWarn(fmt.Sprintf("could not save the paired phones: %v", saveErr))
		}
		s.emitDevices()
	}
}

func (s *Service) peerDeviceLocked(p *peer) map[string]any {
	if p.deviceID == "" {
		return nil
	}
	device, index := s.findDeviceLocked(p.deviceID)
	if index < 0 {
		return nil
	}
	return device
}

// dropPeer forgets a phone connection and releases any mouse button it held.
func (s *Service) dropPeer(p *peer) {
	p.closeOnce.Do(func() {
		if p.conn != nil {
			_ = p.conn.Close()
		}
		s.mu.Lock()
		delete(s.peers, p)
		changed := false
		if p.deviceID != "" && s.live[p.deviceID] == p {
			delete(s.live, p.deviceID)
			changed = true
		}
		s.mu.Unlock()
		s.releaseHeld(p)
		if changed {
			s.emitDevices()
		}
	})
}

func (s *Service) releaseHeld(p *peer) {
	s.mu.Lock()
	toRelease := make([]string, 0, len(p.held))
	for button := range p.held {
		heldElsewhere := false
		for other := range s.peers {
			if other != p && other.held[button] {
				heldElsewhere = true
				break
			}
		}
		if !heldElsewhere {
			toRelease = append(toRelease, button)
		}
	}
	p.held = make(map[string]bool)
	s.mu.Unlock()
	for _, button := range toRelease {
		s.inject("mouse", map[string]any{"button": button, "down": false})
	}
}

func (s *Service) inject(kind string, data map[string]any) {
	if s.Inject == nil {
		return
	}
	if err := s.Inject(kind, data); err != nil {
		s.mu.Lock()
		first := !s.inputFailed
		s.inputFailed = true
		s.mu.Unlock()
		if first {
			s.emitWarn("could not send input: " + err.Error())
		}
	}
}

var virtualKeys = map[string]int{
	"backspace":  0x08,
	"tab":        0x09,
	"enter":      0x0d,
	"shift":      0x10,
	"ctrl":       0x11,
	"alt":        0x12,
	"escape":     0x1b,
	"space":      0x20,
	"pageup":     0x21,
	"pagedown":   0x22,
	"end":        0x23,
	"home":       0x24,
	"arrowleft":  0x25,
	"left":       0x25,
	"arrowup":    0x26,
	"up":         0x26,
	"arrowright": 0x27,
	"right":      0x27,
	"arrowdown":  0x28,
	"down":       0x28,
	"delete":     0x2e,
	"win":        0x5b,
	"menu":       0x5d,
	"nexttrack":  0xb0,
	"prevtrack":  0xb1,
	"stop":       0xb2,
	"playpause":  0xb3,
}

func vkOf(value any) int {
	key := strings.ToLower(toString(value))
	if code, ok := virtualKeys[key]; ok {
		return code
	}
	runes := []rune(key)
	if len(runes) == 1 {
		r := runes[0]
		if (r >= 'a' && r <= 'z') || (r >= '0' && r <= '9') {
			return int(unicode.ToUpper(r))
		}
	}
	return 0
}
