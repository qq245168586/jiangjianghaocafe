package commerce

import (
	"bytes"
	"encoding/base64"
	"image"
	"image/jpeg"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

const richTextFixture = `[{"type":"heading","children":[{"type":"text","text":"风味","bold":true}]},{"type":"paragraph","children":[{"type":"text","text":"浅烘花香","italic":true,"underline":true,"href":"https://example.org/hidden"}]},{"type":"table","children":[{"type":"row","children":[{"type":"cell","children":[{"type":"text","text":"来自花园"},{"type":"text","text":"工厂 Lot23","bold":true}]},{"type":"cell","children":[]}]}]}]`

func TestKnowledgeFolderAndArticleVersioning(t *testing.T) {
	s, a := demo(t)
	tree, err := s.Knowledge(a.sales)
	if err != nil || tree.Folders == nil || tree.Articles == nil || len(tree.Folders)+len(tree.Articles) != 0 {
		t.Fatal(tree, err)
	}
	create := FolderInput{Name: " Manual "}
	for _, user := range []User{a.sales, a.buyer, orderManager(t, s)} {
		if _, err = s.SaveFolder(user, "", create); err != Forbidden {
			t.Fatal(err)
		}
		if _, err = s.SaveArticle(user, "", ArticleInput{}); err != Forbidden {
			t.Fatal(err)
		}
		if _, err = s.DeleteFolder(user, "missing", 1); err != Forbidden {
			t.Fatal(err)
		}
		if _, err = s.DeleteArticle(user, "missing", 1); err != Forbidden {
			t.Fatal(err)
		}
		if user.Role != Sales {
			if _, err = s.Knowledge(user); err != Forbidden {
				t.Fatal(err)
			}
			if _, err = s.SearchKnowledge(user, "manual"); err != Forbidden {
				t.Fatal(err)
			}
			if _, err = s.Article(user, "missing"); err != Forbidden {
				t.Fatal(err)
			}
		}
	}
	for _, bad := range []FolderInput{{}, {Name: "not valid", Version: 1}, {Name: strings.Repeat("豆", 49)}, {Name: "a\nb"}} {
		if _, err = s.SaveFolder(a.admin, "", bad); err != InvalidInput {
			t.Fatal(bad, err)
		}
	}
	parent, err := s.SaveFolder(a.admin, "", create)
	if err != nil || parent.Name != "Manual" || parent.Version != 1 || parent.ID == "" {
		t.Fatal(parent, err)
	}
	if _, err = s.SaveFolder(a.admin, "", FolderInput{Name: "manual"}); err != InvalidStatus {
		t.Fatal(err)
	}
	child, err := s.SaveFolder(a.admin, "", FolderInput{Name: "manual", ParentID: parent.ID})
	if err != nil || child.ParentID != parent.ID {
		t.Fatal(err)
	}
	if _, err = s.SaveFolder(a.admin, parent.ID, FolderInput{Name: parent.Name, ParentID: child.ID, Version: 1}); err != InvalidInput {
		t.Fatal(err)
	}
	if _, err = s.DeleteFolder(a.admin, parent.ID, 1); err != InvalidStatus {
		t.Fatal(err)
	}
	move := FolderInput{Name: "Samples", Version: child.Version}
	if _, err = s.SaveFolder(a.admin, child.ID, move); err != nil {
		t.Fatal(err)
	}
	if _, err = s.SaveFolder(a.admin, child.ID, move); err != InvalidStatus {
		t.Fatal(err)
	}
	if _, err = s.DeleteFolder(a.admin, child.ID, 1); err != InvalidStatus {
		t.Fatal(err)
	}
	doc := ArticleInput{Title: "  产地  ", Content: richTextFixture, FolderID: child.ID}
	article, err := s.SaveArticle(a.admin, "", doc)
	if err != nil || article.Version != 1 || article.Title != "产地" || article.UpdatedBy != a.admin.Name || article.UpdatedAt.IsZero() {
		t.Fatal(article, err)
	}
	if _, err = s.DeleteFolder(a.admin, child.ID, 2); err != InvalidStatus {
		t.Fatal(err)
	}
	doc.FolderID = "missing"
	doc.Version = 1
	if _, err = s.SaveArticle(a.admin, article.ID, doc); err != NotFound {
		t.Fatal(err)
	}
	doc.FolderID = ""
	doc.Content = "[]"
	updated, err := s.SaveArticle(a.admin, article.ID, doc)
	if err != nil || updated.Version != 2 || updated.FolderID != "" {
		t.Fatal(updated, err)
	}
	if _, err = s.SaveArticle(a.admin, article.ID, doc); err != InvalidStatus {
		t.Fatal(err)
	}
	if _, err = s.DeleteArticle(a.admin, article.ID, 1); err != InvalidStatus {
		t.Fatal(err)
	}
	hits, err := s.SearchKnowledge(a.sales, "工厂")
	if err != nil || len(hits.Hits) != 0 {
		t.Fatal("old content searchable")
	}
	if _, err = s.DeleteArticle(a.admin, article.ID, 2); err != nil {
		t.Fatal(err)
	}
	if _, err = s.Article(a.sales, article.ID); err != NotFound {
		t.Fatal(err)
	}
	if _, err = s.DeleteFolder(a.admin, child.ID, 2); err != nil {
		t.Fatal(err)
	}
}

func TestKnowledgeFullTextAndSnippet(t *testing.T) {
	s, a := demo(t)
	first, err := s.SaveArticle(a.admin, "", ArticleInput{Title: "产地", Content: richTextFixture})
	if err != nil {
		t.Fatal(err)
	}
	second, err := s.SaveArticle(a.admin, "", ArticleInput{Title: "花园工厂", Content: "[]"})
	if err != nil {
		t.Fatal(err)
	}
	for _, q := range []string{"花园工厂 lot23", " 产地  浅烘    lot23 ", "风味", "花园工厂  浅烘花香"} {
		result, err := s.SearchKnowledge(a.sales, q)
		if err != nil || len(result.Hits) != 1 || result.Hits[0].ID != first.ID {
			t.Fatal(q, err, result)
		}
	}
	result, err := s.SearchKnowledge(a.sales, "花园工厂")
	if err != nil || len(result.Hits) != 2 || result.Hits[0].ID != second.ID || !strings.Contains(result.Hits[1].Snippet, "来自花园工厂 Lot23") {
		t.Fatal(err, result)
	}
	for _, q := range []string{" ", "hidden", "bold", "花园工厂 新品"} {
		result, err = s.SearchKnowledge(a.sales, q)
		if err != nil || result.Hits == nil || len(result.Hits) != 0 {
			t.Fatal(q, err, result)
		}
	}
	if _, err = s.SearchKnowledge(a.sales, strings.Repeat("香", 81)); err != InvalidInput {
		t.Fatal(err)
	}
	body := `[{"type":"paragraph","children":[{"type":"text","text":"` + strings.Repeat("豆", 260) + "独特庄园" + strings.Repeat("果", 230) + `"}]}]`
	if _, err = s.SaveArticle(a.admin, "", ArticleInput{Title: "回访", Content: body}); err != nil {
		t.Fatal(err)
	}
	result, err = s.SearchKnowledge(a.sales, "独特庄园")
	if err != nil || len(result.Hits) != 1 || !strings.Contains(result.Hits[0].Snippet, "独特庄园") || len([]rune(result.Hits[0].Snippet)) > 200 {
		t.Fatal(err, result)
	}
}

func TestKnowledgeEditorValidation(t *testing.T) {
	s, a := demo(t)
	var b bytes.Buffer
	if err := jpeg.Encode(&b, image.NewRGBA(image.Rect(0, 0, 1, 1)), nil); err != nil {
		t.Fatal(err)
	}
	img := `[{"type":"image","src":"data:image/jpeg;base64,` + base64.StdEncoding.EncodeToString(b.Bytes()) + `"}]`
	for _, valid := range []string{"[]", img, richTextFixture, `[{"type":"paragraph"},{"type":"paragraph","children":[{"type":"text","text":"hey\nthere\t!","bold":false}]}]`} {
		in := ArticleInput{Title: "测试", Content: valid}
		doc, err := s.SaveArticle(a.admin, "", in)
		if err != nil || doc.Content != valid {
			t.Fatal(valid, err)
		}
	}
	for _, invalid := range []string{"", "null", "[null]", "[] []", `[{"type":"paragraph","children":null}]`, `[{"type":"paragraph","children":[{"type":"text","bold":"true","text":"x"}]}]`,
		`[{"type":"paragraph","children":[{"type":"paragraph"}]}]`, `[{"type":"paragraph","children":[{"type":"text","text":""}]}]`, `[{"type":"image","src":"data:image/jpeg;base64,AAAA"}]`, `[{"type":"image","src":"https://example.org/picture.jpg"}]`, `[{"type":"paragraph","html":"script"}]`, `[{"type":"paragraph","type":"paragraph"}]`, `[{"type":"table","children":[]}]`, `[{"type":"table","children":[{"type":"row","children":[{"type":"cell"}]},{"type":"row","children":[{"type":"cell"},{"type":"cell"}]}]}]`,
		strings.Replace(richTextFixture, "https://example.org/hidden", "javascript:alert(1)", 1), strings.Replace(richTextFixture, "https://example.org/hidden", "//example.org", 1),
		strings.Replace(richTextFixture, "https://example.org/hidden", "https://", 1),
		strings.Replace(img, "image/jpeg", "image/svg+xml", 1),
	} {
		if _, err := s.SaveArticle(a.admin, "", ArticleInput{Title: "invalid", Content: invalid}); err != InvalidInput {
			t.Fatal(invalid, err)
		}
	}
	for _, bad := range []ArticleInput{{Title: strings.Repeat("文", 121), Content: "[]"}, {Title: " ", Content: "[]"}, {Title: "test", Content: "[]", Version: 1}, {Title: "test", Content: "[]" + strings.Repeat(" ", 2800000)}} {
		if _, err := s.SaveArticle(a.admin, "", bad); err != InvalidInput {
			t.Fatal(err)
		}
	}
}

func TestKnowledgeEncryptedRestart(t *testing.T) {
	t.Setenv(testKeyEnv, randomKey(t))
	t.Setenv("CAFE_RUNTIME", "staging")
	src := filepath.Join(t.TempDir(), "state.enc")
	demo, err := OpenDemo(src)
	if err != nil {
		t.Fatal(err)
	}
	admin := demo.data.Users[AdminID]
	initial, err := demo.SaveArticle(admin, "", ArticleInput{Title: "首批资料", Content: richTextFixture})
	if err != nil {
		t.Fatal(err)
	}
	s, db, err := OpenShowcase(src)
	if err != nil {
		t.Fatal(err)
	}
	site, err := s.Article(admin, initial.ID)
	if err != nil || site != initial {
		t.Fatal(err, site)
	}
	folder, err := s.SaveFolder(admin, "", FolderInput{Name: "Internal"})
	if err != nil {
		t.Fatal(err)
	}
	saved, err := s.SaveArticle(admin, initial.ID, ArticleInput{Title: "新产地", FolderID: folder.ID, Content: strings.ReplaceAll(initial.Content, "Lot23", "Lot2028"), Version: 1})
	if err != nil {
		t.Fatal(err)
	}
	if err = db.Close(); err != nil {
		t.Fatal(err)
	}
	for _, path := range []string{src, filepath.Join(filepath.Dir(src), showcaseFile)} {
		data, err := os.ReadFile(path)
		if err != nil || bytes.Contains(data, []byte("花园工厂")) || bytes.Contains(data, []byte("Lot2028")) || bytes.Contains(data, []byte("首批资料")) || bytes.Contains(data, []byte("新产地")) {
			t.Fatal(path, err)
		}
	}
	service, db, err := OpenShowcase(src)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	found, err := service.Article(admin, saved.ID)
	if err != nil || found != saved {
		t.Fatal(found, err)
	}
	hits, err := service.SearchKnowledge(admin, "Lot2028")
	if err != nil || len(hits.Hits) != 1 || hits.Hits[0].FolderID != folder.ID {
		t.Fatal(err, hits)
	}
}

func TestKnowledgeShowcaseIsolatedBodiesAndAtomicRollback(t *testing.T) {
	t.Setenv(testKeyEnv, randomKey(t))
	t.Setenv("CAFE_RUNTIME", "staging")
	src := filepath.Join(t.TempDir(), "state.enc")
	if _, err := OpenDemo(src); err != nil {
		t.Fatal(err)
	}
	s, db, err := OpenShowcase(src)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	admin, _ := s.User(AdminID)
	// Upgrade a pre-library database. A non-article write should keep existing
	// sealed documents intact and a failed body write must not publish metadata.
	in := ArticleInput{Title: "Manual", Content: richTextFixture}
	one, err := s.SaveArticle(admin, "", in)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = db.Exec("CREATE TRIGGER deny_update BEFORE UPDATE ON knowledge_articles BEGIN SELECT RAISE(ABORT,'deny'); END"); err != nil {
		t.Fatal(err)
	}
	f, err := s.SaveFolder(admin, "", FolderInput{Name: "Origin"})
	if err != nil {
		t.Fatal(err)
	}
	two, err := s.SaveArticle(admin, "", in)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = s.DeleteArticle(admin, two.ID, 1); err != nil {
		t.Fatal(err)
	}
	in.Title, in.FolderID, in.Version, in.Content = "Changed", f.ID, 1, "[]"
	if _, err = s.SaveArticle(admin, one.ID, in); err != InternalError {
		t.Fatal(err)
	}
	found, err := s.Article(admin, one.ID)
	if err != nil || found != one {
		t.Fatal("lost original", err)
	}
	hits, err := s.SearchKnowledge(admin, "Lot23")
	if err != nil || len(hits.Hits) != 1 || hits.Hits[0].ID != one.ID {
		t.Fatal("stale index", err)
	}
	var count int
	if err = db.QueryRow("SELECT count(*) FROM knowledge_articles").Scan(&count); err != nil || count != 1 {
		t.Fatal("document count", count, err)
	}
	if err = db.Close(); err != nil {
		t.Fatal(err)
	}
	reopened, db, err := OpenShowcase(src)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	found, err = reopened.Article(admin, one.ID)
	if err != nil || found != one {
		t.Fatal("rollback failed", err)
	}
	if _, err = db.Exec("DELETE FROM knowledge_articles"); err != nil {
		t.Fatal(err)
	}
	if err = db.Close(); err != nil {
		t.Fatal(err)
	}
	if _, db, err := OpenShowcase(src); err == nil {
		db.Close()
		t.Fatal("missing knowledge body silently accepted")
	}
}
