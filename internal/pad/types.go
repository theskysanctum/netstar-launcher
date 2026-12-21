// Package pad holds the controller layer ported from electron/gamepad.js,
// electron/pointer.js, electron/pad-guard.js, electron/pad-feed.js,
// electron/leds.js and electron/triggers.js: SDL3 reading, the ownership state
// machine, the loopback feed, saved settings and the desktop pointer mapping.
//
// The same SDL button and axis order as electron/gamepad.js is used here so
// tests and reports match the JavaScript implementation.
package pad

// SDL3 gamepad button indexes, as electron/gamepad.js reads them.
const (
	ButtonSouth    = 0 // Xbox A, DualSense Cross
	ButtonEast     = 1 // Xbox B, DualSense Circle
	ButtonWest     = 2 // Xbox X, DualSense Square
	ButtonNorth    = 3 // Xbox Y, DualSense Triangle
	ButtonBack     = 4
	ButtonGuide    = 5
	ButtonStart    = 6
	ButtonL3       = 7
	ButtonR3       = 8
	ButtonL1       = 9
	ButtonR1       = 10
	ButtonUp       = 11
	ButtonDown     = 12
	ButtonLeft     = 13
	ButtonRight    = 14
	ButtonCount    = 15
	ButtonTouchpad = 20
)

// SDL3 gamepad axis indexes.
const (
	AxisLeftX        = 0
	AxisLeftY        = 1
	AxisRightX       = 2
	AxisRightY       = 3
	AxisLeftTrigger  = 4
	AxisRightTrigger = 5
	AxisCount        = 6
)

const (
	GuideIndex = ButtonGuide
)

// Touchpad is the first touchpad's finger and click state.
type Touchpad struct {
	Down     bool    `json:"down"`
	X        float32 `json:"x"`
	Y        float32 `json:"y"`
	Pressure float32 `json:"pressure"`
	Click    bool    `json:"click"`
}

// Sample is one controller reading. The touchpad is nil when the pad has none.
type Sample struct {
	Name     string           `json:"name,omitempty"`
	Wired    bool             `json:"wired,omitempty"`
	Nintendo bool             `json:"nintendo,omitempty"`
	Buttons  [ButtonCount]int `json:"buttons"`
	Axes     [AxisCount]int16 `json:"axes"`
	Touchpad *Touchpad        `json:"touchpad"`
}

// Button reports whether a button index is held.
func (s *Sample) Button(index int) bool {
	if s == nil || index < 0 || index >= ButtonCount {
		return false
	}
	return s.Buttons[index] != 0
}

// ControllerStatus is the controller() payload the launcher page reads.
type ControllerStatus struct {
	Running    bool   `json:"running"`
	Pad        bool   `json:"pad"`
	Suspended  bool   `json:"suspended"`
	Controller string `json:"controller"`
	Key        string `json:"key"`
	GUID       string `json:"guid"`
	Transport  string `json:"transport"`
	Nintendo   bool   `json:"nintendo"`
	Connected  bool   `json:"connected"`
	Attached   bool   `json:"attached"`
	Phone      bool   `json:"phone"`
	Failure    string `json:"failure"`
}

// Battery is one controller's charge reading, as controllerBattery() returns.
type Battery struct {
	Name    string `json:"name"`
	Percent *int   `json:"percent"`
	State   string `json:"state"`
}

// Leds is the lightbar colour and five-bit player dot pattern.
type Leds struct {
	Colour  string `json:"colour"`
	Pattern int    `json:"pattern"`
}

// TriggerSide is one trigger motor preset.
type TriggerSide struct {
	Mode     string `json:"mode"`
	Strength int    `json:"strength"`
}

// Triggers holds both trigger motor presets.
type Triggers struct {
	Left  TriggerSide `json:"left"`
	Right TriggerSide `json:"right"`
}

var (
	// DefaultLeds is the console look: blue bar, centre dot.
	DefaultLeds = Leds{Colour: "#0000ff", Pattern: 0x04}
	// DefaultTriggers leaves both trigger motors off.
	DefaultTriggers = Triggers{
		Left:  TriggerSide{Mode: "off", Strength: 60},
		Right: TriggerSide{Mode: "off", Strength: 60},
	}
	// DefaultPointer is the stock pointer mapping feel.
	DefaultPointer = PointerSettings{
		Enabled: true, Speed: 18, Deadzone: 0.15, Curve: 1.3, Scroll: 6, Spin: 0.22,
	}
)
