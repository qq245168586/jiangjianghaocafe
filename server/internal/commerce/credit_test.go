package commerce

import "testing"

func TestNormalizeCreditCode(t *testing.T) {
	for _, tc := range []struct{ input, want string }{
		{" ９１３３０１０６\nma0yu0001ｌ", "91330106MA0YU0001L"},
		{"92330105MA0YU00026", "92330105MA0YU00026"},
		{"91330106MA0YU0001X", ""},
		{"91330106MA0YU0001", ""},
		{"91330106MA0YU000IL", ""},
		{"91330106MA0YU0001L0", ""},
		{"", ""},
	} {
		got, ok := NormalizeCreditCode(tc.input)
		if got != tc.want || ok != (tc.want != "") {
			t.Errorf("input %q: got %q, %t; want %q", tc.input, got, ok, tc.want)
		}
	}
}
