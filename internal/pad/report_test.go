package pad

import (
	"hash/crc32"
	"reflect"
	"strings"
	"testing"
)

func TestToReportButtonsAxesAndGuideSkipped(t *testing.T) {
	var sample Sample
	sample.Buttons[ButtonSouth] = 1
	sample.Buttons[ButtonGuide] = 1
	sample.Buttons[ButtonStart] = 1
	sample.Buttons[ButtonUp] = 1
	sample.Buttons[ButtonR1] = 1
	sample.Axes[AxisLeftX] = 32767
	sample.Axes[AxisLeftY] = -32768
	sample.Axes[AxisRightX] = -32768
	sample.Axes[AxisRightY] = 12345
	sample.Axes[AxisLeftTrigger] = 32767
	sample.Axes[AxisRightTrigger] = 0
	report := ToReport(sample)
	wantButtons := uint16(0x1000 | 0x0010 | 0x0001 | 0x0200)
	if report.WButtons != wantButtons {
		t.Fatalf("WButtons = %#x, want %#x", report.WButtons, wantButtons)
	}
	if report.WButtons&0x0400 != 0 {
		t.Fatal("Guide must never be sent to the virtual pad")
	}
	if report.BLeftTrigger != 255 || report.BRightTrigger != 0 {
		t.Fatalf("triggers = %d/%d", report.BLeftTrigger, report.BRightTrigger)
	}
	if report.SThumbLX != 32767 || report.SThumbLY != 32767 {
		t.Fatalf("left stick = %d/%d", report.SThumbLX, report.SThumbLY)
	}
	if report.SThumbRX != -32768 || report.SThumbRY != -12345 {
		t.Fatalf("right stick = %d/%d", report.SThumbRX, report.SThumbRY)
	}
	if !SameReport(report, report) {
		t.Fatal("SameReport must agree with itself")
	}
	other := report
	other.WButtons ^= 1
	if SameReport(report, other) {
		t.Fatal("SameReport missed a changed button")
	}
}

func TestPhoneReportButtonsSticksAndTriggers(t *testing.T) {
	report := PhoneReport(map[string]any{
		"buttons":      []any{"a", "B", "start", "guide", "unknown", 7},
		"leftX":        2.0,
		"leftY":        -1.0,
		"rightX":       -2.0,
		"rightY":       0.5,
		"leftTrigger":  1.0,
		"rightTrigger": 0.5,
	})
	if report.WButtons != 0x1000|0x2000|0x0010 {
		t.Fatalf("WButtons = %#x", report.WButtons)
	}
	if report.SThumbLX != 32767 || report.SThumbLY != 32767 {
		t.Fatalf("left stick = %d/%d", report.SThumbLX, report.SThumbLY)
	}
	if report.SThumbRX != -32768 {
		t.Fatalf("SThumbRX = %d", report.SThumbRX)
	}
	if report.BLeftTrigger != 255 || report.BRightTrigger != 128 {
		t.Fatalf("triggers = %d/%d", report.BLeftTrigger, report.BRightTrigger)
	}
	stringsList := PhoneReport(map[string]any{"buttons": []string{"y", "BACK"}})
	if stringsList.WButtons != 0x8000|0x0020 {
		t.Fatalf("string button list = %#x", stringsList.WButtons)
	}
	empty := PhoneReport(nil)
	if !SameReport(empty, Report{}) {
		t.Fatalf("nil state = %#v, want zero report", empty)
	}
}

