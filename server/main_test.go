package main

import (
	"bufio"
	"encoding/json"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"reflect"
	"regexp"
	"strings"
	"testing"
)

const sample = `{"canvas":{"version":"7","objects":[]},"label":{"width":10,"height":20},"title":"a"}`

type env struct {
	t    *testing.T
	dir  string
	http *httptest.Server
}

func setup(t *testing.T) *env {
	e := &env{t: t, dir: t.TempDir()}
	os.MkdirAll(filepath.Join(e.dir, "dist", "assets"), 0o755)
	for name, content := range map[string]string{"dist/index.html": "<p>index</p>", "dist/assets/app.abc.js": "1", "secret.txt": "secret"} {
		if err := os.WriteFile(filepath.Join(e.dir, name), []byte(content), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	e.start()
	t.Cleanup(func() { e.http.Close() })
	return e
}

func (e *env) start() {
	handler, err := newHandler(filepath.Join(e.dir, "data"), filepath.Join(e.dir, "dist"))
	if err != nil {
		e.t.Fatal(err)
	}
	e.http = httptest.NewServer(handler)
}

// call sends the path exactly as written: http.Client would refuse or rewrite some of them.
func (e *env) call(method, path, body string, contentType ...string) (*http.Response, string) {
	e.t.Helper()
	conn, err := net.Dial("tcp", e.http.Listener.Addr().String())
	if err != nil {
		e.t.Fatal(err)
	}
	defer conn.Close()

	req, _ := http.NewRequest(method, e.http.URL, strings.NewReader(body))
	req.URL.Opaque = path
	req.Close = true
	if body != "" {
		req.Header.Set("Content-Type", append(contentType, "application/json")[0])
	}
	if err := req.Write(conn); err != nil {
		e.t.Fatal(err)
	}
	res, err := http.ReadResponse(bufio.NewReader(conn), req)
	if err != nil {
		e.t.Fatal(err)
	}
	text, err := io.ReadAll(res.Body)
	if err != nil {
		e.t.Fatal(err)
	}
	return res, string(text)
}

func (e *env) status(want int, method, path, body string) {
	e.t.Helper()
	if res, _ := e.call(method, path, body); res.StatusCode != want {
		e.t.Errorf("%s %s %.60q: status %d, want %d", method, path, body, res.StatusCode, want)
	}
}

func (e *env) list() []map[string]any {
	e.t.Helper()
	res, text := e.call("GET", "/api/labels", "")
	if res.Header.Get("Cache-Control") != "no-store" {
		e.t.Error("list is cacheable")
	}
	var labels []map[string]any
	if err := json.Unmarshal([]byte(text), &labels); err != nil {
		e.t.Fatal(err, text)
	}
	return labels
}

func (e *env) create(body string) string {
	e.t.Helper()
	res, text := e.call("POST", "/api/labels", body)
	var created struct{ ID string }
	if err := json.Unmarshal([]byte(text), &created); err != nil || res.StatusCode != 201 {
		e.t.Fatal(res.StatusCode, text)
	}
	return created.ID
}

func expected(t *testing.T, id, title string) []map[string]any {
	var want map[string]any
	if err := json.Unmarshal([]byte(sample), &want); err != nil {
		t.Fatal(err)
	}
	want["id"], want["title"] = id, title
	return []map[string]any{want}
}

func (e *env) files() []os.DirEntry {
	files, err := os.ReadDir(filepath.Join(e.dir, "data", "labels"))
	if err != nil {
		e.t.Fatal(err)
	}
	return files
}

func TestCRUD(t *testing.T) {
	e := setup(t)
	id := e.create(strings.Replace(sample, "{", `{"id":"../../evil",`, 1))
	if !regexp.MustCompile(`^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$`).MatchString(id) {
		t.Fatal("not a v4 UUID:", id)
	}
	if stored, _ := os.ReadFile(filepath.Join(e.dir, "data", "labels", id+".json")); strings.Contains(string(stored), "evil") {
		t.Error("client id was stored")
	}

	e.http.Close()
	e.start()

	if got := e.list(); !reflect.DeepEqual(got, expected(t, id, "a")) {
		t.Error(got)
	}
	e.status(204, "PUT", "/api/labels/"+id, strings.Replace(sample, `"a"}`, `"b","id":"x"}`, 1))
	if got := e.list(); !reflect.DeepEqual(got, expected(t, id, "b")) {
		t.Error(got)
	}

	e.status(204, "DELETE", "/api/labels/"+id, "")
	if got := e.list(); got == nil || len(got) != 0 {
		t.Error(got)
	}
	e.status(404, "DELETE", "/api/labels/"+id, "")
	e.status(404, "PUT", "/api/labels/"+id, sample)
	if files := e.files(); len(files) != 0 {
		t.Error(files)
	}
}

func TestBadRequests(t *testing.T) {
	e := setup(t)
	for _, body := range []string{
		"{",
		"null",
		"[]",
		`{"label":{"width":10,"height":20}}`,
		strings.Replace(sample, "10", `"10"`, 1),
		strings.Replace(sample, "10", "0", 1),
		strings.Replace(sample, "10", "null", 1),
		strings.Replace(sample, "[]", "{}", 1),
	} {
		e.status(400, "POST", "/api/labels", body)
	}

	if res, _ := e.call("POST", "/api/labels", sample, "text/plain"); res.StatusCode != 415 {
		t.Error(res.StatusCode)
	}
	if res, text := e.call("POST", "/api/labels", strings.Repeat("x", bodyLimit+1)); res.StatusCode != 413 || text != `{"error":"Label is too large"}` {
		t.Error(res.StatusCode, text)
	}
	for _, c := range [][3]string{
		{"PATCH", "/api/labels", "GET, POST"},
		{"HEAD", "/api/labels", "GET, POST"},
		{"GET", "/api/labels/00000000-0000-4000-8000-000000000000", "PUT, DELETE"},
		{"POST", "/index.html", "GET, HEAD"},
	} {
		res, _ := e.call(c[0], c[1], "")
		if res.StatusCode != 405 || res.Header.Get("Allow") != c[2] || res.Header.Get("Content-Type") != "application/json" {
			t.Error(c, res.StatusCode, res.Header)
		}
	}
	for _, path := range []string{"/api", "/api/", "/api/nope", "/api/labels/", "/api/labels/nope", "/api//labels"} {
		res, _ := e.call("GET", path, "")
		if res.StatusCode != 404 || res.Header.Get("Content-Type") != "application/json" {
			t.Error(path, res.StatusCode, res.Header)
		}
	}
	if got := e.list(); len(got) != 0 {
		t.Error(got)
	}
}

func TestAbortedUpload(t *testing.T) {
	e := setup(t)
	conn, err := net.Dial("tcp", e.http.Listener.Addr().String())
	if err != nil {
		t.Fatal(err)
	}
	io.WriteString(conn, "POST /api/labels HTTP/1.1\r\nHost: x\r\nContent-Type: application/json\r\nContent-Length: 1000\r\n\r\n{")
	conn.Close()
	e.http.Close() // waits for the handler
	e.start()
	if got := e.list(); len(got) != 0 || len(e.files()) != 0 {
		t.Error(got, e.files())
	}
}

func TestSkipsAndKeepsBadFiles(t *testing.T) {
	e := setup(t)
	labels := filepath.Join(e.dir, "data", "labels")
	corrupt := filepath.Join(labels, "00000000-0000-4000-8000-000000000000.json")
	os.WriteFile(corrupt, []byte("{not json"), 0o644)
	os.Mkdir(filepath.Join(labels, "00000000-0000-4000-8000-000000000001.json"), 0o755) // unreadable
	os.WriteFile(filepath.Join(labels, ".00000000-0000-4000-8000-000000000002.x.tmp"), []byte(sample), 0o644)

	id := e.create(sample)
	if got := e.list(); !reflect.DeepEqual(got, expected(t, id, "a")) {
		t.Error(got)
	}
	if _, err := os.Stat(corrupt); err != nil {
		t.Error(err)
	}
}

func TestFailedWriteLeavesNoTempFile(t *testing.T) {
	e := setup(t)
	id := "00000000-0000-4000-8000-000000000000"
	os.Mkdir(filepath.Join(e.dir, "data", "labels", id+".json"), 0o755) // rename onto a directory fails
	e.status(500, "PUT", "/api/labels/"+id, sample)
	if files := e.files(); len(files) != 1 {
		t.Error(files)
	}
}

func TestStatic(t *testing.T) {
	e := setup(t)
	res, text := e.call("GET", "/", "")
	if text != "<p>index</p>" || res.Header.Get("Content-Type") != "text/html; charset=utf-8" ||
		res.Header.Get("Cache-Control") != "no-cache" || res.Header.Get("X-Content-Type-Options") != "nosniff" {
		t.Error(text, res.Header)
	}
	e.status(200, "GET", "/index.html", "")

	res, _ = e.call("GET", "/assets/app.abc.js?v=1", "")
	if res.Header.Get("Content-Type") != "text/javascript; charset=utf-8" || res.Header.Get("Cache-Control") != "public, max-age=31536000, immutable" {
		t.Error(res.Header)
	}
	if res, text := e.call("HEAD", "/", ""); text != "" || res.ContentLength != 12 {
		t.Error(res.ContentLength, text)
	}

	for _, path := range []string{"/../secret.txt", "/%2e%2e/secret.txt", "/..%2fsecret.txt", "/assets/../../secret.txt", "/%00", "/assets", "/missing", "/index.html/"} {
		e.status(404, "GET", path, "")
	}
	for _, path := range []string{"/api/labels/../../secret.txt", "/api/labels/..%2f..%2fsecret"} {
		e.status(404, "DELETE", path, "")
	}
	// net/http rejects a malformed escape before any handler runs
	e.status(400, "DELETE", "/api/labels/%E0%A4%A", "")
	e.status(400, "GET", "/%E0%A4%A", "")
	if _, err := os.Stat(filepath.Join(e.dir, "secret.txt")); err != nil {
		t.Error(err)
	}
}
