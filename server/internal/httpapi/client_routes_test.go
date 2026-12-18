package httpapi

import (
	"bytes"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"testing"

	"yuroast.local/server/internal/commerce"
)

const (
	mockClientPhone  = "13800007766"
	mockCredential   = "mock-license"
	clientAcceptance = post + mini + "/invitations/accept"
)

func clientBindProof(t *testing.T, c client, code, phone string) string {
	t.Helper()
	var out struct{ ID, Proof string }
	challenge := c.invoke(post+version+"/common/challenges", map[string]string{"mobile": phone, "purpose": "BIND"}, http.StatusOK)
	if json.Unmarshal(challenge, &out) != nil || out.ID == "" {
		t.Fatal("challenge missing")
	}
	verify := c.invoke(post+version+"/common/verifications", map[string]string{"challengeId": out.ID, "code": code}, http.StatusOK)
	if json.Unmarshal(verify, &out) != nil || out.Proof == "" {
		t.Fatal("verification missing")
	}
	return out.Proof
}

func TestClientInvitationAndRevocation(t *testing.T) {
	code := temporarySecret()
	t.Setenv("CAFE_MOCK_OTP", code)
	public, cfg := newClient(t)
	sales := public.signIn(staff, staffLogin{commerce.SalesID, cfg.SalesPassword}, commerce.Sales)
	admin := public.signIn(staff, staffLogin{commerce.AdminID, cfg.AdminPassword}, commerce.Admin)
	buyer := public.signIn(mini, miniLogin{cfg.BuyerCode}, commerce.Buyer)
	customer := fetch[commerce.Customer](buyer, get+mini+customerPath, nil)
	if got := fetch[commerce.SalesInfo](buyer, get+mini+"/sales/LX0821", nil); got.ID != commerce.SalesID {
		t.Fatal("sales resolution")
	}
	base := staff + customersPath + "/" + customer.ID
	sales.invoke(remove+base+"/buyers/"+commerce.BuyerID, nil, http.StatusOK)
	buyer.invoke(get+mini+customerPath, nil, http.StatusUnauthorized)
	buyer = public.signIn(mini, miniLogin{cfg.BuyerCode}, commerce.Buyer)
	buyer.invoke(get+mini+customerPath, nil, http.StatusForbidden)
	updated := fetch[commerce.Customer](sales, get+base, nil)
	invitation := commerce.Invitation{Mobile: mockClientPhone, Version: updated.Version}
	expired := fetch[commerce.InviteLink](sales, post+base+"/invitations", invitation)
	changed := fetch[commerce.Customer](admin, put+base+salesPath, commerce.Transfer{SalesID: commerce.AdminID, Version: updated.Version})
	sales.invoke(get+base, nil, http.StatusNotFound)
	proof := clientBindProof(t, public, code, mockClientPhone)
	buyer.invoke(clientAcceptance, commerce.Join{InviteID: expired.InviteID, Proof: proof}, http.StatusConflict)
	invitation.Version = changed.Version
	active := fetch[commerce.InviteLink](admin, post+base+"/invitations", invitation)
	in := commerce.Join{InviteID: active.InviteID, Proof: proof}
	joined := fetch[commerce.Customer](buyer, clientAcceptance, in)
	if joined.ID != customer.ID || joined.SalesID != commerce.AdminID {
		t.Fatal("wrong binding")
	}
	buyer.invoke(clientAcceptance, in, http.StatusConflict)
	admin.invoke(remove+base+"/buyers/"+commerce.BuyerID, nil, http.StatusOK)
	buyer = public.signIn(mini, miniLogin{cfg.BuyerCode}, commerce.Buyer)
	buyer.invoke(clientAcceptance, in, http.StatusNotFound)
}