func TestControllerKeyAndLabels(t *testing.T) {
	key := ControllerKey(0x054c, 0x0ce6, "abc", "DualSense", 2)
	if key != "054c:0ce6:abc" {
		t.Fatalf("key = %q", key)
	}
	if got := ControllerKey(0x054c, 0x0ce6, "", "DualSense", 2); got != "054c:0ce6:DualSense" {
		t.Fatalf("name key = %q", got)
	}
	if got := ControllerKey(0x054c, 0x0ce6, "", "", 2); got != "054c:0ce6:type-2" {
		t.Fatalf("type key = %q", got)
	}
	long := strings.Repeat("x", 200)
	if got := ControllerKey(1, 2, long, "", 0); len([]rune(strings.TrimPrefix(got, "0001:0002:"))) != 160 {
		t.Fatalf("serial was not cut to 160 runes: %d", len(got))
	}
	for _, padType := range []int{7, 8, 9, 10} {
		if !UsesNintendoLabels(padType, "") {
			t.Fatalf("pad type %d should use Nintendo labels", padType)
		}
	}
	if UsesNintendoLabels(11, "Xbox Controller") {
		t.Fatal("Xbox controller should not use Nintendo labels")
	}
	for _, name := range []string{"Nintendo Switch Pro Controller", "Nintendo Switch 2 Pro Controller", "Nintendo Switch Joy-Con L", "Nintendo Switch Joy-Con (R)", "Nintendo Switch Combined Joy-Cons"} {
		if !UsesNintendoLabels(0, name) {
			t.Fatalf("%q should use Nintendo labels", name)
		}
	}
	if UsesNintendoLabels(0, "DualSense Wireless Controller") {
		t.Fatal("DualSense should not use Nintendo labels")
	}
}

func TestRGBOf(t *testing.T) {
	got, ok := RGBOf(" #FF8001 ")
	if !ok || got != [3]byte{255, 128, 1} {
		t.Fatalf("RGBOf = %v %v", got, ok)
	}
	for _, bad := range []string{"", "#fff", "#gggggg", "ff0000"} {
		if _, ok := RGBOf(bad); ok {
			t.Fatalf("RGBOf(%q) should fail", bad)
		}
	}
}

func TestCleanTriggersLegacyAndNested(t *testing.T) {
	legacy := CleanTriggers(map[string]any{"mode": "rigid", "strength": 150})
	wantLegacy := Triggers{
		Left:  TriggerSide{Mode: "rigid", Strength: 100},
		Right: TriggerSide{Mode: "rigid", Strength: 100},
	}
	if !reflect.DeepEqual(legacy, wantLegacy) {
		t.Fatalf("legacy = %#v", legacy)
	}
	nested := CleanTriggers(map[string]any{
		"left":  map[string]any{"mode": "pulse", "strength": 30.4},
		"right": map[string]any{"mode": "bogus", "strength": -5},
	})
	if nested.Left != (TriggerSide{Mode: "pulse", Strength: 30}) {
		t.Fatalf("left = %#v", nested.Left)
	}
	if nested.Right != (TriggerSide{Mode: "off", Strength: 0}) {
		t.Fatalf("right = %#v", nested.Right)
	}
	if CleanTriggers(nil) != DefaultTriggers {
		t.Fatalf("nil = %#v", CleanTriggers(nil))
	}
}

func TestTriggerEffectModes(t *testing.T) {
	off := TriggerEffect("off", 100)
	if off[0] != triggerOff || off[1] != 0 {
		t.Fatalf("off = %v", off)
	}
	zero := TriggerEffect("rigid", 0)
	if zero[0] != triggerOff {
		t.Fatalf("zero strength = %v", zero)
	}
	rigid := TriggerEffect("rigid", 100)
	if rigid[0] != triggerFeedback || rigid[1] != 0 || rigid[2] != 255 {
		t.Fatalf("rigid = %v", rigid)
	}
	pulse := TriggerEffect("pulse", 100)
	if pulse[0] != triggerVibration || pulse[1] != 30 || pulse[2] != 63 || pulse[3] != 0 {
		t.Fatalf("pulse = %v", pulse)
	}
	full := TriggerEffect("fullClick", 100)
	if full[0] != triggerWeapon || full[1] != 0x94 || full[2] != 0xb4 || full[3] != 255 {
		t.Fatalf("fullClick 100 = %v", full)
	}
	half := TriggerEffect("fullClick", 50)
	if half[0] != triggerWeapon || half[1] != 74 || half[2] != 127 || half[3] != 128 {
		t.Fatalf("fullClick 50 = %v", half)
	}
	unknown := TriggerEffect("nonsense", 80)
	if unknown[0] != triggerOff {
		t.Fatalf("unknown mode = %v", unknown)
	}
}

