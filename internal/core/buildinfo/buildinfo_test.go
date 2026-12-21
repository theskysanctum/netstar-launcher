package buildinfo

import "testing"

func TestParse(t *testing.T) {
	tests := []struct {
		name string
		data string
		want Info
	}{
		{"release", `{"build":"build-42","commit":"abc123","number":42,"builtAt":"2026-12-19T00:00:00Z"}`, Info{Build: "build-42", Commit: "abc123", Number: 42, BuiltAt: "2026-12-19T00:00:00Z"}},
		{"development", `{"build":"dev","commit":"","number":99,"builtAt":"2026-12-01"}`, Info{Build: "dev", BuiltAt: "2026-12-01"}},
		{"empty", ``, Dev},
		{"broken", `{`, Dev},
		{"blank build", `{"build":"  ","number":2}`, Info{Build: "dev"}},
		{"negative", `{"build":"build-1","number":-4}`, Info{Build: "build-1"}},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			if got := Parse([]byte(tc.data)); got != tc.want {
				t.Fatalf("Parse(%q) = %+v, want %+v", tc.data, got, tc.want)
			}
		})
	}
}

func TestDescribe(t *testing.T) {
	if got := Dev.Describe(); got != "development build" {
		t.Fatalf("Dev.Describe() = %q", got)
	}
	if got := (Info{Build: "build-7"}).Describe(); got != "build build-7" {
		t.Fatalf("Describe() = %q", got)
	}
}
