// Static file server + label library API. There is no login, so it listens on localhost unless HOST says otherwise.
package main

import (
	"cmp"
	"context"
	"crypto/rand"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"log"
	"net"
	"net/http"
	"os"
	"os/signal"
	"path"
	"regexp"
	"runtime/debug"
	"strings"
	"syscall"
	"time"
)

const bodyLimit = 16 << 20

var uuidPattern = regexp.MustCompile(`^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$`)

// A scratch image has no /etc/mime.types, so nothing here relies on the system table.
var mimeTypes = map[string]string{
	".html":        "text/html; charset=utf-8",
	".js":          "text/javascript; charset=utf-8",
	".mjs":         "text/javascript; charset=utf-8",
	".css":         "text/css; charset=utf-8",
	".json":        "application/json",
	".svg":         "image/svg+xml",
	".png":         "image/png",
	".ico":         "image/x-icon",
	".jpg":         "image/jpeg",
	".woff":        "font/woff",
	".woff2":       "font/woff2",
	".ttf":         "font/ttf",
	".otf":         "font/otf",
	".wasm":        "application/wasm",
	".webmanifest": "application/manifest+json",
	".xml":         "application/xml",
	".txt":         "text/plain; charset=utf-8",
}

// Only the top level is decoded: values stay raw, so unknown fields survive and the canvas is not expanded.
type label = map[string]json.RawMessage

// isArray records the kind of a JSON value without copying it.
type isArray bool

func (a *isArray) UnmarshalJSON(value []byte) error {
	*a = value[0] == '['
	return nil
}

type server struct {
	labels    *os.Root
	staticDir string
}

func sendJSON(w http.ResponseWriter, status int, data any) {
	body, _ := json.Marshal(data)
	h := w.Header()
	h.Set("Content-Type", "application/json")
	h.Set("Cache-Control", "no-store")
	h.Set("X-Content-Type-Options", "nosniff")
	w.WriteHeader(status)
	w.Write(body)
}

func sendError(w http.ResponseWriter, status int, message string) {
	sendJSON(w, status, map[string]string{"error": message})
}

func internalError(w http.ResponseWriter, err error) {
	log.Print(err)
	sendError(w, http.StatusInternalServerError, "Internal server error")
}

func methodNotAllowed(allow string) http.HandlerFunc {
	return func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Allow", allow)
		sendError(w, http.StatusMethodNotAllowed, "Method not allowed")
	}
}

func notFound(w http.ResponseWriter, _ *http.Request) {
	sendError(w, http.StatusNotFound, "Not found")
}

func labelNotFound(w http.ResponseWriter, _ *http.Request) {
	sendError(w, http.StatusNotFound, "Label not found")
}

func withID(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if !uuidPattern.MatchString(r.PathValue("id")) {
			labelNotFound(w, r)
			return
		}
		next(w, r)
	}
}

func parseLabel(data []byte) (label, error) {
	var top, size label
	var canvas map[string]isArray
	var width, height float64
	err := json.Unmarshal(data, &top)
	if err == nil {
		err = json.Unmarshal(top["canvas"], &canvas)
	}
	if err == nil {
		err = json.Unmarshal(top["label"], &size)
	}
	if err == nil {
		err = json.Unmarshal(size["width"], &width)
	}
	if err == nil {
		err = json.Unmarshal(size["height"], &height)
	}
	if err != nil || !bool(canvas["objects"]) || width <= 0 || height <= 0 {
		return nil, errors.New("not a label")
	}
	return top, nil
}

func encodeLabel(w io.Writer, l label) error {
	enc := json.NewEncoder(w)
	enc.SetEscapeHTML(false)
	return enc.Encode(l)
}

// prefixed writes prefix ahead of the first bytes, so a value that fails to encode leaves no trace.
type prefixed struct {
	w      io.Writer
	prefix string
	err    error // the client is gone
}

func (p *prefixed) Write(b []byte) (int, error) {
	if _, p.err = io.WriteString(p.w, p.prefix); p.err != nil {
		return 0, p.err
	}
	p.prefix = ""
	var n int
	n, p.err = p.w.Write(b)
	return n, p.err
}