func TestBuildDualsenseReportUSBAndBluetooth(t *testing.T) {
	leds := Leds{Colour: "#ff8000", Pattern: 0x0a}
	triggers := Triggers{
		Left:  TriggerSide{Mode: "rigid", Strength: 100},
		Right: TriggerSide{Mode: "pulse", Strength: 100},
	}
	pulseEffect := TriggerEffect("pulse", 100)
	rigidEffect := TriggerEffect("rigid", 100)
	usb := BuildDualsenseReport(false, leds, &triggers, "both", 3)
	if len(usb) != 48 || usb[0] != 0x02 {
		t.Fatalf("USB header = % x", usb[:4])
	}
	if usb[1] != dsTriggerRight|dsTriggerLeft || usb[2] != dsFlagDots|dsFlagLightbar {
		t.Fatalf("USB common flags = %#x %#x", usb[1], usb[2])
	}
	if !reflect.DeepEqual(usb[11:22], pulseEffect[:]) {
		t.Fatalf("USB right trigger = % x", usb[11:22])
	}
	if !reflect.DeepEqual(usb[22:33], rigidEffect[:]) {
		t.Fatalf("USB left trigger = % x", usb[22:33])
	}
	if usb[44] != 0x0a|0x20 {
		t.Fatalf("USB dots = %#x", usb[44])
	}
	if !reflect.DeepEqual(usb[45:48], []byte{0xff, 0x80, 0x00}) {
		t.Fatalf("USB rgb = % x", usb[45:48])
	}

	// Lights-only reports keep the trigger validity bits clear.
	dots := BuildDualsenseReport(false, leds, nil, "dots", 0)
	if dots[1] != 0 || dots[2] != dsFlagDots || dots[44] != 0x2a {
		t.Fatalf("dots-only flags = %#x %#x dots=%#x", dots[1], dots[2], dots[44])
	}
	if !reflect.DeepEqual(dots[45:48], []byte{0, 0, 0}) {
		t.Fatalf("dots-only should not carry RGB: % x", dots[45:48])
	}
	colour := BuildDualsenseReport(false, leds, nil, "colour", 0)
	if colour[2] != dsFlagLightbar || colour[44] != 0 || colour[45] != 0xff {
		t.Fatalf("colour-only flags = %#x %#x rgb=% x", colour[2], colour[44], colour[45:48])
	}
	release := BuildDualsenseReport(false, leds, nil, "release", 0)
	if release[2] != dsFlagRelease || release[44] != 0 || release[45] != 0 {
		t.Fatalf("release flags = %#x %#x", release[2], release[44])
	}

	bt := BuildDualsenseReport(true, leds, &triggers, "both", 0x1b)
	if len(bt) != 78 || bt[0] != 0x31 || bt[1] != 0xb0 || bt[2] != 0x10 {
		t.Fatalf("BT header = % x", bt[:4])
	}
	if bt[3] != dsTriggerRight|dsTriggerLeft || bt[4] != dsFlagDots|dsFlagLightbar {
		t.Fatalf("BT common flags = %#x %#x", bt[3], bt[4])
	}
	if !reflect.DeepEqual(bt[13:24], pulseEffect[:]) {
		t.Fatalf("BT right trigger = % x", bt[13:24])
	}
	if !reflect.DeepEqual(bt[24:35], rigidEffect[:]) {
		t.Fatalf("BT left trigger = % x", bt[24:35])
	}
	if bt[46] != 0x2a || !reflect.DeepEqual(bt[47:50], []byte{0xff, 0x80, 0x00}) {
		t.Fatalf("BT lights = % x", bt[46:50])
	}
	// The Bluetooth CRC is the standard reflected CRC-32 after Sony's seed byte.
	wantCRC := crc32.ChecksumIEEE(append([]byte{dsBTCRCSeed}, bt[:74]...))
	gotCRC := uint32(bt[74]) | uint32(bt[75])<<8 | uint32(bt[76])<<16 | uint32(bt[77])<<24
	if gotCRC != wantCRC {
		t.Fatalf("BT CRC = %#x, want %#x", gotCRC, wantCRC)
	}
	seqNext := BuildDualsenseReport(true, leds, nil, "dots", 0x2f)
	if seqNext[1] != 0xf0 {
		t.Fatalf("BT sequence wrap = %#x", seqNext[1])
	}
	// A malformed colour still leaves a valid default blue lightbar.
	fallback := BuildDualsenseReport(false, Leds{Colour: "nope", Pattern: -1}, nil, "colour", 0)
	if !reflect.DeepEqual(fallback[45:48], []byte{0, 0, 255}) {
		t.Fatalf("fallback rgb = % x", fallback[45:48])
	}
}
