package marketplace

import (
	"encoding/json"
	"net/http"
	"regexp"
	"sort"
	"strconv"
)

type line struct {
	Offer int `json:"offer"`
	Qty   int `json:"qty"`
	Cents int `json:"cents"`
}

type purchase struct {
	Request string `json:"request"`
	Payment string `json:"payment"`
	Items   []line `json:"items"`
}

var uuid = regexp.MustCompile(`(?i)^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$`)

func (p *purchase) validate() error {
	if !uuid.MatchString(p.Request) || (p.Payment != "approve" && p.Payment != "decline") {
		return fail(400, "Invalid checkout reference or payment mode.")
	}
	if len(p.Items) < 1 || len(p.Items) > 30 {
		return fail(400, "Choose between one and thirty seller offers.")
	}
	sort.Slice(p.Items, func(i, j int) bool { return p.Items[i].Offer < p.Items[j].Offer })
	previous := 0
	for _, item := range p.Items {
		if item.Offer <= previous || item.Offer > 2147483647 || item.Qty < 1 || item.Qty > 10 || item.Cents < 1 || item.Cents > 1000000 {
			return fail(400, "Invalid cart line.")
		}
		previous = item.Offer
	}
	return nil
}

func (s server) checkout(w http.ResponseWriter, r *http.Request) error {
	user, _, err := s.user(r)
	if err != nil {
		return err
	}
	var p purchase
	if err := body(w, r, &p); err != nil {
		return err
	}
	if err := p.validate(); err != nil {
		return err
	}
	items, err := json.Marshal(p.Items)
	if err != nil {
		return err
	}

	var orderID int64
	var status string
	row := s.db.QueryRowContext(r.Context(), "SELECT * FROM buy($1,$2,$3,$4)", user, p.Request, string(items), p.Payment)
	if err := row.Scan(&orderID, &status); err != nil {
		return err
	}
	switch status {
	case "paid":
		return send(w, map[string]int64{"id": orderID})
	case "reused":
		return fail(409, "This checkout reference was used for another cart.")
	case "stock":
		return fail(409, "Stock changed. Review the seller offers before retrying.")
	case "price":
		return fail(409, "A price changed. Review the seller offers before retrying.")
	case "declined":
		return fail(402, "Demo payment declined. Your cart is still here.")
	default:
		return fail(500, "Unexpected payment outcome.")
	}
}

func (s server) orders(w http.ResponseWriter, r *http.Request) error {
	user, _, err := s.user(r)
	if err != nil {
		return err
	}
	return s.queryJSON(w, r, `
		SELECT coalesce(jsonb_agg(to_jsonb(o) ORDER BY id DESC),'[]')
		FROM (SELECT id,created_at,status,total_cents FROM orders WHERE user_id=$1) o
	`, user)
}

func (s server) order(w http.ResponseWriter, r *http.Request) error {
	user, _, err := s.user(r)
	if err != nil {
		return err
	}
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil || id < 1 {
		return fail(404, "Order not found.")
	}
	return s.queryJSON(w, r, `
		SELECT jsonb_build_object(
			'id',o.id,'status',o.status,'created_at',o.created_at,'total_cents',o.total_cents,
			'items',coalesce((
				SELECT jsonb_agg(jsonb_build_object(
					'title',i.title,'seller',i.seller,'cents',i.unit_cents,'code',k.code
				) ORDER BY i.key_id)
				FROM order_items i JOIN inventory k ON k.id=i.key_id WHERE i.order_id=o.id
			),'[]')
		)
		FROM orders o WHERE o.id=$1 AND o.user_id=$2
	`, id, user)
}