// readLabel answers the request itself when it returns false.
func readLabel(w http.ResponseWriter, r *http.Request) (label, bool) {
	contentType, _, _ := strings.Cut(r.Header.Get("Content-Type"), ";")
	if !strings.EqualFold(strings.TrimSpace(contentType), "application/json") {
		sendError(w, http.StatusUnsupportedMediaType, "Content-Type must be application/json")
		return nil, false
	}

	data, err := io.ReadAll(http.MaxBytesReader(w, r.Body, bodyLimit))
	if tooLarge := new(http.MaxBytesError); errors.As(err, &tooLarge) {
		// Drain the rest, so the client gets the 413 instead of a broken pipe.
		io.Copy(io.Discard, r.Body)
		sendError(w, http.StatusRequestEntityTooLarge, "Label is too large")
		return nil, false
	}
	if err != nil || !json.Valid(data) {
		sendError(w, http.StatusBadRequest, "Invalid JSON")
		return nil, false
	}

	l, err := parseLabel(data)
	if err != nil {
		sendError(w, http.StatusBadRequest, "Not a label")
		return nil, false
	}
	delete(l, "id")
	return l, true
}

func (s *server) write(id string, l label) (err error) {
	temp := "." + id + "." + rand.Text() + ".tmp"
	f, err := s.labels.OpenFile(temp, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o666)
	if err != nil {
		return err
	}
	defer func() {
		f.Close()
		if err != nil {
			s.labels.Remove(temp)
		}
	}()

	if err = encodeLabel(f, l); err != nil {
		return err
	}
	if err = f.Sync(); err != nil {
		return err
	}
	if err = f.Close(); err != nil {
		return err
	}
	return s.labels.Rename(temp, id+".json")
}

// shortcut: returns whole labels, add a summary list when the library gets slow
func (s *server) list(w http.ResponseWriter, _ *http.Request) {
	entries, err := fs.ReadDir(s.labels.FS(), ".")
	if err != nil {
		internalError(w, err)
		return
	}

	h := w.Header()
	h.Set("Content-Type", "application/json")
	h.Set("Cache-Control", "no-store")
	h.Set("X-Content-Type-Options", "nosniff")
	io.WriteString(w, "[")

	out := &prefixed{w: w}
	for _, entry := range entries {
		id, ok := strings.CutSuffix(entry.Name(), ".json")
		if !ok || !uuidPattern.MatchString(id) {
			continue
		}

		// The whole file is read and checked before any of it is sent.
		data, err := s.labels.ReadFile(entry.Name())
		var l label
		if err == nil {
			l, err = parseLabel(data)
		}
		if err == nil {
			l["id"] = json.RawMessage(`"` + id + `"`)
			// Encoder writes nothing unless the whole label encodes.
			err = encodeLabel(out, l)
		}
		if out.err != nil {
			return
		}
		if err != nil {
			log.Printf("Skipping label file %s: %v", entry.Name(), err)
			continue
		}
		out.prefix = ","
	}
	io.WriteString(w, "]")
}

func (s *server) create(w http.ResponseWriter, r *http.Request) {
	l, ok := readLabel(w, r)
	if !ok {
		return
	}

	var b [16]byte
	rand.Read(b[:])
	b[6] = b[6]&0x0f | 0x40 // version 4
	b[8] = b[8]&0x3f | 0x80 // RFC 9562 variant
	id := fmt.Sprintf("%x-%x-%x-%x-%x", b[:4], b[4:6], b[6:8], b[8:10], b[10:])

	if err := s.write(id, l); err != nil {
		internalError(w, err)
		return
	}
	sendJSON(w, http.StatusCreated, map[string]string{"id": id})
}

// done answers a PUT or DELETE.
func done(w http.ResponseWriter, err error) {
	switch {
	case errors.Is(err, fs.ErrNotExist):
		labelNotFound(w, nil)
	case err != nil:
		internalError(w, err)
	default:
		w.Header().Set("Cache-Control", "no-store")
		w.WriteHeader(http.StatusNoContent)
	}
}

func (s *server) replace(w http.ResponseWriter, r *http.Request) {
	l, ok := readLabel(w, r)
	if !ok {
		return
	}
	id := r.PathValue("id")
	_, err := s.labels.Stat(id + ".json")
	if err == nil {
		err = s.write(id, l)
	}
	done(w, err)
}

func (s *server) remove(w http.ResponseWriter, r *http.Request) {
	done(w, s.labels.Remove(r.PathValue("id")+".json"))
}

