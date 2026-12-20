package commerce

import (
	"crypto/cipher"
	"database/sql"
	"encoding/json"
)

// Standalone snapshots contain the entire document. SQLite stores the encrypted
// summary index in the normal snapshot and encrypts each body separately. Both
// are committed in the same transaction. An order does not rewrite every JPEG.
func (k *knowledgeState) persist(tx *sql.Tx, key cipher.AEAD, previous knowledgeState) error {
	if len(previous.Articles) == 0 && len(k.Articles) > 0 {
		if _, err := tx.Exec("CREATE TABLE IF NOT EXISTS knowledge_articles(id TEXT PRIMARY KEY, sealed BLOB NOT NULL)"); err != nil {
			return err
		}
	}
	for id := range previous.Articles {
		if _, ok := k.Articles[id]; !ok {
			if _, err := tx.Exec("DELETE FROM knowledge_articles WHERE id=?", id); err != nil {
				return err
			}
		}
	}
	for id, summary := range k.Articles {
		if previous.Articles[id].Version == summary.Version {
			continue
		}
		payload, err := sealedSnapshot(key, KnowledgeArticle{summary, k.Contents[id]})
		if err != nil {
			return err
		}
		if _, err = tx.Exec("INSERT INTO knowledge_articles(id,sealed) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET sealed=excluded.sealed", id, payload); err != nil {
			return err
		}
	}
	return nil
}

func (k *knowledgeState) load(db *sql.DB, key cipher.AEAD) error {
	if len(k.Articles) == 0 {
		return nil
	}
	rows, err := db.Query("SELECT id,sealed FROM knowledge_articles")
	if err != nil {
		return err
	}
	defer rows.Close()
	k.Contents = make(map[string]string, len(k.Articles))
	for rows.Next() {
		var id string
		var sealed []byte
		if err = rows.Scan(&id, &sealed); err != nil {
			return err
		}
		raw, err := openSnapshot(key, sealed)
		if err != nil {
			return err
		}
		var doc KnowledgeArticle
		err = json.Unmarshal(raw, &doc)
		clear(raw)
		// Authenticated metadata in both records must agree: mismatched, missing
		// and stale document bodies cannot silently populate the wrong article.
		summary, ok := k.Articles[id]
		if err != nil || !ok || summary != doc.ArticleSummary {
			return badStore
		}
		k.Contents[id] = doc.Content
	}
	if err = rows.Err(); err != nil {
		return err
	}
	return k.reindex()
}

func (k *knowledgeState) reindex() error {
	if len(k.Contents) != len(k.Articles) {
		return errSnapshot
	}
	if len(k.Articles) == 0 {
		return nil
	}
	k.index = make(map[string]string, len(k.Articles))
	for id := range k.Articles {
		text, valid := documentText(k.Contents[id])
		if !valid {
			return errSnapshot
		}
		k.index[id] = text
	}
	return nil
}
