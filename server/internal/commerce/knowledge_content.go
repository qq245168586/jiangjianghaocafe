package commerce

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"image/jpeg"
	"net/url"
	"strings"
	"unicode"

	"yuroast.local/server/internal/strictjson"
)

const (
	articleBytesLimit = 2_800_000
	imageBytesLimit   = 1 << 20
	imagePixelLimit   = 16_000_000
	linkLimit         = 2048
	rowLimit          = 100
	cellLimit         = 12
	imagePrefix       = "data:image/jpeg;base64,"
	blockParagraph    = "paragraph"
	blockHeading      = "heading"
	blockImage        = "image"
	blockTable        = "table"
	tableRow          = "row"
	tableCell         = "cell"
	inlineText        = "text"
)

// Optional fields retain presence so properties from a different node type
// cannot slip into the document as empty strings or false flags.
type editorNode struct {
	Type      string       `json:"type"`
	Children  []editorNode `json:"children,omitempty"`
	Text      *string      `json:"text,omitempty"`
	Href      *string      `json:"href,omitempty"`
	Src       *string      `json:"src,omitempty"`
	Bold      *bool        `json:"bold,omitempty"`
	Italic    *bool        `json:"italic,omitempty"`
	Underline *bool        `json:"underline,omitempty"`
}

func (n *editorNode) hasInlineFields() bool {
	return n.Text != nil || n.Href != nil || n.Bold != nil || n.Italic != nil || n.Underline != nil
}

func validArticleLink(href string) bool {
	if !textWithin(href, 1, linkLimit) || strings.Contains(href, "\\") || strings.IndexFunc(href, unicode.IsSpace) >= 0 {
		return false
	}
	u, err := url.Parse(href)
	return err == nil && (u.Scheme == "https" || u.Scheme == "http") && u.Hostname() != "" && u.User == nil
}

func validArticleImage(src string) bool {
	payload, ok := strings.CutPrefix(src, imagePrefix)
	if !ok || len(payload) > base64.StdEncoding.EncodedLen(imageBytesLimit) || strings.ContainsAny(payload, "\r\n") {
		return false
	}
	data, err := base64.StdEncoding.Strict().DecodeString(payload)
	if err != nil || len(data) > imageBytesLimit {
		return false
	}
	defer clear(data)
	cfg, err := jpeg.DecodeConfig(bytes.NewReader(data))
	if err != nil || cfg.Width <= 0 || cfg.Height <= 0 || int64(cfg.Width)*int64(cfg.Height) > imagePixelLimit {
		return false
	}
	_, err = jpeg.Decode(bytes.NewReader(data))
	return err == nil
}

func inline(out *strings.Builder, nodes []editorNode) bool {
	for _, node := range nodes {
		if node.Type != inlineText || node.Children != nil || node.Src != nil || node.Text == nil || *node.Text == "" ||
			(node.Href != nil && !validArticleLink(*node.Href)) {
			return false
		}
		out.WriteString(*node.Text)
	}
	return true
}

func tableText(out *strings.Builder, rows []editorNode) bool {
	if len(rows) == 0 || len(rows) > rowLimit {
		return false
	}
	width := len(rows[0].Children)
	if width == 0 || width > cellLimit {
		return false
	}
	for _, row := range rows {
		if row.Type != tableRow || row.Src != nil || row.hasInlineFields() || len(row.Children) != width {
			return false
		}
		for column, cell := range row.Children {
			if column > 0 {
				out.WriteByte('\t')
			}
			if cell.Type != tableCell || cell.Src != nil || cell.hasInlineFields() || !inline(out, cell.Children) {
				return false
			}
		}
		out.WriteByte('\n')
	}
	return true
}

// The projection preserves adjacency across formatting marks and cell context
// within a row. URLs and encoded image payloads never enter search results.
func documentText(content string) (string, bool) {
	if len(content) > articleBytesLimit {
		return "", false
	}
	raw := []byte(content)
	var nodes []editorNode
	if !strictjson.Valid[[]editorNode](raw) || json.Unmarshal(raw, &nodes) != nil {
		return "", false
	}
	var out strings.Builder
	for _, node := range nodes {
		if node.hasInlineFields() || node.Type != blockImage && node.Src != nil {
			return "", false
		}
		switch node.Type {
		case blockHeading, blockParagraph:
			if !inline(&out, node.Children) {
				return "", false
			}
			out.WriteByte('\n')
		case blockTable:
			if !tableText(&out, node.Children) {
				return "", false
			}
		case blockImage:
			if node.Children != nil || node.Src == nil || !validArticleImage(*node.Src) {
				return "", false
			}
		default:
			return "", false
		}
	}
	return out.String(), true
}
