package marketplace

import (
	"crypto/pbkdf2"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"database/sql"
	"encoding/hex"
	"errors"
	"net/http"
	"net/mail"
	"strings"
)

const sessionSeconds = 7 * 24 * 60 * 60

// Limit expensive password derivations on a small free-tier instance.
var passwordSlots = make(chan struct{}, 2)

func randomHex(n int) string {
	b := make([]byte, n)
	rand.Read(b)
	return hex.EncodeToString(b)
}

func hashPassword(password, salt string) string {
	hash, err := pbkdf2.Key(sha256.New, password, []byte(salt), 600000, 32)
	if err != nil {
		panic(err) // Fixed SHA-256 parameters above are valid.
	}
	return salt + "." + hex.EncodeToString(hash)
}

func digest(token string) string {
	sum := sha256.Sum256([]byte(token))
	return hex.EncodeToString(sum[:])
}

func (s server) cookie(token string, age int) *http.Cookie {
	return &http.Cookie{
		Name: "relay_session", Value: token, Path: "/", HttpOnly: true,
		Secure: s.secure, SameSite: http.SameSiteLaxMode, MaxAge: age,
	}
}

func (s server) user(r *http.Request) (int64, string, error) {
	cookie, err := r.Cookie("relay_session")
	if err != nil {
		return 0, "", fail(401, "Sign in to continue.")
	}
	var id int64
	var email string
	err = s.db.QueryRowContext(r.Context(), `
		SELECT a.id, a.email FROM sessions s JOIN accounts a ON a.id=s.user_id
		WHERE s.digest=$1 AND s.expires_at>now()
	`, digest(cookie.Value)).Scan(&id, &email)
	if errors.Is(err, sql.ErrNoRows) {
		return 0, "", fail(401, "Sign in to continue.")
	}
	return id, email, err
}

func (s server) me(w http.ResponseWriter, r *http.Request) error {
	_, email, err := s.user(r)
	var p problem
	if errors.As(err, &p) && p.code == 401 {
		return send(w, map[string]any{"email": nil})
	}
	if err != nil {
		return err
	}
	return send(w, map[string]string{"email": email})
}

func (s server) authenticate(w http.ResponseWriter, r *http.Request) error {
	var input struct { Email, Password string }
	if err := body(w, r, &input); err != nil {
		return err
	}
	email := strings.ToLower(strings.TrimSpace(input.Email))
	addr, err := mail.ParseAddress(email)
	if err != nil || addr.Address != email || len(email) > 254 || len(input.Password) < 8 || len(input.Password) > 128 {
		return fail(400, "Enter a valid email and a password of 8–128 bytes.")
	}
	select {
	case passwordSlots <- struct{}{}:
		defer func() { <-passwordSlots }()
	default:
		return fail(429, "Sign-in is busy. Please retry in a moment.")
	}

	var id int64
	if r.URL.Path == "/api/register" {
		err = s.db.QueryRowContext(r.Context(), `
			INSERT INTO accounts(email,password_hash) VALUES ($1,$2)
			ON CONFLICT(email) DO NOTHING RETURNING id
		`, email, hashPassword(input.Password, randomHex(16))).Scan(&id)
		if errors.Is(err, sql.ErrNoRows) {
			return fail(409, "An account already uses that email.")
		}
		if err != nil {
			return err
		}
	} else {
		var stored string
		err = s.db.QueryRowContext(r.Context(), "SELECT id,password_hash FROM accounts WHERE email=$1", email).Scan(&id, &stored)
		if err != nil && !errors.Is(err, sql.ErrNoRows) {
			return err
		}
		salt, _, _ := strings.Cut(stored, ".")
		if salt == "" {
			// Do the same expensive hash for an unknown email.
			salt = "00000000000000000000000000000000"
		}
		actual := hashPassword(input.Password, salt)
		if subtle.ConstantTimeCompare([]byte(actual), []byte(stored)) != 1 {
			return fail(401, "Incorrect email or password.")
		}
	}

	token := randomHex(32)
	_, err = s.db.ExecContext(r.Context(), "INSERT INTO sessions VALUES ($1,$2,now()+interval '7 days')", digest(token), id)
	if err != nil {
		return err
	}
	http.SetCookie(w, s.cookie(token, sessionSeconds))
	return send(w, map[string]string{"email": email})
}

func (s server) logout(w http.ResponseWriter, r *http.Request) error {
	if cookie, err := r.Cookie("relay_session"); err == nil {
		if _, err := s.db.ExecContext(r.Context(), "DELETE FROM sessions WHERE digest=$1", digest(cookie.Value)); err != nil {
			return err
		}
	}
	http.SetCookie(w, s.cookie("", -1))
	return send(w, map[string]bool{"ok": true})
}