func TestClientEnrollmentByVerifiedMobile(t *testing.T) {
	code := temporarySecret()
	t.Setenv("CAFE_MOCK_OTP", code)
	public, cfg := newClient(t)
	sales := public.signIn(staff, staffLogin{commerce.SalesID, cfg.SalesPassword}, commerce.Sales)
	sales.invoke(remove+staff+customersPath+"/daylight/buyers/buyer", nil, http.StatusOK)
	buyer := public.signIn(mini, miniLogin{cfg.BuyerCode}, commerce.Buyer)
	proof := clientBindProof(t, public, code, mockClientPhone)
	entry := commerce.Enroll{SalesCode: "LX0821", Proof: proof, Profile: commerce.BuyerProfile{Type: commerce.Company, Name: "Store", Contact: "Alice", Phone: "13800004455", Address: "Workshop 123", CreditCode: "91330106MA0YU0001L", LicenseRef: mockCredential}}
	endpoint := post + mini + customersPath
	buyer.invoke(endpoint, entry, http.StatusForbidden)
	entry.Profile.Phone = mockClientPhone
	buyer.invoke(endpoint, entry, http.StatusConflict)
	entry.Profile.CreditCode = "91330106MA0YU0002P"
	created := fetch[commerce.Customer](buyer, endpoint, entry)
	if created.SalesID != commerce.SalesID || created.Version != 1 || created.Contact != entry.Profile.Contact {
		t.Fatal("incorrect registration")
	}
	c := fetch[commerce.Customer](sales, get+staff+customersPath+"/"+created.ID, nil)
	if c.Contact == entry.Profile.Contact || c.Phone == entry.Profile.Phone || c.Address == entry.Profile.Address {
		t.Fatal("staff read private details")
	}
	buyer.invoke(endpoint, entry, http.StatusConflict)
}

func TestClientStorageAPIAuthorization(t *testing.T) {
	t.Setenv("CAFE_MOCK_BASE", "")
	public, cfg := newClient(t)
	sales := public.signIn(staff, staffLogin{commerce.SalesID, cfg.SalesPassword}, commerce.Sales)
	admin := public.signIn(staff, staffLogin{commerce.AdminID, cfg.AdminPassword}, commerce.Admin)
	img, err := base64.StdEncoding.DecodeString("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4ssoPAASCAe0LkviQAAAAAElFTkSuQmCC")
	if err != nil {
		t.Fatal(err)
	}
	digest := sha256.Sum256(img)
	request := commerce.Upload{Kind: "LICENSE", ContentType: "image/png", Bytes: len(img), SHA256: hex.EncodeToString(digest[:])}
	storage := func(method, link string, body []byte, want int) []byte {
		t.Helper()
		u, err := url.Parse(link)
		if err != nil || !u.IsAbs() {
			t.Fatal("invalid absolute link")
		}
		r := httptest.NewRequest(method, "http://localhost"+u.Path, bytes.NewReader(body))
		if method == http.MethodPut {
			r.Header.Set(contentType, request.ContentType)
		}
		w := httptest.NewRecorder()
		public.handler.ServeHTTP(w, r)
		if w.Code != want {
			t.Fatalf("storage status %d want %d", w.Code, want)
		}
		return w.Body.Bytes()
	}
	ticket := fetch[commerce.UploadTicket](sales, post+commonFiles, request)
	linkPath := get + commonFiles + "/" + ticket.Ref + "/link"
	sales.invoke(linkPath, nil, http.StatusNotFound)
	storage(http.MethodPut, ticket.UploadURL, img, http.StatusNoContent)
	admin.invoke(linkPath, nil, http.StatusNotFound)
	data := fetch[commerce.LicenseData](sales, post+commonFiles+"/"+ticket.Ref+"/ocr", nil)
	if data.CreditCode == "" || data.Confidence == 0 {
		t.Fatal("missing OCR fixture")
	}
	before := fetch[commerce.ClientLink](sales, linkPath, nil)
	if !bytes.Equal(img, storage(http.MethodGet, before.URL, nil, http.StatusOK)) {
		t.Fatal("file mismatch")
	}
	storage(http.MethodGet, before.URL, nil, http.StatusNotFound)
	customer := fetch[commerce.Customer](sales, post+staff+customersPath, commerce.Registration{Type: commerce.Company, Name: "Fixture", Contact: "Alice", Phone: mockClientPhone, Address: "Workshop 123", CreditCode: data.CreditCode, LicenseRef: ticket.Ref})
	pending := fetch[commerce.ClientLink](sales, linkPath, nil)
	admin.invoke(put+staff+customersPath+"/"+customer.ID+salesPath, commerce.Transfer{SalesID: commerce.AdminID, Version: customer.Version}, http.StatusOK)
	sales.invoke(linkPath, nil, http.StatusNotFound)
	storage(http.MethodGet, pending.URL, nil, http.StatusNotFound)
	replacement := fetch[commerce.ClientLink](admin, linkPath, nil)
	storage(http.MethodGet, replacement.URL, nil, http.StatusOK)
}
