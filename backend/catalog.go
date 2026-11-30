package marketplace

import (
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"
	"strconv"
	"strings"
)

func (s server) queryJSON(w http.ResponseWriter, r *http.Request, query string, args ...any) error {
	var result json.RawMessage
	err := s.db.QueryRowContext(r.Context(), query, args...).Scan(&result)
	if errors.Is(err, sql.ErrNoRows) {
		return fail(404, "Page not found.")
	}
	if err != nil {
		return err
	}
	return send(w, result)
}

func (s server) catalog(w http.ResponseWriter, r *http.Request) error {
	params := r.URL.Query()
	term := strings.TrimSpace(params.Get("q"))
	if len(term) > 100 {
		return fail(400, "Search must be 100 bytes or fewer.")
	}
	limit := 1000000
	if raw := params.Get("max"); raw != "" {
		n, err := strconv.Atoi(raw)
		if err != nil || n < 0 || n > 1000000 {
			return fail(400, "Invalid price limit.")
		}
		limit = n
	}
	// ORDER BY accepts only a fixed SQL fragment. All search values are bound parameters.
	sorts := map[string]string{
		"": "rank DESC,title", "price": "cents,title", "high": "cents DESC,title",
		"name": "title", "deal": "(list_cents-cents)::numeric/list_cents DESC,title",
	}
	order, ok := sorts[params.Get("sort")]
	if !ok {
		return fail(400, "Unknown sort order.")
	}
	return s.queryJSON(w, r, `
		WITH matches AS (
			SELECT c.*, CASE
				WHEN lower(title)=lower($1) THEN 3
				WHEN strpos(lower(title),lower($1))>0 THEN 2
				ELSE word_similarity(lower($1),lower(title)) END AS rank
			FROM product_cards c
			WHERE ($1='' OR strpos(lower(title),lower($1))>0
				OR (length($1)>=3 AND word_similarity(lower($1),lower(title))>=0.32))
				AND ($2='' OR platform=$2) AND ($3='' OR region=$3) AND cents<=$4
		)
		SELECT coalesce(jsonb_agg(to_jsonb(matches)-'rank' ORDER BY `+order+`),'[]') FROM matches
	`, term, params.Get("platform"), params.Get("region"), limit)
}

func (s server) facets(w http.ResponseWriter, r *http.Request) error {
	return s.queryJSON(w, r, `
		SELECT jsonb_build_object('platforms',array_agg(DISTINCT platform ORDER BY platform),
			'regions',array_agg(DISTINCT region ORDER BY region)) FROM products
	`)
}

func (s server) product(w http.ResponseWriter, r *http.Request) error {
	return s.queryJSON(w, r, `
		SELECT to_jsonb(c)||jsonb_build_object('offers',(
			SELECT jsonb_agg(to_jsonb(o) ORDER BY price_cents,id)
			FROM offer_stock o WHERE o.product_id=c.id
		)) FROM product_cards c WHERE slug=$1
	`, r.PathValue("slug"))
}

func (s server) spotlight(w http.ResponseWriter, r *http.Request) error {
	return s.queryJSON(w, r, `
		SELECT to_jsonb(b)||jsonb_build_object('product',to_jsonb(c))
		FROM campaigns b JOIN product_cards c ON c.id=b.product_id ORDER BY b.id LIMIT 1
	`)
}

func (s server) picks(w http.ResponseWriter, r *http.Request) error {
	return s.queryJSON(w, r, `
		SELECT jsonb_build_object('title','Staff picks','products',
			coalesce(jsonb_agg(to_jsonb(c) ORDER BY p.position),'[]'))
		FROM staff_picks p JOIN product_cards c ON c.id=p.product_id
	`)
}

func (s server) deals(w http.ResponseWriter, r *http.Request) error {
	return s.queryJSON(w, r, `
		SELECT jsonb_build_object('title','Best deals','products',
			coalesce(jsonb_agg(to_jsonb(c)-'saving' ORDER BY saving DESC,id),'[]'))
		FROM (
			SELECT *,1-cents::numeric/list_cents AS saving FROM product_cards
			WHERE stock>0 AND cents<list_cents ORDER BY saving DESC,id LIMIT 4
		) c
	`)
}
