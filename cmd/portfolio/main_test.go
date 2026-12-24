package main

import (
	"net/http"
	"net/http/httptest"
	"regexp"
	"testing"
)

func get(t *testing.T, h http.Handler, p, enc string) *httptest.ResponseRecorder {
	t.Helper()
	r := httptest.NewRequest("GET", p, nil)
	r.Header.Set("Accept-Encoding", enc)
	w := httptest.NewRecorder()
	h.ServeHTTP(w, r)
	return w
}

func TestServes(t *testing.T) {
	assets, err := load()
	if err != nil {
		t.Fatal(err)
	}
	h := handler(assets)
	for p, want := range map[string]int{"/": 200, "/healthz": 200, "/race.js": 200, "/style.css": 200, "/nope": 404} {
		if got := get(t, h, p, "").Code; got != want {
			t.Errorf("%s: got %d, want %d", p, got, want)
		}
	}
	if enc := get(t, h, "/", "gzip").Header().Get("Content-Encoding"); enc != "gzip" {
		t.Errorf("index not gzipped: %q", enc)
	}
	if ct := get(t, h, "/fonts/anybody.woff2", "gzip").Header(); ct.Get("Content-Type") != "font/woff2" || ct.Get("Content-Encoding") != "" {
		t.Errorf("font headers: %v", ct)
	}
}

// Every local file the page or stylesheet points at must be embedded.
func TestLocalLinksExist(t *testing.T) {
	assets, _ := load()
	re := regexp.MustCompile(`(?:href="|src="|url\()(/[^"#)]*)`)
	for _, f := range []string{"/index.html", "/style.css"} {
		for _, m := range re.FindAllSubmatch(assets[f].body, -1) {
			if _, ok := assets[string(m[1])]; !ok {
				t.Errorf("%s links to missing %s", f, m[1])
			}
		}
	}
}
