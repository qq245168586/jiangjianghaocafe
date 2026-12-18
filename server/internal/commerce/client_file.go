package commerce

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"image"
	_ "image/jpeg"
	_ "image/png"
	"net/http"
	"strings"
	"time"
)

const (
	ClientUploadMaxBytes = 2 << 20
	clientUserQuota      = 12 << 20
	clientMaxPending     = 32
	clientImagePixels    = 8_000_000
	clientLicense        = "LICENSE"
	clientPermit         = "PERMIT"
	clientReturn         = "RETURN"
	clientProduct        = "PRODUCT"
	clientUploadTTL      = 5 * time.Minute
	clientLinkTTL        = 2 * time.Minute
	clientJPEG           = "image/jpeg"
	clientPNG            = "image/png"
	clientUploadPrefix   = "upload-"
	clientStoragePut     = "PUT"
	clientStorageGet     = "GET"
)

type Upload struct {
	Kind        string `json:"kind"`
	ContentType string `json:"contentType"`
	Bytes       int    `json:"bytes"`
	SHA256      string `json:"sha256"`
}
type UploadTicket struct {
	Ref       string    `json:"ref"`
	UploadURL string    `json:"uploadUrl"`
	ExpiresAt time.Time `json:"expiresAt"`
}
type ClientLink struct {
	URL       string    `json:"url"`
	ExpiresAt time.Time `json:"expiresAt"`
}
type LicenseData struct {
	CreditCode string `json:"creditCode,omitempty"`
	Confidence int    `json:"confidence"`
}
type clientFile struct {
	Command    Upload
	OwnerID    string
	CustomerID string
	Revocation int
	Historical bool
	Data       []byte
	Deadline   time.Time
}
type fileAccess struct {
	Actor     User
	Epoch     int
	Ref       string
	Method    string
	ExpiresAt time.Time
}

func clientDigest(data []byte) string {
	d := sha256.Sum256(data)
	return hex.EncodeToString(d[:])
}

func kindAllowed(actor User, kind string) bool {
	switch kind {
	case clientProduct:
		return actor.Role == Admin
	case clientReturn:
		return actor.Role == Buyer
	case clientPermit, clientLicense:
		return actor.Role == Buyer || actor.Role.IsSeller()
	default:
		return false
	}
}

// Fixtures are synthetic references only. No bytes or capability URL is
// available for them. Once a real upload has been claimed it cannot be
// reattached to a different customer or reclassified for another purpose.
func (st *state) fileOK(actor User, ref, kind string) bool {
	if !kindAllowed(actor, kind) {
		return false
	}
	if ref == "mock-"+strings.ToLower(kind) {
		return true
	}
	file, ok := st.Clients.Files[ref]
	return ok && file.OwnerID == actor.ID && file.Command.Kind == kind && file.CustomerID == "" && !file.Historical && len(file.Data) > 0 && file.Revocation == st.Clients.Revocations[actor.ID]
}

func (st *state) attachClientFile(customerID, ref string) {
	file, ok := st.Clients.Files[ref]
	if !ok {
		return
	}
	if file.CustomerID == "" {
		file.CustomerID = customerID
		st.Clients.Files[ref] = file
	}
}

func (st *state) canReadClientFile(actor User, ref string, file clientFile) bool {
	if len(file.Data) == 0 || (actor.Role != Buyer && !actor.Role.IsSeller()) {
		return false
	}
	if actor.Role.IsStaff() {
		if _, ok := st.activeUser(actor.ID); !ok {
			return false
		}
	}
	if file.CustomerID == "" {
		// Recheck the exact published artwork both when issuing and redeeming
		// a ticket. Other uploads, including unassigned product photos, stay private.
		if actor.Role == Sales && file.Command.Kind == clientProduct && !file.Historical &&
			file.Revocation == st.Clients.Revocations[file.OwnerID] {
			for _, entry := range st.Catalog.Beans {
				if entry.Visible && entry.Bean.MainImage == ref {
					return true
				}
			}
		}
		return actor.ID == file.OwnerID && file.Revocation == st.Clients.Revocations[actor.ID]
	}
	if file.Command.Kind == clientReturn && actor.Role != Admin && actor.ID != file.OwnerID {
		return false
	}
	if actor.Role == Buyer {
		return !file.Historical && st.Bindings[actor.ID] == file.CustomerID
	}
	_, err := st.staffClient(actor, file.CustomerID)
	return err == nil
}

func (st *state) newFileAccess(actor User, ref, method string, now, expires time.Time) (string, error) {
	for key, access := range st.Clients.Access {
		if !now.Before(access.ExpiresAt) {
			delete(st.Clients.Access, key)
		}
	}
	count := 0
	for _, access := range st.Clients.Access {
		if access.Actor.ID == actor.ID {
			count++
		}
	}
	if count >= clientMaxPending {
		return "", InvalidStatus
	}
	token := newID()
	clientMap(&st.Clients.Access)[clientDigest([]byte(token))] = fileAccess{Actor: actor, Epoch: st.epoch(actor.ID), Ref: ref, Method: method, ExpiresAt: expires}
	return token, nil
}