func (s *server) static(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet && r.Method != http.MethodHead {
		methodNotAllowed("GET, HEAD")(w, r)
		return
	}

	name := "index.html"
	if r.URL.Path != "/" {
		if strings.HasSuffix(r.URL.Path, "/") {
			notFound(w, r)
			return
		}
		name = path.Clean(strings.TrimLeft(r.URL.Path, "/"))
	}

	// OpenInRoot refuses anything that leaves staticDir, including ".." and symlinks.
	f, err := os.OpenInRoot(s.staticDir, name)
	if err != nil {
		notFound(w, r)
		return
	}
	defer f.Close()
	if info, err := f.Stat(); err != nil || !info.Mode().IsRegular() {
		notFound(w, r)
		return
	}

	h := w.Header()
	h.Set("Content-Type", cmp.Or(mimeTypes[strings.ToLower(path.Ext(name))], "application/octet-stream"))
	if strings.HasPrefix(name, "assets/") {
		h.Set("Cache-Control", "public, max-age=31536000, immutable")
	} else {
		h.Set("Cache-Control", "no-cache")
	}
	h.Set("X-Content-Type-Options", "nosniff")

	r.Header.Del("Range") // whole files only
	// Unlike FileServer and ServeFile, ServeContent never redirects /index.html.
	http.ServeContent(w, r, name, time.Time{}, f)
}

func newHandler(dataDir, staticDir string) (http.Handler, error) {
	dir := path.Join(dataDir, "labels")
	if err := os.MkdirAll(dir, 0o777); err != nil {
		return nil, fmt.Errorf("DATA_DIR %q is not writable: %w", dataDir, err)
	}
	labels, err := os.OpenRoot(dir)
	if err != nil {
		return nil, fmt.Errorf("DATA_DIR %q is not usable: %w", dataDir, err)
	}
	probe := "." + rand.Text() + ".tmp"
	if err := labels.WriteFile(probe, nil, 0o666); err != nil {
		return nil, fmt.Errorf("DATA_DIR %q is not writable: %w", dataDir, err)
	}
	labels.Remove(probe)

	s := &server{labels, staticDir}

	// The method-less patterns replace ServeMux's plain text 405 with a JSON one.
	api := http.NewServeMux()
	collection := methodNotAllowed("GET, POST")
	api.HandleFunc("GET /api/labels", s.list)
	api.HandleFunc("HEAD /api/labels", collection) // GET would match HEAD too
	api.HandleFunc("POST /api/labels", s.create)
	api.HandleFunc("/api/labels", collection)
	api.HandleFunc("PUT /api/labels/{id}", withID(s.replace))
	api.HandleFunc("DELETE /api/labels/{id}", withID(s.remove))
	api.HandleFunc("/api/labels/{id}", withID(methodNotAllowed("PUT, DELETE")))
	api.HandleFunc("/api/labels/{$}", labelNotFound)
	api.HandleFunc("/", notFound)

	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		p := r.URL.EscapedPath()
		switch {
		case p != "/api" && !strings.HasPrefix(p, "/api/"):
			s.static(w, r)
		// ServeMux would redirect an unclean path; the API answers 404 instead.
		case strings.TrimSuffix(p, "/") != path.Clean(p):
			notFound(w, r)
		default:
			api.ServeHTTP(w, r)
		}
	}), nil
}

func run() error {
	// Measured: lowers the RSS peak of very large labels by about a third.
	if os.Getenv("GOGC") == "" {
		debug.SetGCPercent(50)
	}

	handler, err := newHandler(cmp.Or(os.Getenv("DATA_DIR"), "data"), cmp.Or(os.Getenv("STATIC_DIR"), "dist"))
	if err != nil {
		return err
	}

	host := cmp.Or(os.Getenv("HOST"), "127.0.0.1")
	listener, err := net.Listen("tcp", net.JoinHostPort(host, cmp.Or(os.Getenv("PORT"), "8080")))
	if err != nil {
		return err
	}

	srv := &http.Server{
		Handler:           handler,
		ReadHeaderTimeout: 10 * time.Second,
		ReadTimeout:       5 * time.Minute,
		IdleTimeout:       time.Minute,
	}

	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGTERM, syscall.SIGINT)
	defer stop()
	failed := make(chan error, 1)
	go func() { failed <- srv.Serve(listener) }()
	log.Printf("Listening on http://%s", net.JoinHostPort(host, fmt.Sprint(listener.Addr().(*net.TCPAddr).Port)))

	select {
	case err := <-failed:
		return err
	case <-ctx.Done():
	}

	// Requests still running after the deadline are cut off when the process exits.
	timeout, cancel := context.WithTimeout(context.Background(), 1800*time.Millisecond)
	defer cancel()
	srv.Shutdown(timeout)
	return nil
}

func main() {
	if err := run(); err != nil {
		log.Fatal(err)
	}
}
