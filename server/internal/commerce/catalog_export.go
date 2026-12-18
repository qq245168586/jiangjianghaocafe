package commerce

import (
	"bytes"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/csv"
	"slices"
	"strconv"
	"strings"
	"time"
)

const (
	SalesCSV       = string(Sales)
	InvoicesCSV    = "INVOICES"
	OrdersCSV      = "ORDERS"
	exportReady    = "READY"
	exportAction   = "export.create"
	linkAction     = "export.link"
	downloadAction = "export.download"
	linkLifetime   = time.Minute
	exportLifetime = 15 * time.Minute
	exportLimit    = 24
)

type ExportRequest struct {
	From    string `json:"from"`
	To      string `json:"to"`
	SalesID string `json:"salesId,omitempty"`
	Kind    string `json:"kind"`
}
type exportJob struct {
	Owner     string
	OwnerRole Role
	Epoch     int
	CreatedAt time.Time
	Data      []byte
}

// Only the job is persisted. Restarting rotates the key and revokes existing links.
var exportKey = func() (k [sha256.Size]byte) {
	if _, err := rand.Read(k[:]); err != nil {
		panic(err)
	}
	return k
}()

func exportSignature(text string) string {
	mac := hmac.New(sha256.New, exportKey[:])
	mac.Write([]byte(text))
	return base64.RawURLEncoding.EncodeToString(mac.Sum(nil))
}
func (job exportJob) expires() time.Time { return job.CreatedAt.Add(exportLifetime) }
func (job exportJob) accessible(st *state, actorID string, at time.Time) bool {
	u, ok := st.activeUser(actorID)
	return ok && job.Owner == actorID && u.Role == job.OwnerRole && u.Role.IsSeller() &&
		job.Epoch == st.epoch(actorID) && at.Before(job.expires())
}

// CSV quoting alone does not neutralize spreadsheet formulas.
func exportCell(v string) string {
	if value := strings.TrimSpace(v); value != "" && strings.ContainsAny(value[:1], "=+-@") {
		return "'" + v
	}
	return v
}
func decimal(v int64) string { return strconv.FormatInt(v, 10) }
func (st *state) salesCSV(period salesPeriod) ([][]string, error) {
	reports, err := st.salesRows(period)
	if err != nil {
		return nil, err
	}
	rows := [][]string{{"salesId", "salesName", "netFen", "paidOrders", "buyers", "averageFen", "netGrams", "placed"}}
	for _, r := range reports {
		average := ""
		if r.PaidOrders != 0 {
			average = decimal(r.AverageFen)
		}
		rows = append(rows, []string{exportCell(r.SalesID), exportCell(r.SalesName), decimal(r.NetFen), strconv.Itoa(r.PaidOrders),
			strconv.Itoa(r.Buyers), average, decimal(r.NetGrams), strconv.Itoa(r.Placed)})
	}
	return rows, nil
}
func (st *state) ordersCSV(period salesPeriod, invoices bool) [][]string {
	cols := []string{"orderId", "salesId", "createdAt", "totalFen", "status"}
	if invoices {
		cols = append(cols, "title", "taxId", "email", "number")
	}
	rows := [][]string{cols}
	ids := make([]string, 0, len(st.Orders))
	for id, row := range st.Orders {
		if period.includes(row.Order.SalesID) && period.matches(row.Order.CreatedAt) {
			ids = append(ids, id)
		}
	}
	slices.Sort(ids)
	for _, id := range ids {
		order := st.Orders[id].Order
		row := []string{exportCell(id), exportCell(order.SalesID), order.CreatedAt.In(salesZone).Format(time.RFC3339), decimal(order.TotalFen), string(order.Status)}
		if invoices {
			title, taxID, email, number, found := st.invoiceFor(id)
			if !found {
				continue
			}
			row = append(row, exportCell(title), exportCell(taxID), exportCell(email), exportCell(number))
		}
		rows = append(rows, row)
	}
	return rows
}
func (st *state) exportData(actor User, in ExportRequest) ([]byte, error) {
	period, err := st.scopedPeriod(actor, in.From, in.To, in.SalesID)
	if err != nil {
		return nil, err
	}
	var rows [][]string
	switch in.Kind {
	case SalesCSV:
		rows, err = st.salesCSV(period)
		if err != nil {
			return nil, err
		}
	case OrdersCSV, InvoicesCSV:
		if in.Kind == InvoicesCSV && actor.Role != Admin {
			return nil, Forbidden
		}
		rows = st.ordersCSV(period, in.Kind == InvoicesCSV)
	default:
		return nil, InvalidInput
	}
	var b bytes.Buffer
	if err := csv.NewWriter(&b).WriteAll(rows); err != nil {
		return nil, InternalError
	}
	return b.Bytes(), nil
}
func (s *Service) Export(actor User, in ExportRequest) (Ack, error) {
	if !actor.Role.IsSeller() {
		return Ack{}, Forbidden
	}
	return commit(s, func(st *state) (Ack, error) {
		data, err := st.exportData(actor, in)
		if err != nil {
			return Ack{}, err
		}
		if st.Catalog.Jobs == nil {
			st.Catalog.Jobs = map[string]exportJob{}
		}
		now := s.now()
		active := 0
		for id, job := range st.Catalog.Jobs {
			if !job.accessible(st, job.Owner, now) {
				delete(st.Catalog.Jobs, id)
				continue
			}
			if job.Owner == actor.ID {
				active++
			}
		}
		if active >= exportLimit {
			return Ack{}, InvalidStatus
		}
		id := newID()
		st.Catalog.Jobs[id] = exportJob{Owner: actor.ID, OwnerRole: actor.Role, Epoch: st.epoch(actor.ID), CreatedAt: now, Data: data}
		st.audit(actor, exportAction, id, now)
		return Ack{ID: id, State: exportReady, Version: initialVersion}, nil
	})
}
func (s *Service) ExportLink(actor User, id string) (string, time.Time, error) {
	if !actor.Role.IsSeller() {
		return "", time.Time{}, Forbidden
	}
	var expiresAt time.Time
	token, err := commit(s, func(st *state) (string, error) {
		now := s.now()
		job, ok := st.Catalog.Jobs[id]
		if !ok || !job.accessible(st, actor.ID, now) {
			return "", NotFound
		}
		expiresAt = now.Add(linkLifetime)
		if expiresAt.After(job.expires()) {
			expiresAt = job.expires()
		}
		expiresAt = expiresAt.Truncate(time.Second)
		payload := id + "." + decimal(expiresAt.Unix())
		st.audit(actor, linkAction, id, now)
		return payload + "." + exportSignature(payload), nil
	})
	return token, expiresAt, err
}
func (s *Service) DownloadCSV(token string) ([]byte, error) {
	parts := strings.Split(token, ".")
	if len(parts) != 3 || !hmac.Equal([]byte(parts[2]), []byte(exportSignature(parts[0]+"."+parts[1]))) {
		return nil, NotFound
	}
	expires, err := strconv.ParseInt(parts[1], 10, 64)
	if err != nil {
		return nil, NotFound
	}
	return commit(s, func(st *state) ([]byte, error) {
		now := s.now()
		id := parts[0]
		job, ok := st.Catalog.Jobs[id]
		if !ok || now.Unix() >= expires || !job.accessible(st, job.Owner, now) {
			return nil, NotFound
		}
		st.audit(st.Users[job.Owner], downloadAction, id, now)
		return slices.Clone(job.Data), nil
	})
}
