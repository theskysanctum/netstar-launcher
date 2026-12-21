package pad

import (
	"fmt"
	"math"
	"regexp"
	"strings"
)

// Report is one XUSB report (the virtual Xbox 360 pad's state).
type Report struct {
	WButtons      uint16
	BLeftTrigger  uint8
	BRightTrigger uint8
	SThumbLX      int16
	SThumbLY      int16
	SThumbRX      int16
	SThumbRY      int16
}

// XUSB button bits in SDL button order. GUIDE is deliberately absent: the
// shell owns that key and never hands it to the virtual pad.
var buttonFlags = [ButtonCount]uint16{
	0x1000, 0x2000, 0x4000, 0x8000, 0x0020, 0x0400, 0x0010, 0x0040,
	0x0080, 0x0100, 0x0200, 0x0001, 0x0002, 0x0004, 0x0008,
}

// phoneButtons maps the phone's named buttons to SDL button indexes.
var phoneButtons = map[string]int{
	"a": 0, "b": 1, "x": 2, "y": 3, "back": 4, "start": 6,
	"ls": 7, "rs": 8, "lb": 9, "rb": 10,
	"up": 11, "down": 12, "left": 13, "right": 14,
}

func clampInt(value, min, max int) int {
	if value < min {
		return min
	}
	if value > max {
		return max
	}
	return value
}

// ToReport turns an SDL-shaped sample into an XUSB report. SDL counts stick
// Y down as positive and XInput counts it up as positive, so Y is flipped.
func ToReport(sample Sample) Report {
	var wButtons uint16
	for index := 0; index < ButtonCount; index++ {
		if index == GuideIndex {
			continue
		}
		if sample.Buttons[index] != 0 {
			wButtons |= buttonFlags[index]
		}
	}
	trigger := func(axis int16) uint8 {
		value := clampInt(int(math.Round((float64(axis)/32767)*255)), 0, 255)
		return uint8(value)
	}
	return Report{
		WButtons:      wButtons,
		BLeftTrigger:  trigger(sample.Axes[AxisLeftTrigger]),
		BRightTrigger: trigger(sample.Axes[AxisRightTrigger]),
		SThumbLX:      int16(clampInt(int(sample.Axes[AxisLeftX]), -32768, 32767)),
		SThumbLY:      int16(clampInt(-int(sample.Axes[AxisLeftY]), -32768, 32767)),
		SThumbRX:      int16(clampInt(int(sample.Axes[AxisRightX]), -32768, 32767)),
		SThumbRY:      int16(clampInt(-int(sample.Axes[AxisRightY]), -32768, 32767)),
	}
}

// SameReport reports whether two XUSB reports are equal.
func SameReport(a, b Report) bool { return a == b }

func floatValue(value any) (float64, bool) {
	switch number := value.(type) {
	case float64:
		if math.IsNaN(number) || math.IsInf(number, 0) {
			return 0, false
		}
		return number, true
	case float32:
		f := float64(number)
		if math.IsNaN(f) || math.IsInf(f, 0) {
			return 0, false
		}
		return f, true
	case int:
		return float64(number), true
	case int32:
		return float64(number), true
	case int64:
		return float64(number), true
	case uint:
		return float64(number), true
	case uint16:
		return float64(number), true
	case uint32:
		return float64(number), true
	case uint64:
		return float64(number), true
	}
	return 0, false
}

func intValue(value any) (int, bool) {
	if number, ok := floatValue(value); ok {
		return int(number), true
	}
	return 0, false
}

// PhoneReport turns one state object from the phone into an XUSB report. The
// phone counts stick Y down as positive, like SDL, so ToReport does the flip.
func PhoneReport(state map[string]any) Report {
	input := state
	if input == nil {
		input = map[string]any{}
	}
	var buttons [ButtonCount]int
	if wanted, ok := input["buttons"].([]any); ok {
		for _, item := range wanted {
			name, _ := item.(string)
			if index, known := phoneButtons[strings.ToLower(name)]; known {
				buttons[index] = 1
			}
		}
	} else if list, ok := input["buttons"].([]string); ok {
		for _, name := range list {
			if index, known := phoneButtons[strings.ToLower(name)]; known {
				buttons[index] = 1
			}
		}
	}
	stick := func(key string) int16 {
		value, _ := floatValue(input[key])
		return int16(clampInt(int(math.Round(value*32767)), -32768, 32767))
	}
	pull := func(key string) int16 {
		value, _ := floatValue(input[key])
		return int16(clampInt(int(math.Round(value*32767)), 0, 32767))
	}
	sample := Sample{
		Buttons: buttons,
		Axes: [AxisCount]int16{
			stick("leftX"), stick("leftY"), stick("rightX"), stick("rightY"),
			pull("leftTrigger"), pull("rightTrigger"),
		},
	}
	return ToReport(sample)
}

