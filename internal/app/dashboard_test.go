package app

import (
	"encoding/json"
	"testing"
)

func TestQuicklinkTemplateValidation(t *testing.T) {
	for _, tc := range []struct {
		name, code, url string
		valid           bool
	}{
		{"fixed", "WEB", "https://example.test/", true},
		{"fixed short code", "AB", "https://example.test/", false},
		{"fixed hyphen", "AB-", "https://example.test/", false},
		{"path template", "AB-", "https://jira.example.test/browse/AB-%s", true},
		{"query template", "NPM", "https://www.npmjs.com/search?q=%s", true},
		{"digit first", "3PM", "https://example.test/?q=%s", false},
		{"repeated query", "NPM", "https://example.test/%s?q=%s", false},
		{"host query", "NPM", "https://%s.example.test/", false},
		{"credentials", "NPM", "https://user:pass@example.test/?q=%s", false},
		{"non HTTP scheme", "NPM", "ftp://example.test/?q=%s", false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			err := validateQuicklink(Quicklink{Code: tc.code, URL: tc.url})
			if (err == nil) != tc.valid {
				t.Fatalf("valid = %t, got error %v", tc.valid, err)
			}
		})
	}
}

func TestLegacyQuicklinkTemplates(t *testing.T) {
	for _, data := range []string{
		`{"id":"jira","name":"Jira","kind":"ticket","code":"AB","url":"https://jira.example.test/browse/{query}"}`,
		`{"id":"jira","name":"Jira","code":"AB-","url":"https://jira.example.test/browse/AB-{query}"}`,
	} {
		var link Quicklink
		if err := json.Unmarshal([]byte(data), &link); err != nil {
			t.Fatal(err)
		}
		want := Quicklink{ID: "jira", Name: "Jira", Code: "AB-", URL: "https://jira.example.test/browse/AB-%s"}
		if link != want {
			t.Fatalf("got %#v, want %#v", link, want)
		}
	}
}
