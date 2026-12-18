package commerce

import (
	"slices"
	"time"
)

// Report dates are inclusive calendar days in Beijing. The exclusive end
// converts midnight edges once and never drops sub-second transactions.
const (
	maxReportYears  = 11
	reportUTCOffset = 8 * 60 * 60
	reportLimit     = (1 << 53) - 1
)

var salesZone = time.FixedZone("UTC+8", reportUTCOffset)

type Report struct {
	SalesID    string `json:"salesId,omitempty"`
	SalesName  string `json:"salesName,omitempty"`
	NetFen     int64  `json:"netFen"`
	PaidOrders int    `json:"paidOrders"`
	Buyers     int    `json:"buyers"`
	AverageFen int64  `json:"averageFen,omitempty"`
	NetGrams   int64  `json:"netGrams"`
	Placed     int    `json:"placed"`
}
type salesPeriod struct {
	start, end time.Time
	salesID    string
}

func (st *state) scopedPeriod(actor User, from, to, salesID string) (salesPeriod, error) {
	if !actor.Role.IsSeller() {
		return salesPeriod{}, Forbidden
	}
	if actor.Role == Sales {
		if salesID != "" && salesID != actor.ID {
			return salesPeriod{}, Forbidden
		}
		salesID = actor.ID
	}
	start, err := time.ParseInLocation(time.DateOnly, from, salesZone)
	if err != nil {
		return salesPeriod{}, InvalidInput
	}
	finish, err := time.ParseInLocation(time.DateOnly, to, salesZone)
	if err != nil || finish.Before(start) || !finish.Before(start.AddDate(maxReportYears, 0, 0)) {
		return salesPeriod{}, InvalidInput
	}
	if salesID != "" && !st.Users[salesID].Role.IsSeller() {
		return salesPeriod{}, NotFound
	}
	return salesPeriod{start: start, end: finish.AddDate(0, 0, 1), salesID: salesID}, nil
}
func (p salesPeriod) matches(t time.Time) bool {
	return !t.IsZero() && !t.Before(p.start) && t.Before(p.end)
}
func (p salesPeriod) includes(salesID string) bool { return p.salesID == "" || salesID == p.salesID }

// Never derive historical revenue from today's product price or a current
// customer assignment. A delivery charge is not part of product revenue.
func orderGoods(o Order) (fen, grams int64) {
	for _, line := range o.Items {
		fen += int64(line.Quantity) * line.PriceFen
		grams += int64(line.Quantity) * int64(line.WeightGrams)
	}
	return fen, grams
}
func (s *Service) Reports(actor User, from, to, salesID string) ([]Report, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	period, err := s.data.scopedPeriod(actor, from, to, salesID)
	if err != nil {
		return nil, err
	}
	return s.data.salesRows(period)
}

type aggregate struct {
	report    Report
	collected int64
	customers map[string]struct{}
}

func (st *state) salesRows(period salesPeriod) ([]Report, error) {
	ledger := map[string]*aggregate{}
	for _, u := range st.Users {
		if u.Role.IsSeller() && period.includes(u.ID) {
			ledger[u.ID] = &aggregate{report: Report{SalesID: u.ID, SalesName: u.Name}, customers: map[string]struct{}{}}
		}
	}
	for _, row := range st.Orders {
		order := row.Order
		a := ledger[order.SalesID]
		if a == nil {
			continue
		}
		if period.matches(order.CreatedAt) {
			a.report.Placed++
		}
		if !period.matches(row.PaidAt) {
			continue
		}
		amount, grams := orderGoods(order)
		if amount > reportLimit-a.collected || grams > reportLimit-a.report.NetGrams {
			return nil, InvalidInput
		}
		a.collected += amount
		a.report.NetFen += amount
		a.report.NetGrams += grams
		a.report.PaidOrders++
		a.customers[order.CustomerID] = struct{}{}
	}
	for _, refund := range st.Fulfillment.Refunds {
		if !period.matches(refund.SuccessAt) {
			continue
		}
		a := ledger[st.Orders[refund.OrderID].Order.SalesID]
		if a == nil {
			continue
		}
		goods := refund.AmountFen - refund.FreightFen
		if goods < 0 || goods > reportLimit+a.report.NetFen || refund.Grams > reportLimit+a.report.NetGrams {
			return nil, InvalidInput
		}
		a.report.NetFen -= goods
		a.report.NetGrams -= refund.Grams
	}
	ids := make([]string, 0, len(ledger))
	for id := range ledger {
		ids = append(ids, id)
	}
	slices.Sort(ids)
	rows := make([]Report, 0, len(ids))
	for _, id := range ids {
		a := ledger[id]
		a.report.Buyers = len(a.customers)
		if n := int64(a.report.PaidOrders); n > 0 {
			a.report.AverageFen = (a.collected + n/2) / n
		}
		rows = append(rows, a.report)
	}
	return rows, nil
}
