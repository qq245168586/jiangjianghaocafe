package commerce

import (
	"bytes"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"testing"
	"time"
)

const (
	clientOne   = "daylight"
	otherClient = "south"
	demoPermit  = "mock-permit"
	testPixel   = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4ssoPAASCAe0LkviQAAAAAElFTkSuQmCC"
)

func clientAddress(name string) Address {
	return Address{StoreName: name, Contact: "Alpha", Phone: "13800001122", Province: "ZJ", City: "HZ", District: "XS", Detail: "Market road 123", IsDefault: true}
}
func TestClientStoreAndPermissions(t *testing.T) {
	s, a := demo(t)
	first, err := s.BuyerStores(a.buyer)
	if err != nil || len(first) != 1 || !first[0].Address.IsDefault {
		t.Fatal("missing default")
	}
	orderID := "YR000086"
	original := s.data.Orders[orderID].ShipTo
	if _, err = s.NewClientStore(a.sales, otherClient, clientAddress("Other")); err != NotFound {
		t.Fatal("foreign store")
	}
	newStore, err := s.NewClientStore(a.buyer, "", clientAddress("Second"))
	if err != nil || newStore.Version != 1 {
		t.Fatal(err)
	}
	current, _ := s.Customer(a.buyer)
	if current.Version != 2 || current.Phone != newStore.Address.Phone || s.data.Orders[orderID].ShipTo != original {
		t.Fatal("snapshot or revision lost")
	}
	all, _ := s.BuyerStores(a.buyer)
	if len(all) != 2 || !all[0].Address.IsDefault || all[1].Address.IsDefault {
		t.Fatal("ambiguous default")
	}
	if _, err = s.ChangeClientStore(a.buyer, "store-south", clientAddress("Other")); err != NotFound {
		t.Fatal("foreign store edit")
	}
	dest := clientAddress("Another")
	dest.IsDefault = false
	if _, err = s.ChangeClientStore(a.buyer, newStore.ID, dest); err != nil {
		t.Fatal(err)
	}
	currentStore, ok := s.data.storeFor(clientOne, "")
	if !ok || !currentStore.Address.IsDefault {
		t.Fatal("lost last default")
	}
	if _, err = s.SaveClientPermit(a.buyer, "store-south", Permit{Kind: "LICENSE", Number: "P1", FileRef: demoPermit}); err != NotFound {
		t.Fatal("foreign permit")
	}
	ack, err := s.SaveClientPermit(a.buyer, newStore.ID, Permit{Kind: "LICENSE", Number: "P1", FileRef: demoPermit})
	if err != nil || ack.Version != 1 {
		t.Fatal("missing permit", err)
	}
	permit := Permit{Kind: "FILING", Number: "P2", FileRef: demoPermit, Version: ack.Version}
	if _, err = s.SaveClientPermit(a.sales, newStore.ID, permit); err != nil {
		t.Fatal(err)
	}
	if _, err = s.SaveClientPermit(a.admin, newStore.ID, permit); err != CustomerChanged {
		t.Fatal("stale permit")
	}
}
func TestClientRevocationsAndIdentity(t *testing.T) {
	s, a := demo(t)
	c, _ := s.Customer(a.buyer)
	now := s.now()
	s.now = func() time.Time { return now }
	if _, err := s.ClientDetail(a.sales, otherClient); err != NotFound {
		t.Fatal("cross-tenant")
	}
	updated, err := s.EditClient(a.sales, c.ID, ContactUpdate{Version: c.Version, Name: "New", Contact: c.Contact, Phone: c.Phone, Address: c.Address})
	if err != nil || updated.Version != 2 || updated.Phone == c.Phone || len(s.data.Customers) != 3 {
		t.Fatal("identity or privacy lost", err)
	}
	invitation, err := s.ClientInvite(a.sales, c.ID, Invitation{Mobile: c.Phone, Version: updated.Version})
	if err != nil || invitation.ExpiresAt.Sub(now) != 24*time.Hour {
		t.Fatal(err)
	}
	in := CredentialChange{Version: updated.Version, Name: "Second", Type: SoleTrader, OperatorName: "Foo", LicenseRef: "mock-license", Reason: "entity conversion"}
	ack, err := s.ReplaceClientLicense(a.sales, c.ID, in)
	if err != nil || ack.Version != 3 || s.data.Clients.Revocations[a.buyer.ID] == 0 {
		t.Fatal("revocation missing", err)
	}
	if _, err := s.Customer(a.buyer); err != Forbidden {
		t.Fatal("old buyer bound")
	}
	if !s.data.beforeClientCutover(s.data.Orders["YR000086"].Order) {
		t.Fatal("new owner could see prior orders")
	}
	if _, err = s.AcceptClientInvite(a.buyer, Join{InviteID: invitation.InviteID, Proof: "bad"}); err == nil {
		t.Fatal("old invite")
	}
	if _, err = s.ReplaceClientLicense(a.sales, c.ID, in); err != CustomerChanged {
		t.Fatal("stale credential")
	}
}
func TestClientBytesScopedAndExpiring(t *testing.T) {
	s, a := demo(t)
	now := s.now()
	s.now = func() time.Time { return now }
	buf, err := base64.StdEncoding.DecodeString(testPixel)
	if err != nil {
		t.Fatal(err)
	}
	digest := sha256.Sum256(buf)
	req := Upload{Kind: "LICENSE", ContentType: "image/png", Bytes: len(buf), SHA256: hex.EncodeToString(digest[:])}
	ticket, err := s.BeginClientUpload(a.sales, req)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = s.ClientFileLink(a.sales, ticket.Ref); err == nil {
		t.Fatal("file not ready")
	}
	if err = s.PutClientBytes(ticket.UploadURL, req.ContentType, []byte("bad")); err == nil {
		t.Fatal("tampered")
	}
	if err = s.PutClientBytes(ticket.UploadURL, req.ContentType, buf); err != nil {
		t.Fatal(err)
	}
	if err = s.PutClientBytes(ticket.UploadURL, req.ContentType, buf); err == nil {
		t.Fatal("redeemed twice")
	}
	if _, err = s.ClientFileLink(a.admin, ticket.Ref); err != NotFound {
		t.Fatal("unattached file leak")
	}
	if _, err = s.ClientOCR(a.sales, ticket.Ref); err != nil {
		t.Fatal(err)
	}
	if s.data.fileOK(a.sales, ticket.Ref, "PRODUCT") {
		t.Fatal("wrong purpose")
	}
	link, err := s.ClientFileLink(a.sales, ticket.Ref)
	if err != nil {
		t.Fatal(err)
	}
	data, kind, err := s.GetClientBytes(link.URL)
	if err != nil || kind != req.ContentType || !bytes.Equal(data, buf) {
		t.Fatal("lost bytes", err)
	}
	if _, _, err = s.GetClientBytes(link.URL); err == nil {
		t.Fatal("read twice")
	}
	link, err = s.ClientFileLink(a.sales, ticket.Ref)
	if err != nil {
		t.Fatal(err)
	}
	now = link.ExpiresAt
	if _, _, err = s.GetClientBytes(link.URL); err == nil {
		t.Fatal("expired link")
	}
}