func (st *state) useFileAccess(token, method string, at time.Time) (fileAccess, error) {
	key := clientDigest([]byte(token))
	grant, ok := st.Clients.Access[key]
	if !ok || grant.Method != method || !at.Before(grant.ExpiresAt) || st.epoch(grant.Actor.ID) != grant.Epoch {
		return fileAccess{}, NotFound
	}
	if grant.Actor.Role.IsStaff() {
		if _, ok := st.activeUser(grant.Actor.ID); !ok {
			return fileAccess{}, NotFound
		}
	}
	delete(st.Clients.Access, key)
	return grant, nil
}

func (s *Service) BeginClientUpload(actor User, in Upload) (UploadTicket, error) {
	if !kindAllowed(actor, in.Kind) {
		return UploadTicket{}, Forbidden
	}
	if in.Bytes < 1 || in.Bytes > ClientUploadMaxBytes || (in.ContentType != clientJPEG && in.ContentType != clientPNG) || len(in.SHA256) != 2*sha256.Size {
		return UploadTicket{}, InvalidInput
	}
	if _, err := hex.DecodeString(in.SHA256); err != nil {
		return UploadTicket{}, InvalidInput
	}
	in.SHA256 = strings.ToLower(in.SHA256)
	return commit(s, func(st *state) (UploadTicket, error) {
		now := s.now()
		claimed := in.Bytes
		for ref, file := range st.Clients.Files {
			if len(file.Data) == 0 && !now.Before(file.Deadline) {
				delete(st.Clients.Files, ref)
				continue
			}
			if file.OwnerID == actor.ID {
				claimed += file.Command.Bytes
			}
		}
		if claimed > clientUserQuota {
			return UploadTicket{}, InvalidStatus
		}
		ref := clientUploadPrefix + newID()
		deadline := now.Add(clientUploadTTL)
		token, err := st.newFileAccess(actor, ref, clientStoragePut, now, deadline)
		if err != nil {
			return UploadTicket{}, err
		}
		clientMap(&st.Clients.Files)[ref] = clientFile{OwnerID: actor.ID, Command: in, Deadline: deadline, Revocation: st.Clients.Revocations[actor.ID]}
		return UploadTicket{Ref: ref, UploadURL: token, ExpiresAt: deadline}, nil
	})
}

func (s *Service) PutClientBytes(token, media string, raw []byte) error {
	if len(raw) > ClientUploadMaxBytes || len(raw) == 0 {
		return InvalidInput
	}
	_, err := commit(s, func(st *state) (struct{}, error) {
		var zero struct{}
		now := s.now()
		grant, err := st.useFileAccess(token, clientStoragePut, now)
		if err != nil {
			return zero, err
		}
		file, ok := st.Clients.Files[grant.Ref]
		if !ok || file.OwnerID != grant.Actor.ID || len(file.Data) > 0 {
			return zero, NotFound
		}
		cmd := file.Command
		if len(raw) != cmd.Bytes || media != cmd.ContentType || http.DetectContentType(raw) != media || cmd.SHA256 != clientDigest(raw) {
			return zero, InvalidInput
		}
		config, _, err := image.DecodeConfig(bytes.NewReader(raw))
		if err != nil || config.Width <= 0 || config.Height <= 0 || config.Width > clientImagePixels/config.Height {
			return zero, InvalidInput
		}
		if _, _, err = image.Decode(bytes.NewReader(raw)); err != nil {
			return zero, InvalidInput
		}
		file.Data = bytes.Clone(raw)
		st.Clients.Files[grant.Ref] = file
		st.audit(grant.Actor, "upload", grant.Ref, now)
		return zero, nil
	})
	return err
}

func (s *Service) ClientFileLink(actor User, ref string) (ClientLink, error) {
	return commit(s, func(st *state) (ClientLink, error) {
		file, ok := st.Clients.Files[ref]
		if !ok || !st.canReadClientFile(actor, ref, file) {
			return ClientLink{}, NotFound
		}
		now := s.now()
		expires := now.Add(clientLinkTTL)
		token, err := st.newFileAccess(actor, ref, clientStorageGet, now, expires)
		if err != nil {
			return ClientLink{}, err
		}
		st.audit(actor, "readFile", ref, now)
		return ClientLink{URL: token, ExpiresAt: expires}, nil
	})
}

func (s *Service) GetClientBytes(token string) ([]byte, string, error) {
	file, err := commit(s, func(st *state) (clientFile, error) {
		grant, err := st.useFileAccess(token, clientStorageGet, s.now())
		if err != nil {
			return clientFile{}, err
		}
		file, ok := st.Clients.Files[grant.Ref]
		if !ok || !st.canReadClientFile(grant.Actor, grant.Ref, file) {
			return clientFile{}, NotFound
		}
		return file, nil
	})
	if err != nil {
		return nil, "", err
	}
	return bytes.Clone(file.Data), file.Command.ContentType, nil
}

func (s *Service) ClientOCR(actor User, ref string) (LicenseData, error) {
	return commit(s, func(st *state) (LicenseData, error) {
		file, ok := st.Clients.Files[ref]
		if !ok || !st.canReadClientFile(actor, ref, file) {
			return LicenseData{}, NotFound
		}
		if file.Command.Kind != clientLicense {
			return LicenseData{}, InvalidInput
		}
		st.audit(actor, "ocr", ref, s.now())
		// Unknown uploads do not receive invented OCR values. A zero
		// confidence result signals manual entry.
		return clientFixtures.OCRSamples[file.Command.SHA256], nil
	})
}
