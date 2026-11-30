package marketplace

import (
  "bytes"
  "context"
  "database/sql"
  "encoding/json"
  "fmt"
  "net/http"
  "net/http/cookiejar"
  "net/http/httptest"
  "net/url"
  "os"
  "sort"
  "sync"
  "testing"
)

func TestCartValidation(t *testing.T) {
  ref := "12345678-1234-4123-8123-123456789abc"
  cases := []purchase{
    {ref,"approve",nil},
    {ref,"approve",[]line{{1,0,100}}},
    {ref,"approve",[]line{{1,11,100}}},
    {ref,"approve",[]line{{1,1,-1}}},
    {ref,"approve",[]line{{1,1,100},{1,1,100}}},
    {ref,"charge",[]line{{1,1,100}}},
    {"bad","approve",[]line{{1,1,100}}},
  }
  for _,p := range cases {
    if p.validate()==nil {t.Errorf("accepted invalid cart: %+v",p)}
  }
  p:=purchase{ref,"approve",[]line{{2,1,1800},{1,1,999}}}
  if err:=p.validate();err!=nil || p.Items[0].Offer!=1 {t.Fatal("canonical cart order failed")}
}

func TestMarketplaceHTTP(t *testing.T) {
  dsn:=os.Getenv("TEST_DATABASE_URL")
  if dsn=="" {t.Skip("Set TEST_DATABASE_URL to an isolated PostgreSQL database")}
  admin,err:=sql.Open("pgx",dsn); if err!=nil {t.Fatal(err)}; defer admin.Close()
  namespace:="test_"+randomHex(8)
  if _,err=admin.Exec("CREATE EXTENSION IF NOT EXISTS pg_trgm");err!=nil {t.Fatal(err)}
  if _,err=admin.Exec("CREATE SCHEMA "+namespace);err!=nil {t.Fatal(err)}
  defer admin.Exec("DROP SCHEMA "+namespace+" CASCADE")
  u,err:=url.Parse(dsn);if err!=nil {t.Fatal(err)}
  q:=u.Query();q.Set("search_path",namespace+",public");u.RawQuery=q.Encode()
  db,err:=sql.Open("pgx",u.String());if err!=nil {t.Fatal(err)};defer db.Close()
  for i:=0;i<2;i++ {if err=migrate(context.Background(),db);err!=nil {t.Fatal(err)}}
  app:=httptest.NewServer((server{db,false}).routes(os.DirFS(t.TempDir())));defer app.Close()
  client:=func()*http.Client{jar,_:=cookiejar.New(nil);return &http.Client{Jar:jar}}
  visit:=func(c *http.Client,method,path string,data any,want int,out any){
    t.Helper()
    raw,_:=json.Marshal(data)
    req,err:=http.NewRequest(method,app.URL+"/api/"+path,bytes.NewReader(raw));if err!=nil {t.Fatal(err)}
    if data!=nil {req.Header.Set("Content-Type","application/json")}
    res,err:=c.Do(req);if err!=nil {t.Fatal(err)};defer res.Body.Close()
    if res.StatusCode!=want {t.Fatalf("%s %s: got %d, want %d",method,path,res.StatusCode,want)}
    if out!=nil {if err=json.NewDecoder(res.Body).Decode(out);err!=nil {t.Fatal(err)}}
  }
  alice,bob,guest:=client(),client(),client()
  password:=randomHex(12)
  account:=map[string]string{"email":"alice@example.test","password":password}
  visit(guest,"GET","orders",nil,401,nil)
  visit(guest,"POST","checkout",map[string]any{},401,nil)
  visit(alice,"POST","register",account,200,nil)
  visit(alice,"POST","logout",map[string]any{},200,nil)
  visit(alice,"GET","orders",nil,401,nil)
  visit(alice,"POST","login",account,200,nil)
  visit(bob,"POST","register",map[string]string{"email":"bob@example.test","password":randomHex(12)},200,nil)
  for _,page:=range []string{"home/spotlight","home/picks","home/deals","products/neon-overdrive","facets"} {
    var payload map[string]any
    visit(guest,"GET",page,nil,200,&payload)
    if len(payload)==0 {t.Fatalf("empty %s",page)}
  }
  for _,term:=range []string{"overdr","overdirve"} {
    var hits []struct{Slug string}
    visit(guest,"GET","catalog?platform=Steam&max=1000&sort=price&q="+term,nil,200,&hits)
    if len(hits)!=1 || hits[0].Slug!="neon-overdrive" {t.Fatalf("unexpected matches for %s: %v",term,hits)}
  }
  ref:=func()string{return fmt.Sprintf("%s-%s-%s-%s-%s",randomHex(4),randomHex(2),randomHex(2),randomHex(2),randomHex(6))}
  p:=purchase{ref(),"approve",[]line{{1,2,999}}}
  var bought,replayed struct{ID int64}
  visit(alice,"POST","checkout",p,200,&bought)
  visit(alice,"POST","checkout",p,200,&replayed)
  if bought.ID==0 || bought!=replayed {t.Fatal("retry created another order")}
  receipt:=fmt.Sprintf("orders/%d",bought.ID)
  visit(bob,"GET",receipt,nil,404,nil)
  var foreign []any
  visit(bob,"GET","orders",nil,200,&foreign)
  if len(foreign)!=0 {t.Fatal("history leaked purchases")}
  var delivered struct{Total int `json:"total_cents"`; Items []struct{Code string}}
  visit(alice,"GET",receipt,nil,200,&delivered)
  if delivered.Total!=1998 || len(delivered.Items)!=2 || delivered.Items[0].Code==delivered.Items[1].Code {t.Fatal("invalid delivery")}
  p.Items[0].Qty=1; visit(alice,"POST","checkout",p,409,nil)
  p.Request=ref();p.Payment="decline";visit(alice,"POST","checkout",p,402,nil)
  p.Request=ref();p.Payment="approve";p.Items[0].Cents=1;visit(alice,"POST","checkout",p,409,nil)

  // In this disposable test schema, reserve exactly one unsold key in offer 2.
  if _,err=db.Exec("DELETE FROM inventory WHERE offer_id=2 AND id<>(SELECT min(id) FROM inventory WHERE offer_id=2)");err!=nil {t.Fatal(err)}
  var wg sync.WaitGroup
  start:=make(chan struct{})
  responses:=make(chan int,2)
  for _,c:=range []*http.Client{alice,bob} {
    wg.Add(1)
    go func(c *http.Client){
      defer wg.Done();<-start
      raw,_:=json.Marshal(purchase{ref(),"approve",[]line{{2,1,1124}}})
      res,err:=c.Post(app.URL+"/api/checkout","application/json",bytes.NewReader(raw))
      if err!=nil {responses<-0;return};defer res.Body.Close();responses<-res.StatusCode
    }(c)
  }
  close(start);wg.Wait();close(responses)
  var statuses []int;for code:=range responses {statuses=append(statuses,code)};sort.Ints(statuses)
  if statuses[0]!=200 || statuses[1]!=409 {t.Fatalf("competing checkouts: %v",statuses)}
}
