package app

import (
	"fmt"
	"slices"
	"testing"
)

func TestTagMergeAndRenameUpdateBookmarks(t *testing.T) {
	store, server := fixture(t)
	session := signedIn(t, server)
	makeBookmark := func(url string, tags []string, archived bool) Bookmark {
		t.Helper()
		b, err := store.Save(0, BookmarkInput{URL: &url, Tags: &tags, Archived: &archived}, false)
		if err != nil {
			t.Fatal(err)
		}
		return b
	}
	sourceOnly := makeBookmark("https://source.example", []string{"selfhosted", "other"}, false)
	overlap := makeBookmark("https://overlap.example", []string{"selfhosted", "self-hosting"}, true)
	targetOnly := makeBookmark("https://target.example", []string{"self-hosting"}, false)
	source, err := store.AddTag("selfhosted")
	if err != nil {
		t.Fatal(err)
	}
	target, err := store.AddTag("self-hosting")
	if err != nil {
		t.Fatal(err)
	}
	expectStatus(t, request(server, "POST", "/api/orbia/tag-change", "{}", true), 401)
	expectStatus(t, session("POST", "/api/orbia/tag-change", fmt.Sprintf(`{"id":%d,"source":"selfhosted","name":"#Self-Hosting"}`, source.ID), ""), 400)
	merge := session("POST", "/api/orbia/tag-change", fmt.Sprintf(`{"id":%d,"source":"selfhosted","name":"#Self-Hosting","merge":true}`, source.ID), "")
	expectStatus(t, merge, 200)
	if object(t, merge)["name"] != "self-hosting" {
		t.Fatal(merge.Body.String())
	}
	expectStatus(t, request(server, "GET", fmt.Sprintf("/api/tags/%d", source.ID), "", true), 404)
	unchangedTarget := request(server, "GET", fmt.Sprintf("/api/tags/%d", target.ID), "", true)
	expectStatus(t, unchangedTarget, 200)
	if object(t, unchangedTarget)["count"] != float64(3) {
		t.Fatal(unchangedTarget.Body.String())
	}
	for _, entry := range []struct {
		before Bookmark
		tags   []string
	}{{sourceOnly, []string{"other", "self-hosting"}}, {overlap, []string{"self-hosting"}}, {targetOnly, []string{"self-hosting"}}} {
		after, err := store.Get(entry.before.ID)
		if err != nil || !slices.Equal(after.Tags, entry.tags) || after.Archived != entry.before.Archived {
			t.Fatalf("bookmark after merge: %+v, error: %v", after, err)
		}
		expectModified := entry.before.ID != targetOnly.ID
		if (after.Modified > entry.before.Modified) != expectModified {
			t.Fatalf("modified date for %s: %s to %s", after.URL, entry.before.Modified, after.Modified)
		}
	}
	rename := session("POST", "/api/orbia/tag-change", fmt.Sprintf(`{"id":%d,"source":"self-hosting","name":"#Selbst Gehostet"}`, target.ID), "")
	expectStatus(t, rename, 200)
	newTag := request(server, "GET", fmt.Sprintf("/api/tags/%d", target.ID), "", true)
	expectStatus(t, newTag, 200)
	if object(t, newTag)["name"] != "selbst-gehostet" {
		t.Fatal(newTag.Body.String())
	}
	for _, bookmark := range []Bookmark{sourceOnly, overlap, targetOnly} {
		after, err := store.Get(bookmark.ID)
		if err != nil || !slices.Contains(after.Tags, "selbst-gehostet") || slices.Contains(after.Tags, "self-hosting") {
			t.Fatalf("bookmark after rename: %+v, error: %v", after, err)
		}
	}
}
