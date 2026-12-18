package commerce

import (
	"slices"
	"strings"
	"time"
)

const (
	settingsAction     = "settings.update"
	settingsID         = "delivery"
	settingsSaved      = "SAVED"
	demoServicePhone   = "0571-00001001"
	demoReturnAddress  = "Demo warehouse 1"
	maxFreightFen      = 1_000_000
	maxShippingRegions = 100
	maxRegionLabel     = 60
	quoteLifetime      = 10 * time.Minute
)

type Settings struct {
	ServicePhone   string   `json:"servicePhone"`
	ReturnAddress  string   `json:"returnAddress"`
	BaseFreightFen int64    `json:"baseFreightFen"`
	Regions        []string `json:"regions"`
	Version        int      `json:"version"`
}
type VerifyQuote struct {
	CustomerVersion int           `json:"customerVersion"`
	StoreID         string        `json:"storeId"`
	Items           []LineRequest `json:"items"`
}
type Quote struct {
	ID         string    `json:"id"`
	ExpiresAt  time.Time `json:"expiresAt"`
	SalesName  string    `json:"salesName"`
	Items      []Line    `json:"items"`
	GoodsFen   int64     `json:"goodsFen"`
	FreightFen int64     `json:"freightFen"`
	TotalFen   int64     `json:"totalFen"`
}

func (st *state) settings() Settings {
	cfg := st.Catalog.Settings
	if cfg.Version == 0 {
		return Settings{ServicePhone: demoServicePhone, ReturnAddress: demoReturnAddress, Regions: []string{}, Version: initialVersion}
	}
	cfg.Regions = slices.Clone(cfg.Regions)
	return cfg
}
func (s *Service) Settings(actor User) (Settings, error) {
	if actor.Role != Admin {
		return Settings{}, Forbidden
	}
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.data.settings(), nil
}
func (s *Service) SaveSettings(actor User, cfg Settings) (Ack, error) {
	if actor.Role != Admin {
		return Ack{}, Forbidden
	}
	if cfg.Version < initialVersion || !phoneFormat.MatchString(cfg.ServicePhone) || !textWithin(strings.TrimSpace(cfg.ReturnAddress), minAddress, maxAddress) ||
		cfg.BaseFreightFen < 0 || cfg.BaseFreightFen > maxFreightFen || cfg.Regions == nil || len(cfg.Regions) > maxShippingRegions {
		return Ack{}, InvalidInput
	}
	regions := make([]string, 0, len(cfg.Regions))
	for _, region := range cfg.Regions {
		region = strings.TrimSpace(region)
		if !textWithin(region, 1, maxRegionLabel) || slices.Contains(regions, region) {
			return Ack{}, InvalidInput
		}
		regions = append(regions, region)
	}
	cfg.Regions = regions
	return commit(s, func(st *state) (Ack, error) {
		if cfg.Version != st.settings().Version {
			return Ack{}, InvalidStatus
		}
		cfg.Version++
		st.Catalog.Settings = cfg
		st.audit(actor, settingsAction, settingsID, s.now())
		return Ack{ID: settingsID, State: settingsSaved, Version: cfg.Version}, nil
	})
}
func (st *state) deliveryCharge(province string) (int64, error) {
	cfg := st.Catalog.Settings
	// Empty regions explicitly denotes unrestricted delivery within the demo.
	if len(cfg.Regions) > 0 && !slices.Contains(cfg.Regions, province) {
		return 0, InvalidStatus
	}
	return cfg.BaseFreightFen, nil
}
func (st *state) freight(customer Customer) (int64, error) {
	if len(st.Catalog.Settings.Regions) == 0 {
		return st.Catalog.Settings.BaseFreightFen, nil
	}
	store, ok := st.storeFor(customer.ID, "")
	if !ok {
		return 0, InvalidStatus
	}
	return st.deliveryCharge(store.Address.Province)
}
func (s *Service) Quote(actor User, in VerifyQuote) (Quote, error) {
	if actor.Role != Buyer {
		return Quote{}, Forbidden
	}
	if in.CustomerVersion < initialVersion || len(in.Items) == 0 || len(in.Items) > maxOrderLines || in.StoreID == "" {
		return Quote{}, InvalidInput
	}
	s.mu.RLock()
	defer s.mu.RUnlock()
	st := &s.data
	c, ok := st.Customers[st.Bindings[actor.ID]]
	if !ok {
		return Quote{}, Forbidden
	}
	if c.Version != in.CustomerVersion {
		return Quote{}, CustomerChanged
	}
	if _, ok := st.activeUser(c.SalesID); !ok {
		return Quote{}, InvalidStatus
	}
	store, ok := st.storeFor(c.ID, in.StoreID)
	if !ok {
		return Quote{}, NotFound
	}
	freight, err := st.deliveryCharge(store.Address.Province)
	if err != nil {
		return Quote{}, err
	}
	// Validate through the same pricing path, but reserve only on a private copy.
	scratch := state{Products: slices.Clone(st.Products), Catalog: st.Catalog}
	lines, err := scratch.reserve(in.Items)
	if err != nil {
		return Quote{}, err
	}
	goods, _ := orderGoods(Order{Items: lines})
	return Quote{ID: newID(), ExpiresAt: s.now().Add(quoteLifetime), SalesName: c.SalesName, Items: lines,
		GoodsFen: goods, FreightFen: freight, TotalFen: goods + freight}, nil
}