// ControllerKey builds the stable identity used to file a controller's saved
// light profile: vendor:product:serial (or model name, or type-N when no
// serial or name is reported).
func ControllerKey(vendor, product uint16, serial, name string, padType int) string {
	identity := serial
	if identity == "" {
		identity = name
	}
	if identity == "" {
		identity = fmt.Sprintf("type-%d", padType)
	}
	runes := []rune(identity)
	if len(runes) > 160 {
		identity = string(runes[:160])
	}
	return fmt.Sprintf("%04x:%04x:%s", vendor, product, identity)
}

var nintendoNamePattern = regexp.MustCompile(`(?i)nintendo switch (?:2 )?(?:pro controller|joy-?con|combined joy-?cons)`)

// UsesNintendoLabels reports whether the on-screen hints should use Nintendo's
// swapped face-button labels. SDL gamepad types 7-10 are Switch Pro, Joy-Con
// L/R and combined pair.
func UsesNintendoLabels(padType int, name string) bool {
	if padType >= 7 && padType <= 10 {
		return true
	}
	return nintendoNamePattern.MatchString(name)
}

var hexColourPattern = regexp.MustCompile(`^#[0-9a-f]{6}$`)

// RGBOf parses '#rrggbb' into three bytes.
func RGBOf(hex string) ([3]byte, bool) {
	colour := strings.ToLower(strings.TrimSpace(hex))
	if !hexColourPattern.MatchString(colour) {
		return [3]byte{}, false
	}
	var out [3]byte
	for i := 0; i < 3; i++ {
		var value uint8
		if _, err := fmt.Sscanf(colour[1+i*2:3+i*2], "%02x", &value); err != nil {
			return [3]byte{}, false
		}
		out[i] = value
	}
	return out, true
}

func ledsRGB(leds Leds) [3]byte {
	if rgb, ok := RGBOf(leds.Colour); ok {
		return rgb
	}
	rgb, _ := RGBOf(DefaultLeds.Colour)
	return rgb
}

var triggerModes = map[string]bool{"off": true, "rigid": true, "pulse": true, "fullClick": true}

func cleanTriggerSideMap(input map[string]any) TriggerSide {
	mode := "off"
	if input != nil {
		if value, ok := input["mode"].(string); ok && triggerModes[value] {
			mode = value
		}
	}
	strength := 60
	if input != nil {
		if value, ok := floatValue(input["strength"]); ok {
			strength = clampInt(int(math.Round(value)), 0, 100)
		}
	}
	return TriggerSide{Mode: mode, Strength: strength}
}

func triggerSideMap(side TriggerSide) map[string]any {
	return map[string]any{"mode": side.Mode, "strength": side.Strength}
}

// CleanTriggers cleans a trigger store value. A legacy single-side object
// (mode/strength at the top level) applies to both sides.
func CleanTriggers(input map[string]any) Triggers {
	legacy := map[string]any(nil)
	if input != nil {
		if _, hasMode := input["mode"]; hasMode {
			legacy = input
		}
		if _, hasStrength := input["strength"]; hasStrength {
			legacy = input
		}
	}
	side := func(name string) TriggerSide {
		var patch map[string]any
		if input != nil {
			if nested, ok := input[name].(map[string]any); ok {
				patch = nested
			}
		}
		if patch == nil {
			patch = legacy
		}
		return cleanTriggerSideMap(patch)
	}
	return Triggers{Left: side("left"), Right: side("right")}
}

func triggersToMap(t Triggers) map[string]any {
	return map[string]any{
		"left":  triggerSideMap(t.Left),
		"right": triggerSideMap(t.Right),
	}
}

const (
	dsReportID       = 0x02
	dsReportSize     = 48
	dsDotsOffset     = 43
	dsRGBOffset      = 44
	dsFlagLightbar   = 0x04
	dsFlagRelease    = 0x08
	dsFlagDots       = 0x10
	dsDotNoFade      = 0x20
	dsTriggerRight   = 0x04
	dsTriggerLeft    = 0x08
	dsTriggerROffset = 10
	dsTriggerLOffset = 21
	dsTriggerSize    = 11
	dsBTReportID     = 0x31
	dsBTReportSize   = 78
	dsBTTag          = 0x10
	dsBTCRCSeed      = 0xa2

	triggerOff       = 0x05
	triggerFeedback  = 0x01
	triggerWeapon    = 0x02
	triggerVibration = 0x06
)