func TestClientEvidenceACLAndGrantEpoch(t *testing.T) {
	s, a := demo(t)
	source, err := base64.StdEncoding.DecodeString(testPixel)
	if err != nil {
		t.Fatal(err)
	}
	ticket, err := s.BeginClientUpload(a.buyer, Upload{Kind: clientReturn, ContentType: clientPNG, Bytes: len(source), SHA256: clientDigest(source)})
	if err != nil {
		t.Fatal(err)
	}
	if err = s.PutClientBytes(ticket.UploadURL, clientPNG, source); err != nil {
		t.Fatal(err)
	}
	s.data.attachClientFile(clientOne, ticket.Ref)
	if _, err = s.ClientFileLink(a.sales, ticket.Ref); err != NotFound {
		t.Fatal("sales may not read return evidence")
	}
	if _, err = s.ClientFileLink(a.buyer, ticket.Ref); err != nil {
		t.Fatal("uploader no longer sees own evidence")
	}
	otherBuyer := s.data.Users[GuestID]
	s.data.Bindings[GuestID] = clientOne
	if _, err = s.ClientFileLink(otherBuyer, ticket.Ref); err != NotFound {
		t.Fatal("co-buyer may not read return evidence")
	}
	link, err := s.ClientFileLink(a.admin, ticket.Ref)
	if err != nil {
		t.Fatal("admin cannot inspect return")
	}
	worker := s.data.Team.Workers[a.admin.ID]
	worker.Epoch++
	s.data.Team.Workers[a.admin.ID] = worker
	if _, _, err = s.GetClientBytes(link.URL); err != NotFound {
		t.Fatal("privilege reset must cancel outstanding links")
	}
}

func TestClientDemoAddressNormalization(t *testing.T) {
	s, a := demo(t)
	c, err := s.Customer(a.buyer)
	if err != nil {
		t.Fatal(err)
	}
	if addr := initialAddress(c); addr.full() != c.Address || addr.Province == missingRegion {
		t.Fatal("fixture not structured")
	}
	c.ID = "other"
	if a := initialAddress(c); a.Province == missingRegion {
		t.Fatal("same area should be preserved for a new client")
	}
	c.Address = "unstructured address"
	if a := initialAddress(c); a.Detail != c.Address || a.Province != missingRegion {
		t.Fatal("invented address components")
	}
}
