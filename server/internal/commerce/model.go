// Package commerce owns customer ownership, order transitions and access scopes.
package commerce

import "time"

type Code string

func (code Code) Error() string { return string(code) }

const (
	InvalidInput        Code = "INVALID_INPUT"
	Unauthorized        Code = "UNAUTHORIZED"
	Forbidden           Code = "FORBIDDEN"
	NotFound            Code = "NOT_FOUND"
	DuplicateCustomer   Code = "DUPLICATE_CUSTOMER"
	CustomerChanged     Code = "CUSTOMER_CHANGED"
	PriceChanged        Code = "PRICE_CHANGED"
	InsufficientStock   Code = "INSUFFICIENT_STOCK"
	IdempotencyConflict Code = "IDEMPOTENCY_CONFLICT"
	InvalidStatus       Code = "INVALID_STATUS"
	InternalError       Code = "INTERNAL_ERROR"
)

type Role string

const (
	Admin        Role = "ADMIN"
	Sales        Role = "SALES"
	OrderManager Role = "ORDER_MANAGER"
	Buyer        Role = "BUYER"
)

// Staff membership alone grants no sales or customer access.
func (r Role) IsStaff() bool  { return r.IsSeller() || r == OrderManager }
func (r Role) IsSeller() bool { return r == Admin || r == Sales }
func (r Role) CanShip() bool  { return r == Admin || r == OrderManager }

type User struct {
	ID   string `json:"id"`
	Name string `json:"name"`
	Role Role   `json:"role"`
}

type Customer struct {
	ID        string `json:"id"`
	Name      string `json:"name"`
	SalesID   string `json:"salesId"`
	SalesName string `json:"salesName"`
	Contact   string `json:"contact"`
	Phone     string `json:"phone"`
	Address   string `json:"address"`
	Version   int    `json:"version"`
}

type Subject string

const (
	Company    Subject = "COMPANY"
	SoleTrader Subject = "SOLE_TRADER"
)

type Registration struct {
	Type         Subject `json:"type"`
	Name         string  `json:"name"`
	OperatorName string  `json:"operatorName,omitempty"`
	CreditCode   string  `json:"creditCode"`
	LicenseRef   string  `json:"licenseRef"`
	Contact      string  `json:"contact"`
	Phone        string  `json:"phone"`
	Address      string  `json:"address"`
	SalesID      string  `json:"salesId,omitempty"`
}
type Transfer struct {
	SalesID string `json:"salesId"`
	Version int    `json:"version"`
}
type Product struct {
	ProductID   string             `json:"productId,omitempty"`
	CategoryID  string             `json:"categoryId,omitempty"`
	Description string             `json:"description,omitempty"`
	Attributes  []ProductAttribute `json:"attributes,omitempty"`
	Tags        []string           `json:"tags,omitempty"`
	SpecName    string             `json:"specName,omitempty"`
	Unlimited   bool               `json:"unlimited,omitempty"`
	Category    string             `json:"category,omitempty"`
	Process     string             `json:"process,omitempty"`
	ArtworkKey  string             `json:"artworkKey,omitempty"`
	Featured    bool               `json:"featured,omitempty"`
	ID          string             `json:"id"`
	Name        string             `json:"name"`
	Origin      string             `json:"origin"`
	Roast       string             `json:"roast"`
	Flavor      string             `json:"flavor"`
	WeightGrams int                `json:"weightGrams"`
	PriceFen    int64              `json:"priceFen"`
	Available   int                `json:"available"`
	// Only the owner's catalog carries edit metadata. Omitted threshold means zero.
	Threshold   int    `json:"threshold,omitempty"`
	SpecVersion int    `json:"specVersion,omitempty"`
	SpecCode    string `json:"specCode,omitempty"`
}
type OrderRequest struct {
	CustomerVersion int           `json:"customerVersion"`
	Items           []LineRequest `json:"items"`
}
type LineRequest struct {
	SKUID            string `json:"skuId"`
	Quantity         int    `json:"quantity"`
	ExpectedPriceFen int64  `json:"expectedPriceFen"`
}
type Line struct {
	SpecName    string `json:"specName,omitempty"`
	ArtworkKey  string `json:"artworkKey,omitempty"`
	SKUID       string `json:"skuId"`
	Name        string `json:"name"`
	Quantity    int    `json:"quantity"`
	PriceFen    int64  `json:"priceFen"`
	WeightGrams int    `json:"weightGrams"`
}

type Status string

const (
	Unpaid    Status = "UNPAID"
	ToShip    Status = "TO_SHIP"
	Shipped   Status = "SHIPPED"
	Completed Status = "COMPLETED"
	Closed    Status = "CLOSED"
)

type Shipment struct {
	Carrier    string `json:"carrier,omitempty"`
	TrackingNo string `json:"trackingNo,omitempty"`
}
type Order struct {
	ID           string    `json:"id"`
	CustomerID   string    `json:"customerId"`
	CustomerName string    `json:"customerName"`
	SalesID      string    `json:"salesId"`
	SalesName    string    `json:"salesName"`
	TotalFen     int64     `json:"totalFen"`
	Status       Status    `json:"status"`
	CreatedAt    time.Time `json:"createdAt"`
	Items        []Line    `json:"items"`
	Shipment
}
type Message struct {
	Read         bool      `json:"read,omitempty"`
	ID           string    `json:"id"`
	OrderID      string    `json:"orderId"`
	CustomerName string    `json:"customerName"`
	TotalFen     int64     `json:"totalFen"`
	CreatedAt    time.Time `json:"createdAt"`
}