// TriggerEffect builds the 11-byte DualSense trigger effect block.
func TriggerEffect(mode string, strength int) [dsTriggerSize]byte {
	var effect [dsTriggerSize]byte
	amount := float64(clampInt(strength, 0, 100))
	force := int(math.Round((amount / 100) * 255))
	if amount == 0 || mode == "off" {
		effect[0] = triggerOff
		return effect
	}
	switch mode {
	case "rigid":
		effect[0] = triggerFeedback
		effect[1] = 0
		effect[2] = byte(force)
	case "pulse":
		effect[0] = triggerVibration
		effect[1] = 30
		effect[2] = byte(math.Max(1, math.Round((amount/100)*63)))
		effect[3] = 0
	case "fullClick":
		start := int(math.Floor((0x94 * float64(force)) / 255))
		end := int(math.Floor(((0xb4 - float64(start)) * float64(force) / 255) + float64(start)))
		if end < start+1 {
			end = start + 1
		}
		effect[0] = triggerWeapon
		effect[1] = byte(start)
		effect[2] = byte(end)
		effect[3] = byte(force)
	default:
		effect[0] = triggerOff
	}
	return effect
}

var crc32Table [256]uint32

func init() {
	for index := 0; index < 256; index++ {
		value := uint32(index)
		for bit := 0; bit < 8; bit++ {
			if value&1 != 0 {
				value = 0xedb88320 ^ (value >> 1)
			} else {
				value >>= 1
			}
		}
		crc32Table[index] = value
	}
}

func crc32Update(crc uint32, data byte) uint32 {
	return crc32Table[(crc^uint32(data))&0xff] ^ (crc >> 8)
}

func addBluetoothCRC(report []byte) {
	crc := uint32(0xffffffff)
	crc = crc32Update(crc, dsBTCRCSeed)
	for index := 0; index < len(report)-4; index++ {
		crc = crc32Update(crc, report[index])
	}
	crc = ^crc
	end := len(report) - 4
	report[end] = byte(crc)
	report[end+1] = byte(crc >> 8)
	report[end+2] = byte(crc >> 16)
	report[end+3] = byte(crc >> 24)
}

// BuildDualsenseReport makes one USB (48-byte) or Bluetooth (78-byte) output
// report. triggers is nil for a lights-only report (trigger validity bits stay
// clear); lights is "both", "colour", "dots" or "release".
func BuildDualsenseReport(bluetooth bool, leds Leds, triggers *Triggers, lights string, seq int) []byte {
	applyTriggers := triggers != nil
	effectTriggers := DefaultTriggers
	if applyTriggers {
		effectTriggers = *triggers
	}
	rgb := ledsRGB(leds)
	pattern := DefaultLeds.Pattern
	if leds.Pattern >= 0 && leds.Pattern <= 0x1f {
		pattern = leds.Pattern
	}
	seq &= 0x0f

	size := dsReportSize
	common := 1
	if bluetooth {
		size = dsBTReportSize
		common = 3
	}
	report := make([]byte, size)
	if bluetooth {
		report[0] = dsBTReportID
		report[1] = byte(seq << 4)
		report[2] = dsBTTag
	} else {
		report[0] = dsReportID
	}
	if applyTriggers {
		report[common] = dsTriggerRight | dsTriggerLeft
		right := TriggerEffect(effectTriggers.Right.Mode, effectTriggers.Right.Strength)
		left := TriggerEffect(effectTriggers.Left.Mode, effectTriggers.Left.Strength)
		copy(report[common+dsTriggerROffset:common+dsTriggerROffset+dsTriggerSize], right[:])
		copy(report[common+dsTriggerLOffset:common+dsTriggerLOffset+dsTriggerSize], left[:])
	}
	if lights != "colour" && lights != "dots" && lights != "release" {
		lights = "both"
	}
	if lights != "dots" && lights != "release" {
		report[common+1] |= dsFlagLightbar
		report[common+dsRGBOffset] = rgb[0]
		report[common+dsRGBOffset+1] = rgb[1]
		report[common+dsRGBOffset+2] = rgb[2]
	}
	if lights != "colour" && lights != "release" {
		report[common+1] |= dsFlagDots
		report[common+dsDotsOffset] = byte(pattern | dsDotNoFade)
	}
	if lights == "release" {
		report[common+1] |= dsFlagRelease
	}
	if bluetooth {
		addBluetoothCRC(report)
	}
	return report
}
