package handlers

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"slices"
	"testing"

	"imagehost/database"

	"github.com/gin-gonic/gin"
)

func TestRandomImageNSFW(t *testing.T) {
	dir := t.TempDir()
	db, err := database.Init(filepath.Join(dir, "images.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	router := gin.New()
	router.GET("/api/random", New(db, nil).RandomImage)

	add := func(name string, tags ...string) int64 {
		t.Helper()
		path := filepath.Join(dir, name)
		if err := os.WriteFile(path, []byte(name), 0600); err != nil {
			t.Fatal(err)
		}
		id, err := db.InsertImage(&database.Image{Filename: name, WebpPath: path, OrigPath: path})
		if err != nil {
			t.Fatal(err)
		}
		if _, err := db.SetImageTags(id, tags); err != nil {
			t.Fatal(err)
		}
		return id
	}
	get := func(query string, status int) *httptest.ResponseRecorder {
		t.Helper()
		rec := httptest.NewRecorder()
		router.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/random"+query, nil))
		if rec.Code != status {
			t.Fatalf("%q: got HTTP %d, want %d: %s", query, rec.Code, status, rec.Body)
		}
		return rec
	}
	checkJSON := func(query string, want ...int64) {
		t.Helper()
		var result struct{ Images []imageResp }
		if err := json.Unmarshal(get(query, http.StatusOK).Body.Bytes(), &result); err != nil {
			t.Fatal(err)
		}
		var got []int64
		for _, img := range result.Images {
			got = append(got, img.ID)
		}
		slices.Sort(got)
		slices.Sort(want)
		if !slices.Equal(got, want) {
			t.Errorf("%q: got IDs %v, want %v", query, got, want)
		}
	}

	private := add("restricted.webp", "NsFw", "nature")
	get("", http.StatusNotFound)
	get("?tag=nature&format=original", http.StatusNotFound)
	get("?json=1&count=3", http.StatusNotFound)
	get("?format=json&tag=nature", http.StatusNotFound)
	if body := get("?tag=nsfw", http.StatusOK).Body.String(); body != "restricted.webp" {
		t.Errorf("tag=nsfw returned %q", body)
	}

	regular := add("regular.webp", "nature", "nsfw-ish")
	untagged := add("untagged.webp")
	other := add("other.webp", "NSFW", "city")
	checkJSON("?format=json&count=2", regular, untagged)
	checkJSON("?json=1&tag=nature&count=3", regular, regular, regular)
	checkJSON("?format=json&tag=NSFW&count=2", private, other)
	checkJSON("?format=json&tags=nature,nsfw&count=2", private, private)
	checkJSON("?format=json&tag=nsfw-ish", regular)
	get("?format=json&tags=NSFW,missing", http.StatusNotFound)

	// Excluding the only eligible ID triggers the file-mode retry.
	query := fmt.Sprintf("?tag=nature&exclude=%d", regular)
	if body := get(query, http.StatusOK).Body.String(); body != "regular.webp" {
		t.Errorf("file retry returned %q", body)
	}
}
