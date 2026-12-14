package app

import (
	"encoding/json"
	"errors"
	"regexp"
	"strings"

	"orbia/internal/sqlite"
)

type Quicklink struct {
	ID   string `json:"id"`
	Name string `json:"name"`
	Code string `json:"code"`
	URL  string `json:"url"`
}

const queryPlaceholder = "%s"

func (l *Quicklink) UnmarshalJSON(data []byte) error {
	type fields Quicklink
	var entry struct {
		fields
		Kind string `json:"kind"`
	}
	if err := json.Unmarshal(data, &entry); err != nil {
		return err
	}
	entry.URL = strings.ReplaceAll(entry.URL, "{query}", queryPlaceholder)
	// Earlier versions stored the project key separately from the ticket URL.
	if entry.Kind == "ticket" && strings.Contains(entry.URL, queryPlaceholder) {
		entry.Code += "-"
		entry.URL = strings.Replace(entry.URL, queryPlaceholder, entry.Code+queryPlaceholder, 1)
	}
	*l = Quicklink(entry.fields)
	return nil
}

type Group struct {
	ID    string      `json:"id"`
	Name  string      `json:"name"`
	Color string      `json:"color"`
	Links []Quicklink `json:"links"`
}
type Page struct {
	ID     string  `json:"id"`
	Name   string  `json:"name"`
	Groups []Group `json:"groups"`
}
type Dashboard struct {
	Revision int64  `json:"revision"`
	Pages    []Page `json:"pages"`
}

var codePattern = regexp.MustCompile(`^[A-Z0-9]{3}$`)
var quicklinkPrefixPattern = regexp.MustCompile(`^[A-Z][A-Z0-9]{0,15}-?$`)
var quicklinkTemplateAuthority = regexp.MustCompile(`^https?://[^/?#\\]+[/?#]`)
var colorPattern = regexp.MustCompile(`^#[0-9a-fA-F]{6}$`)

func validateQuicklink(l Quicklink) error {
	if strings.Contains(l.URL, queryPlaceholder) {
		if !quicklinkPrefixPattern.MatchString(l.Code) {
			return ValidationError{"code", "Use up to 16 letters or digits, starting with a letter and optionally ending with a hyphen."}
		}
		authority := quicklinkTemplateAuthority.FindStringIndex(l.URL)
		if strings.Count(l.URL, queryPlaceholder) != 1 || authority == nil || !strings.Contains(l.URL[authority[1]:], queryPlaceholder) {
			return ValidationError{"url", "Place %s once after the host in the URL template."}
		}
	} else if !codePattern.MatchString(l.Code) {
		return ValidationError{"code", "Use a three-character A–Z / 0–9 code."}
	}
	// Validate a concrete URL because the placeholder is not a percent escape.
	_, err := validURL(strings.Replace(l.URL, queryPlaceholder, "xx", 1))
	return err
}

func validateDashboard(d Dashboard) error {
	if len(d.Pages) < 1 || len(d.Pages) > 9 {
		return ValidationError{"pages", "Between 1 and 9 dashboard pages are required."}
	}
	ids := map[string]bool{}
	checkID := func(id string) error {
		if id == "" || len(id) > 80 || ids[id] {
			return ValidationError{"id", "IDs must be present and globally unique."}
		}
		ids[id] = true
		return nil
	}
	for _, p := range d.Pages {
		if e := checkID(p.ID); e != nil {
			return e
		}
		if strings.TrimSpace(p.Name) == "" || len(p.Name) > 80 {
			return ValidationError{"name", "A page needs a name of at most 80 bytes."}
		}
		if p.Groups == nil {
			return ValidationError{"groups", "Groups must be an array."}
		}
		if len(p.Groups) > 6 {
			return ValidationError{"groups", "At most six groups per page."}
		}
		codes := map[string]bool{}
		for _, g := range p.Groups {
			if e := checkID(g.ID); e != nil {
				return e
			}
			if strings.TrimSpace(g.Name) == "" || len(g.Name) > 80 || !colorPattern.MatchString(g.Color) {
				return ValidationError{"groups", "A group needs a name and a hex color."}
			}
			if g.Links == nil {
				return ValidationError{"links", "Links must be an array."}
			}
			if len(g.Links) > 100 {
				return ValidationError{"links", "At most 100 links per group."}
			}
			for _, l := range g.Links {
				if e := checkID(l.ID); e != nil {
					return e
				}
				if codes[l.Code] {
					return ValidationError{"code", "Use a unique code per page."}
				}
				codes[l.Code] = true
				if strings.TrimSpace(l.Name) == "" || len(l.Name) > 200 {
					return ValidationError{"name", "A link needs a name of at most 200 bytes."}
				}
				if e := validateQuicklink(l); e != nil {
					return e
				}
			}
		}
	}
	return nil
}
func (s *Store) Dashboard() (d Dashboard, err error) {
	err = s.DB.Read(func(c *sqlite.Conn) error {
		r, e := c.Query("SELECT revision,payload FROM dashboard WHERE id=1")
		if e != nil {
			return e
		}
		if len(r) == 0 {
			return errors.New("missing dashboard")
		}
		if e = json.Unmarshal([]byte(r[0].Text("payload")), &d); e != nil {
			return e
		}
		d.Revision = r[0].Int("revision")
		return nil
	})
	return
}
func (s *Store) SaveDashboard(d Dashboard) (Dashboard, error) {
	if e := validateDashboard(d); e != nil {
		return d, e
	}
	e := s.DB.Write(func(c *sqlite.Conn) error {
		r, e := c.Query("SELECT revision FROM dashboard WHERE id=1")
		if e != nil {
			return e
		}
		if d.Revision != r[0].Int("revision") {
			return ErrConflict
		}
		d.Revision++
		raw, e := json.Marshal(d)
		if e != nil {
			return e
		}
		_, e = c.Exec("UPDATE dashboard SET revision=?,payload=? WHERE id=1", d.Revision, string(raw))
		return e
	})
	return d, e
}
func defaultDashboard() Dashboard {
	groups := []Group{
		{ID: "shopping", Name: "Shopping", Color: "#36d8d3", Links: []Quicklink{
			{ID: "amz", Name: "Amazon", Code: "AMZ", URL: "https://www.amazon.com/"},
			{ID: "eby", Name: "eBay", Code: "EBY", URL: "https://www.ebay.com/"},
		}},
		{ID: "work", Name: "Work", Color: "#88d9ae", Links: []Quicklink{
			{ID: "gml", Name: "Gmail", Code: "GML", URL: "https://mail.google.com/"},
			{ID: "git", Name: "GitHub", Code: "GIT", URL: "https://github.com/"},
			{ID: "fig", Name: "Figma", Code: "FIG", URL: "https://www.figma.com/"},
			{ID: "not", Name: "Notion", Code: "NOT", URL: "https://www.notion.com/"},
		}},
		{ID: "travel", Name: "Travel", Color: "#8abcf4", Links: []Quicklink{
			{ID: "bkg", Name: "Booking.com", Code: "BKG", URL: "https://www.booking.com/"},
		}},
	}
	return Dashboard{Revision: 1, Pages: []Page{{ID: "home", Name: "Home", Groups: groups}}}
}
