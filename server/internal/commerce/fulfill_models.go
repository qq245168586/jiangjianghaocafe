package commerce

import (
	"crypto/sha256"
	"encoding/json"
	"slices"
	"strings"
	"time"
)

// These projections mirror OpenAPI; sensitive operational details (notes,
// refund references, invoice data) stay in the encrypted state, never in Order.
type PayParams struct {
	TimeStamp string `json:"timeStamp"`
	NonceStr  string `json:"nonceStr"`
	Package   string `json:"package"`
	SignType  string `json:"signType"`
	PaySign   string `json:"paySign"`
}

type PayState struct {
	OrderID   string     `json:"orderId"`
	Status    Status     `json:"status"`
	Verifying bool       `json:"verifying"`
	PaidFen   int64      `json:"paidFen"`
	PaidAt    *time.Time `json:"paidAt,omitempty"`
}

type TrackingEvent struct {
	At   time.Time `json:"at"`
	Text string    `json:"text"`
}
type Parcel struct {
	Carrier    string          `json:"carrier"`
	TrackingNo string          `json:"trackingNo"`
	History    []TrackingEvent `json:"history"`
}

type Correction struct {
	Carrier    string `json:"carrier"`
	TrackingNo string `json:"trackingNo"`
	Reason     string `json:"reason"`
	Version    int    `json:"version"`
}

type Invoice struct {
	Title string `json:"title"`
	TaxID string `json:"taxId"`
	Email string `json:"email"`
}

type Issue struct {
	Number   string `json:"number"`
	IssuedAt string `json:"issuedAt"`
}

type caseKind string
type caseStatus string

const (
	moneyOnly         caseKind   = "REFUND"
	merchandiseReturn caseKind   = "RETURN"
	waiting           caseStatus = "PENDING"
	returning         caseStatus = "WAIT_RETURN"
	inspecting        caseStatus = "INSPECT"
	refunding         caseStatus = "REFUNDING"
	refunded          caseStatus = "REFUNDED"
	caseClosed        caseStatus = caseStatus(Closed)
	maxMemo                      = 500
	maxPictures                  = 9
	afterSaleWindow              = 7 * 24 * time.Hour
	autoReceiptDelay             = 10 * 24 * time.Hour
	caseAttachment               = "RETURN"
)

type ReturnItem struct {
	SKUID    string `json:"skuId"`
	Quantity int    `json:"quantity"`
}

type ReturnRequest struct {
	Type   caseKind     `json:"type"`
	Reason string       `json:"reason"`
	Items  []ReturnItem `json:"items"`
	Files  []string     `json:"files,omitempty"`
}

type ServiceCase struct {
	ID           string       `json:"id"`
	OrderID      string       `json:"orderId"`
	Status       caseStatus   `json:"status"`
	RequestedFen int64        `json:"requestedFen"`
	Items        []ReturnItem `json:"items"`
	Version      int          `json:"version"`
}

func (c ServiceCase) view() ServiceCase {
	c.Items = slices.Clone(c.Items)
	return c
}

type Refund struct {
	Version    int    `json:"version"`
	Proof      string `json:"proof"`
	FreightFen int64  `json:"freightFen"`
}
type Inspection struct {
	Version int          `json:"version"`
	Restock []ReturnItem `json:"restock"`
	Note    string       `json:"note,omitempty"`
}
type Note struct {
	Note string `json:"note"`
}
type Reason struct {
	Reason  string `json:"reason"`
	Version int    `json:"version"`
}

type invoiceEntry struct {
	ID      string
	Input   Invoice
	Result  Issue
	Version int
}
type serviceEntry struct {
	Case                            ServiceCase
	Type                            caseKind
	Reason, ReturnNote, CloseReason string
	Files                           []string
	ReturnUntil                     time.Time
	Return                          Shipment
	Inspected                       bool
	Inspection                      Inspection
	GoodsFen, Grams                 int64
}

// SuccessAt is the only day on which this record contributes to reports.
type RefundRecord struct {
	OrderID, CaseID, ProviderID  string
	AmountFen, FreightFen, Grams int64
	SuccessAt                    time.Time
}
type actionReplay struct {
	Digest   [sha256.Size]byte
	Resource string
}
type orderNote struct {
	ID, Actor, Content string
	CreatedAt          time.Time
}

type FulfillmentState struct {
	Attempts    map[string]PayParams
	Replays     map[string]actionReplay
	Corrections map[string][]Correction
	CompletedAt map[string]time.Time
	Invoices    map[string]invoiceEntry
	Notes       map[string][]orderNote
	Cases       map[string]serviceEntry
	Refunds     map[string]RefundRecord
	BuyerInbox  map[string][]Message
}

func mapFor[T any](m *map[string]T) map[string]T {
	if *m == nil {
		*m = make(map[string]T)
	}
	return *m
}

// Each replay is scoped to an authenticated identity and operation. Bind the
// target resource and typed command, not just the caller-selected key.
func (st *state) replay(actor User, action, resource, key string, body any) (previous string, save func(string), err error) {
	key = strings.TrimSpace(key)
	if !textWithin(key, 1, maxSubmissionKey) {
		return "", nil, InvalidInput
	}
	encoded, err := json.Marshal([]any{resource, body})
	if err != nil {
		return "", nil, InvalidInput
	}
	digest := sha256.Sum256(encoded)
	clear(encoded)
	index := actor.ID + "/" + action + "/" + key
	if original, ok := st.Fulfillment.Replays[index]; ok {
		if original.Digest != digest {
			return "", nil, IdempotencyConflict
		}
		return original.Resource, nil, nil
	}
	return "", func(id string) { mapFor(&st.Fulfillment.Replays)[index] = actionReplay{Digest: digest, Resource: id} }, nil
}

func (st *state) scopedOrder(actor User, id string) (orderRecord, error) {
	row, ok := st.Orders[id]
	if !ok || !st.visible(actor, row.Order) {
		return orderRecord{}, NotFound
	}
	return row, nil
}
