package commerce

import (
	_ "embed"
	"encoding/json"
)

//go:embed client_fixtures.json
var rawClientFixtures []byte

type clientFixtureData struct {
	SalesCodes map[string]string `json:"salesCodes"`
	Regions    []struct {
		Province string `json:"province"`
		City     string `json:"city"`
		District string `json:"district"`
	} `json:"regions"`
	OCRSamples map[string]LicenseData `json:"ocrSamples"`
}

// Embedded synthetic values are read once. No user input or identifiers are
// sent to an external service.
var clientFixtures = func() clientFixtureData {
	var fixtures clientFixtureData
	if err := json.Unmarshal(rawClientFixtures, &fixtures); err != nil {
		panic(err)
	}
	return fixtures
}()
