package marketplace

import (
	"context"
	"database/sql"
	"embed"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"log"
	"mime"
	"net/http"
	"os"
	"strings"
	"time"

	_ "github.com/jackc/pgx/v5/stdlib"
)

//go:embed migrations/*.sql
var migrations embed.FS

type server struct {
	db     *sql.DB
	secure bool
}

type endpoint func(http.ResponseWriter, *http.Request) error

type problem struct {
	code    int
	message string
}

func (p problem) Error() string { return p.message }
func fail(code int, message string) error { return problem{code, message} }

func send(w http.ResponseWriter, value any) error {
	w.Header().Set("Content-Type", "application/json")
	return json.NewEncoder(w).Encode(value)
}

func body(w http.ResponseWriter, r *http.Request, dest any) error {
	kind, _, _ := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if kind != "application/json" {
		return fail(415, "Send JSON content.")
	}
	decoder := json.NewDecoder(http.MaxBytesReader(w, r.Body, 16384))
	decoder.DisallowUnknownFields()
	if decoder.Decode(dest) != nil || decoder.Decode(&struct{}{}) != io.EOF {
		return fail(400, "Invalid request.")
	}
	return nil
}

func route(next endpoint) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		if err := next(w, r); err != nil {
			p := problem{500, "Something went wrong. Please try again."}
			if !errors.As(err, &p) {
				log.Printf("request failed: %T", err)
			}
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(p.code)
			_ = send(w, map[string]string{"error": p.message})
		}
	}
}

func migrate(ctx context.Context, db *sql.DB) error {
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if _, err := tx.ExecContext(ctx, "SELECT pg_advisory_xact_lock(712839)"); err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx, "CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY)"); err != nil {
		return err
	}
	entries, err := migrations.ReadDir("migrations") // embed.FS returns sorted names.
	if err != nil {
		return err
	}
	for _, entry := range entries {
		name := entry.Name()
		var applied bool
		if err := tx.QueryRowContext(ctx, "SELECT EXISTS(SELECT FROM schema_migrations WHERE name=$1)", name).Scan(&applied); err != nil {
			return err
		}
		if applied {
			continue
		}
		code, err := migrations.ReadFile("migrations/" + name)
		if err != nil {
			return err
		}
		if _, err := tx.ExecContext(ctx, string(code)); err != nil {
			return fmt.Errorf("migration %s: %w", name, err)
		}
		if _, err := tx.ExecContext(ctx, "INSERT INTO schema_migrations VALUES ($1)", name); err != nil {
			return err
		}
	}
	return tx.Commit()
}

func (s server) health(w http.ResponseWriter, r *http.Request) error {
	if err := s.db.PingContext(r.Context()); err != nil {
		return fail(503, "Database unavailable.")
	}
	return send(w, map[string]bool{"ready": true})
}

func (s server) routes(assets fs.FS) http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/health", route(s.health))
	mux.HandleFunc("GET /api/catalog", route(s.catalog))
	mux.HandleFunc("GET /api/facets", route(s.facets))
	mux.HandleFunc("GET /api/products/{slug}", route(s.product))
	mux.HandleFunc("GET /api/home/spotlight", route(s.spotlight))
	mux.HandleFunc("GET /api/home/picks", route(s.picks))
	mux.HandleFunc("GET /api/home/deals", route(s.deals))
	mux.HandleFunc("GET /api/me", route(s.me))
	mux.HandleFunc("POST /api/register", route(s.authenticate))
	mux.HandleFunc("POST /api/login", route(s.authenticate))
	mux.HandleFunc("POST /api/logout", route(s.logout))
	mux.HandleFunc("POST /api/checkout", route(s.checkout))
	mux.HandleFunc("GET /api/orders", route(s.orders))
	mux.HandleFunc("GET /api/orders/{id}", route(s.order))

	missing := route(func(http.ResponseWriter, *http.Request) error {
		return fail(404, "Endpoint not found.")
	})
	mux.HandleFunc("GET /api/", missing)
	mux.HandleFunc("POST /api/", missing)

	files := http.FileServerFS(assets)
	mux.HandleFunc("GET /", func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/" || (!strings.Contains(r.URL.Path, ".") && !strings.HasPrefix(r.URL.Path, "/assets/")) {
			w.Header().Set("Cache-Control", "no-cache")
			http.ServeFileFS(w, r, assets, "index.html")
			return
		}
		files.ServeHTTP(w, r)
	})
	return http.NewCrossOriginProtection().Handler(mux)
}

// Run serves the storefront and API on one origin.
func Run(assets fs.FS) {
	dsn := os.Getenv("DATABASE_URL")
	if dsn == "" {
		log.Fatal("Set DATABASE_URL")
	}
	db, err := sql.Open("pgx", dsn)
	if err != nil {
		log.Fatal("Invalid database configuration")
	}
	defer db.Close()
	db.SetMaxOpenConns(4)
	db.SetMaxIdleConns(2)
	db.SetConnMaxIdleTime(time.Minute)
	ctx, cancel := context.WithTimeout(context.Background(), 60*time.Second)
	defer cancel()
	if err := migrate(ctx, db); err != nil {
		log.Fatalf("Database startup failed: %T (check connection, role and migrations)", err)
	}

	port := os.Getenv("PORT")
	if port == "" {
		port = "8080"
	}
	if dir := os.Getenv("STATIC_DIR"); dir != "" {
		assets = os.DirFS(dir)
	}
	s := server{db, os.Getenv("COOKIE_SECURE") != "false"}
	srv := http.Server{
		Addr: ":" + port, Handler: s.routes(assets), ReadHeaderTimeout: 5*time.Second,
		ReadTimeout: 15*time.Second, WriteTimeout: 30*time.Second, IdleTimeout: 60*time.Second,
	}
	log.Print("Arcade Relay listening on port ", port)
	log.Fatal(srv.ListenAndServe())
}
