package app

import (
	"net/http"

	"orbia/internal/sqlite"
)

type tagChange struct {
	ID     int64  `json:"id"`
	Source string `json:"source"`
	Name   string `json:"name"`
	Merge  bool   `json:"merge"`
}

func (s *Server) changeTag(w http.ResponseWriter, r *http.Request) {
	if r.Method != "POST" {
		w.WriteHeader(405)
		return
	}
	var change tagChange
	if err := decode(w, r, &change, 4096); err != nil {
		writeError(w, 400, "Invalid tag JSON.")
		return
	}
	name, err := s.store.changeTag(change)
	if err != nil {
		respondError(w, err)
		return
	}
	writeJSON(w, 200, map[string]string{"source": change.Source, "name": name})
}

func (s *Store) changeTag(change tagChange) (string, error) {
	name, err := normalizeTag(change.Name)
	if err != nil {
		return "", err
	}
	err = s.DB.Write(func(c *sqlite.Conn) error {
		source, err := c.Query("SELECT name FROM tags WHERE id=?", change.ID)
		if err != nil {
			return err
		}
		if len(source) == 0 || source[0].Text("name") != change.Source {
			return ValidationError{"tag_source", "The source tag has changed. Reload the tag list."}
		}
		if name == change.Source {
			return nil
		}
		target, err := c.Query("SELECT id FROM tags WHERE name=?", name)
		if err != nil {
			return err
		}
		if (len(target) > 0) != change.Merge {
			return ValidationError{"tag_target", "The target tag has changed. Review the change and try again."}
		}
		if _, err := c.Exec("UPDATE bookmarks SET date_modified=? WHERE id IN (SELECT bookmark_id FROM bookmark_tags WHERE tag_id=?)", now(), change.ID); err != nil {
			return err
		}
		if len(target) == 0 {
			if _, err := c.Exec("UPDATE tags SET name=? WHERE id=?", name, change.ID); err != nil {
				return err
			}
		} else {
			if _, err := c.Exec(`INSERT INTO bookmark_tags(bookmark_id,tag_id) SELECT bookmark_id,? FROM bookmark_tags WHERE tag_id=? ON CONFLICT(bookmark_id,tag_id) DO NOTHING`, target[0].Int("id"), change.ID); err != nil {
				return err
			}
			if _, err := c.Exec("DELETE FROM tags WHERE id=?", change.ID); err != nil {
				return err
			}
		}
		return nil
	})
	return name, err
}
