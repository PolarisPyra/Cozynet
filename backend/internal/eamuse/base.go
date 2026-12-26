package eamuse

import (
	"context"
	"crypto/subtle"
	"errors"
	"fmt"
	"net"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/PolarisPyra/Cozynet/backend/internal/config"
	"github.com/PolarisPyra/Cozynet/backend/internal/db"
	"github.com/PolarisPyra/Cozynet/backend/internal/eamuse/eaapi"
	"github.com/PolarisPyra/Cozynet/backend/internal/jsonx"
	"github.com/PolarisPyra/Cozynet/backend/internal/logging"
	"github.com/PolarisPyra/Cozynet/backend/internal/store"
)

// GameVer is a (game, version) pair of get_previous_versions.
type GameVer struct {
	Game    string
	Version int
}

// Service is one extra_services entry; an empty URL means the default url.
type Service struct{ Name, URL string }

// Hooks are the BaseHandler methods games override. Base calls them through
// Base.Self so an embedding handler's overrides apply.
type Hooks interface {
	CheckProfile(ctx context.Context, refid string) bool
	CheckSuccessionProfile(ctx context.Context, refid string) bool
	PreviousVersions() []GameVer
	DecodePcbevent(event string, value int64) string
	DecodePaseliItem(event string) string
}

// Base is BaseHandler: the core e-amusement services every game answers.
type Base struct {
	Core          *config.Core
	Data          *store.Data
	Log           *logging.Logger
	Proto         *Protocol
	Game          string
	Version       int
	ExtraServices []Service
	// Self is the outermost handler; nil means Base itself.
	Self Hooks
}

func (b *Base) self() Hooks {
	if b.Self != nil {
		return b.Self
	}
	return b
}

// rowStr is a row's string column with NULL as "" (Row.Str gives "None").
func rowStr(r db.Row, k string) string {
	if r == nil || r.IsNil(k) {
		return ""
	}
	return r.Str(k)
}

func void(name string, attrs ...string) (*eaapi.Node, error) { return eaapi.V(name, attrs...), nil }

// DecodePcbevent is BaseHandler.decode_pcbevent.
func (b *Base) DecodePcbevent(event string, value int64) string {
	sp := strings.Split(event, ".")
	at := func(i int) string {
		if i < len(sp) {
			return sp[i]
		}
		return ""
	}
	ret := ""
	switch at(0) {
	case "game":
		switch at(1) {
		case "s":
			switch {
			case len(sp) == 2:
				ret = "Game started with coins"
			case at(2) == "free":
				ret = "Game Started for Free"
			case at(2) == "ec":
				ret = "Game Started with PASELI"
			}
		case "c":
			switch {
			case len(sp) == 2:
				ret = "Game Continued"
			case at(2) == "free":
				ret = "Game Continued for Free"
			case at(2) == "ec":
				ret = "Game Continued with PASELI"
			}
		case "e":
			ret = "Game End"
		}
	case "boot":
		ret = "Game Boot"
	case "pdata":
		switch at(1) {
		case "w":
			ret = "Player Data Write"
		case "r":
			ret = "Player Data Read"
		}
	case "update":
		switch at(1) {
		case "w":
			ret = "Update Write"
		case "r":
			ret = "Update Read"
		}
	case "service":
		if at(1) == "p" {
			ret = fmt.Sprintf("%d Service coin(s) added", value)
		}
	case "coin":
		if at(1) == "i" {
			ret = fmt.Sprintf("%d Coin(s) inserted", value)
		}
	}
	if ret == "" {
		return fmt.Sprintf("%d %s", value, event)
	}
	return ret
}

// PreviousVersions is get_previous_versions: the version before this one.
func (b *Base) PreviousVersions() []GameVer {
	if b.Game != "" && b.Version > 0 {
		return []GameVer{{b.Game, b.Version - 1}}
	}
	return nil
}

// DecodePaseliItem is decode_paseli_item.
func (b *Base) DecodePaseliItem(event string) string {
	if event == "" {
		return "Unknown"
	}
	sp := strings.Split(event, "/")
	if sp[0] == "" {
		sp = sp[1:]
	}
	if len(sp) >= 2 && sp[0] == "eacoin" {
		switch sp[1] {
		case "start":
			return "Start"
		case "normal_start":
			return "Normal Start"
		case "pbstart":
			return "Premium B Start"
		}
	}
	return event
}

// CheckProfile is check_profile.
func (b *Base) CheckProfile(ctx context.Context, refid string) bool { return false }

// CheckSuccessionProfile is check_succession_profile.
func (b *Base) CheckSuccessionProfile(ctx context.Context, refid string) bool { return false }

// HandleServicesGet is handle_services_get.
func (b *Base) HandleServicesGet(ctx context.Context, req *eaapi.Node) (*eaapi.Node, error) {
	extra := map[string]string{}
	for _, s := range b.ExtraServices {
		extra[s.Name] = s.URL
	}
	item := func(name, url string) *eaapi.Node {
		if o := extra[name]; o != "" {
			url = o
		}
		return eaapi.V("item", "name", name, "url", url)
	}
	machine := b.Data.Arcade.GetBemaniMachine(ctx, b.Proto.PCBID)
	host := b.Core.Server.TitleHostname()
	url := fmt.Sprintf("http://%s:%d/", host, b.Core.TitlePort())
	if b.Core.Eamuse.UseHTTPS() {
		url = fmt.Sprintf("https://%s:%d/", host, b.Core.TitlePortSSL())
	}
	root := eaapi.V("services", "expire", "600", "mode", "operation", "product_domain", "1")
	for _, n := range []string{"cardmng", "dlstatus", "eacoin", "facility", "message", "package", "pcbevent", "pcbtracker", "pkglist", "posevent"} {
		root.Append(item(n, url))
	}
	for _, s := range b.ExtraServices {
		root.Append(item(s.Name, url))
	}
	root.Append(item("ntp", "ntp://pool.ntp.org/"))

	routerIP := b.Proto.ClientIP
	if machine != nil {
		if arcade := b.Data.Arcade.GetArcade(ctx, machine.Int("arcade")); rowStr(arcade, "ip") != "" {
			routerIP = rowStr(arcade, "ip")
		}
	}
	root.Append(item("keepalive", fmt.Sprintf("http://127.0.0.1/core/keepalive?pa=127.0.0.1&ia=%s&ga=%s&ma=%s&t1=2&t2=10",
		routerIP, b.Core.Eamuse.KeepaliveGatewayAddr(), b.Core.Eamuse.KeepaliveCenterAddr())))
	return root, nil
}

// HandlePcbtrackerAlive is handle_pcbtracker_alive.
func (b *Base) HandlePcbtrackerAlive(ctx context.Context, req *eaapi.Node) (*eaapi.Node, error) {
	return void("pcbtracker", "ecenable", "1", "eclimit", "0", "expire", "600", "limit", "0", "status", "0",
		"time", strconv.FormatInt(time.Now().Unix(), 10))
}

// allnetCountryNames maps AllnetCountryCode values to member names.
var allnetCountryNames = map[string]string{
	"JPN": "JAPAN", "USA": "UNITED_STATES", "HKG": "HONG_KONG", "SGP": "SINGAPORE",
	"KOR": "SOUTH_KOREA", "TWN": "TAIWAN", "CHN": "CHINA", "AUS": "AUSTRALIA",
	"IDN": "INDONESIA", "MMR": "MYANMAR", "MYS": "MALAYSIA", "NZL": "NEW_ZEALAND",
	"PHL": "PHILIPPINES", "THA": "THAILAND",
}

// eaCountryCodes maps EaCountryCode member names to values. PHILLIPINES is
// spelled as in core/const.py, so the Philippines falls back to JAPAN.
var eaCountryCodes = map[string]string{
	"JAPAN": "JP", "HONG_KONG": "HK", "TAIWAN": "TW", "SOUTH_KOREA": "KR",
	"UNITED_STATES": "US", "THAILAND": "TH", "INDONESIA": "ID", "SINGAPORE": "SG",
	"PHILLIPINES": "PH", "MACAO": "MO",
}

// eaCountry is EaCountryCode.from_allnet(AllnetCountryCode(c)) with the
// JAPAN fallback of handle_facility_get: (name, value).
func eaCountry(allnet any) (string, string) {
	if s, ok := allnet.(string); ok {
		if name, ok := allnetCountryNames[s]; ok {
			if v, ok := eaCountryCodes[name]; ok {
				return name, v
			}
		}
	}
	return "JAPAN", "JP"
}

// HandleFacilityGet is handle_facility_get.
func (b *Base) HandleFacilityGet(ctx context.Context, req *eaapi.Node) (*eaapi.Node, error) {
	root := eaapi.V("facility", "expire", "600")
	ipInt := int64(0x7f000001)
	if ip := net.ParseIP(b.Proto.ClientIP).To4(); ip != nil && strings.Count(b.Proto.ClientIP, ".") == 3 {
		ipInt = int64(ip[0])<<24 | int64(ip[1])<<16 | int64(ip[2])<<8 | int64(ip[3])
	}
	cal := eaapi.V("calendar")
	cal.Add("year", eaapi.S16, time.Now().Year())
	cal.Add("holiday", eaapi.S16, 0)
	root.Append(cal)

	var (
		arcade  db.Row
		name    = "ARTEMiS"
		region  = "JP-1"
		eaName  = "JAPAN"
		eaValue = "JP"
		mech    *jsonx.Obj
	)
	machine := b.Data.Arcade.GetBemaniMachine(ctx, b.Proto.PCBID)
	if machine != nil {
		if !machine.IsNil("arcade") {
			arcade = b.Data.Arcade.GetArcade(ctx, machine.Int("arcade"))
		}
		if arcade == nil {
			return nil, errors.New("machine has no arcade")
		}
		country := machine.Get("country")
		if country == nil {
			country = arcade.Get("country")
		}
		eaName, eaValue = eaCountry(country)
		region = ""
		if eaName == "JAPAN" {
			rid := int64(1)
			if !arcade.IsNil("region_id") {
				rid = arcade.Int("region_id")
			}
			region = fmt.Sprintf("JP-%d", rid)
		}
		if rowStr(machine, "name") != "" {
			name = rowStr(machine, "name")
		} else if !arcade.IsNil("name") {
			name = arcade.Str("name")
		}
		mech = machine.Obj("data")
	}
	id := "JP-0"
	if machine != nil {
		id = fmt.Sprintf("%s-%d", eaValue, arcade.Int("id"))
	}
	loc := eaapi.V("location")
	loc.Add("id", eaapi.Str, id)
	loc.Add("country", eaapi.Str, eaValue)
	loc.Add("region", eaapi.Str, region)
	loc.Add("name", eaapi.Str, name)
	loc.Add("type", eaapi.U8, 0)
	loc.Add("countryname", eaapi.Str, eaName)
	loc.Add("countryjname", eaapi.Str, eaName)
	loc.Add("regionname", eaapi.Str, eaValue)
	loc.Add("regionjname", eaapi.Str, eaValue)
	loc.Add("customercode", eaapi.Str, "DUMMY")
	loc.Add("companycode", eaapi.Str, "DUMMY")
	loc.Add("latitude", eaapi.S32, 0)
	loc.Add("longitude", eaapi.S32, 0)
	loc.Add("accuracy", eaapi.U8, 0)
	root.Append(loc)

	line := eaapi.V("line")
	line.Add("id", eaapi.Str, ".")
	line.Add("class", eaapi.U8, 0)
	root.Append(line)

	port := func(k string) int64 {
		if mech != nil && mech.Has(k) {
			return mech.Int(k)
		}
		return 5730
	}
	portfw := eaapi.V("portfw")
	portfw.Add("globalip", eaapi.IPv4, ipInt)
	portfw.Add("globalport", eaapi.U16, port("global_port"))
	portfw.Add("privateport", eaapi.U16, port("private_port"))
	root.Append(portfw)

	public := eaapi.V("public")
	public.Add("flag", eaapi.U8, 1)
	pubName := name
	if pubName == "" {
		pubName = "."
	}
	public.Add("name", eaapi.Str, pubName)
	public.Add("latitude", eaapi.Str, "0")
	public.Add("longitude", eaapi.Str, "0")
	root.Append(public)

	share := eaapi.V("share")
	eacoin := eaapi.V("eacoin")
	eacoin.Add("notchamount", eaapi.S32, 3000)
	eacoin.Add("notchcount", eaapi.S32, 3)
	eacoin.Add("supplylimit", eaapi.S32, 10000)
	eapass := eaapi.V("eapass")
	eapass.Add("valid", eaapi.U16, 365)
	url := eaapi.V("url")
	url.Add("eapass", eaapi.Str, "www.ea-pass.konami.net")
	url.Add("arcadefan", eaapi.Str, "www.konami.jp/am")
	url.Add("konaminetdx", eaapi.Str, "http://am.573.jp")
	url.Add("konamiid", eaapi.Str, "https://id.konami.net")
	url.Add("eagate", eaapi.Str, "http://eagate.573.jp")
	share.Append(eacoin, eapass, url)
	root.Append(share)
	return root, nil
}

// cardByKonamiID is _get_card_by_konami_id: an E004 binding first, then
// the cabinet IDm.
func (b *Base) cardByKonamiID(ctx context.Context, cardID string) db.Row {
	if c := b.Data.Card.GetEamuseCardByAccessCode(ctx, cardID); c != nil {
		return c
	}
	return b.Data.Card.GetEamuseCardByIdm(ctx, cardID)
}

func cardmngStatus(code string) (*eaapi.Node, error) { return void("cardmng", "status", code) }

const (
	pinMaxFailures = 5
	pinWindow      = 5 * time.Minute
)

type pinFailEntry struct {
	count int
	until time.Time
}

var (
	pinFailMu sync.Mutex
	pinFails  = map[int64]pinFailEntry{}
)

func pinRateLimited(cardID int64, now time.Time) bool {
	pinFailMu.Lock()
	defer pinFailMu.Unlock()
	e, ok := pinFails[cardID]
	if !ok {
		return false
	}
	if now.After(e.until) {
		delete(pinFails, cardID)
		return false
	}
	return e.count >= pinMaxFailures
}

func recordPinFailure(cardID int64, now time.Time) {
	pinFailMu.Lock()
	defer pinFailMu.Unlock()
	if len(pinFails) > 1024 {
		for k, v := range pinFails {
			if now.After(v.until) {
				delete(pinFails, k)
			}
		}
	}
	e := pinFails[cardID]
	if now.After(e.until) {
		e = pinFailEntry{count: 0, until: now.Add(pinWindow)}
	}
	e.count++
	e.until = now.Add(pinWindow)
	pinFails[cardID] = e
}

func clearPinFailures(cardID int64) {
	pinFailMu.Lock()
	delete(pinFails, cardID)
	pinFailMu.Unlock()
}

func verifyCardPin(cardID int64, storedPin, providedPin string) (matched bool, limited bool) {
	now := time.Now()
	if pinRateLimited(cardID, now) {
		return false, true
	}
	if subtle.ConstantTimeCompare([]byte(storedPin), []byte(providedPin)) == 1 {
		clearPinFailures(cardID)
		return true, false
	}
	recordPinFailure(cardID, now)
	return false, false
}

// HandleCardmngInquire is handle_cardmng_inquire.
func (b *Base) HandleCardmngInquire(ctx context.Context, req *eaapi.Node) (*eaapi.Node, error) {
	cm := req.Child("cardmng")
	cardID, cardType := cm.Attr("cardid"), cm.Attr("cardtype")
	b.Log.Infof("Inquire access code for cardid %s (type %s)", cardID, cardType)
	binded := "0"

	card := b.cardByKonamiID(ctx, cardID)
	if card == nil {
		b.Log.Infof("Cardid %s (type %s) does not exist", cardID, cardType)
		return cardmngStatus("112")
	}
	userID, cid := card.Int("user"), card.Int("id")
	if card.Bool("is_banned") || card.Bool("is_locked") ||
		(b.Data.Perm != nil && b.Data.Perm.IsUserCabinetRestricted(ctx, userID, store.GameKeyFromCode(b.Game))) {
		b.Log.Warnf("Blocked cardmng.inquire for banned/locked/restricted card %s (user %d, game %s)", cardID, userID, b.Game)
		return cardmngStatus("110")
	}
	if card.IsNil("idm") && strings.HasPrefix(strings.ToUpper(cardID), "E004") {
		b.Data.Card.SetEamuseIdmByCardId(ctx, cid, cardID)
	}
	if card.IsNil("pin") {
		b.Log.Infof("Card %s (type %s) does not have pin set", cardID, cardType)
		return cardmngStatus("112")
	}
	refid, ok := b.Data.User.GetRefidByUser(ctx, userID, b.Game, b.Version, &cid)
	if ok {
		if b.self().CheckProfile(ctx, refid) {
			binded = "1"
		}
	} else {
		for _, prev := range b.self().PreviousVersions() {
			if old, ok2 := b.Data.User.GetRefidByUser(ctx, userID, prev.Game, prev.Version, &cid); ok2 {
				if b.self().CheckSuccessionProfile(ctx, old) {
					binded = "1"
				}
				refid, ok = old, true
				b.Data.User.UpdateRefidVersion(ctx, refid, b.Version)
				break
			}
		}
		if !ok {
			refid, _ = b.Data.User.CreateRefid(ctx, userID, b.Game, b.Version, &cid)
		}
	}
	newflag := "1"
	if binded == "1" {
		newflag = "0"
	}
	// Order matters here.
	return void("cardmng", "binded", binded, "dataid", refid, "ecflag", "1", "expired", "0", "extidflag", "1",
		"newflag", newflag, "refid", refid, "status", "0", "useridflag", "1")
}

// HandleCardmngAuthpass is handle_cardmng_authpass.
func (b *Base) HandleCardmngAuthpass(ctx context.Context, req *eaapi.Node) (*eaapi.Node, error) {
	cm := req.Child("cardmng")
	refid, passwd := cm.Attr("refid"), cm.Attr("pass")
	rid := b.Data.User.GetRefidInfoByRefid(ctx, refid)
	if rid == nil {
		b.Log.Warnf("Refid %s does not exist from %s", refid, b.Proto.PCBID)
		return cardmngStatus("112")
	}
	var card db.Row
	if !rid.IsNil("eamuse_card") {
		card = b.Data.Card.GetEamuseCardById(ctx, rid.Int("eamuse_card"))
	}
	if card == nil || card.IsNil("pin") {
		b.Log.Warnf("No card pin set for %s from %s", refid, b.Proto.PCBID)
		return cardmngStatus("112")
	}
	ok, limited := verifyCardPin(card.Int("id"), card.Str("pin"), passwd)
	if !ok {
		if limited {
			b.Log.Warnf("PIN rate limit exceeded for refid %s from %s", refid, b.Proto.PCBID)
		} else {
			b.Log.Warnf("Password fail for refid %s from %s", refid, b.Proto.PCBID)
		}
		return cardmngStatus("116")
	}
	b.Log.Infof("Refid %s successfull pin from %s", refid, b.Proto.PCBID)
	return void("cardmng")
}

func isDigits(s string) bool {
	for _, r := range s {
		if r < '0' || r > '9' {
			return false
		}
	}
	return s != ""
}

// HandleCardmngGetrefid is handle_cardmng_getrefid: registers a new card to
// the cabinet's arcade owner when allowed.
func (b *Base) HandleCardmngGetrefid(ctx context.Context, req *eaapi.Node) (*eaapi.Node, error) {
	cm := req.Child("cardmng")
	cardID, cardType := cm.Attr("cardid"), cm.Attr("cardtype")
	passwd, hasPass := cm.Lookup("passwd")
	if !hasPass {
		return nil, errors.New("cardmng.getrefid without passwd")
	}
	if len([]rune(passwd)) != 4 || !isDigits(passwd) {
		b.Log.Errorf("handle_cardmng_getrefid: Invalid password format for card %s (type %s)", cardID, cardType)
		return cardmngStatus("116")
	}
	var userID int64
	card := b.cardByKonamiID(ctx, cardID)
	if card == nil {
		if !b.Core.Server.AllowUserRegistration() {
			b.Log.Errorf("Registration of card %s (type %s) blocked!", cardID, cardType)
			return cardmngStatus("110")
		}
		owner, ok := b.Data.Arcade.GetMachineOwner(ctx, b.Proto.PCBID)
		if !ok {
			b.Log.Errorf("handle_cardmng_getrefid: No unique arcade owner for PCBID %s", b.Proto.PCBID)
			return cardmngStatus("110")
		}
		if b.Data.User.GetUser(ctx, owner) == nil {
			b.Log.Errorf("handle_cardmng_getrefid: Arcade owner %d does not exist", owner)
			return cardmngStatus("110")
		}
		userID = owner
		var kid string
		var err error
		if cardType == "2" { // type 2 cards could also be used on SEGA games
			kid, err = store.ToAccessCode(cardID)
		} else {
			kid, err = eaapi.UIDToKonami(cardID, []byte(b.Core.Eamuse.CardKey()))
		}
		if err != nil {
			return nil, fmt.Errorf("card %s: %w", cardID, err)
		}
		id, ok := b.Data.Card.CreateEamuseCard(ctx, userID, kid)
		if !ok {
			b.Log.Errorf("handle_cardmng_getrefid: Failed to create card for user %d!", userID)
			return cardmngStatus("110")
		}
		b.Data.User.SetEamuseCardPin(ctx, id, passwd)
		b.Data.Card.SetEamuseIdmByCardId(ctx, id, cardID)
		if card = b.Data.Card.GetEamuseCardById(ctx, id); card == nil {
			return nil, fmt.Errorf("card %d vanished", id)
		}
	} else {
		userID = card.Int("user")
		if !card.IsNil("pin") {
			if ok, _ := verifyCardPin(card.Int("id"), card.Str("pin"), passwd); !ok {
				b.Log.Errorf("handle_cardmng_getrefid: PIN mismatch for bound card %s", cardID)
				return cardmngStatus("116")
			}
		}
		if card.IsNil("pin") {
			b.Data.User.SetEamuseCardPin(ctx, card.Int("id"), passwd)
		}
		if card.IsNil("idm") {
			b.Data.Card.SetEamuseIdmByCardId(ctx, card.Int("id"), cardID)
		}
	}
	cid := card.Int("id")
	refid, ok := b.Data.User.CreateRefid(ctx, userID, b.Game, b.Version, &cid)
	if !ok {
		b.Log.Errorf("handle_cardmng_getrefid: Failed to create refid for user %d game %s version %d!", userID, b.Game, b.Version)
		return cardmngStatus("110")
	}
	return void("cardmng", "dataid", refid, "refid", refid)
}

// HandleCardmngBindmodel is handle_cardmng_bindmodel. Python called
// bind_profile without awaiting it, so it never ran; that is kept.
func (b *Base) HandleCardmngBindmodel(ctx context.Context, req *eaapi.Node) (*eaapi.Node, error) {
	refid := req.Child("cardmng").Attr("refid")
	rid := b.Data.User.GetRefidInfoByRefid(ctx, refid)
	if rid == nil {
		return nil, fmt.Errorf("bindmodel: unknown refid %s", refid)
	}
	if rid.Str("game") != b.Game && rid.Int("version") != int64(b.Version) {
		b.Log.Warnf("Game %s v%d requested refid bind that belongs to %s v%d", b.Game, b.Version, rid.Str("game"), rid.Int("version"))
	}
	return void("cardmng", "dataid", refid, "refid", refid)
}

// HandleCardmngGetkeepspan is handle_cardmng_getkeepspan.
func (b *Base) HandleCardmngGetkeepspan(ctx context.Context, req *eaapi.Node) (*eaapi.Node, error) {
	return void("cardmng", "keepspan", "30")
}

// HandleCardmngGetdatalist is handle_cardmng_getdatalist.
func (b *Base) HandleCardmngGetdatalist(ctx context.Context, req *eaapi.Node) (*eaapi.Node, error) {
	return void("cardmng")
}

// HandlePcbeventPut is handle_pcbevent_put: each event goes to event_log.
func (b *Base) HandlePcbeventPut(ctx context.Context, req *eaapi.Node) (*eaapi.Node, error) {
	for _, it := range req.Child("pcbevent").All("item") {
		nameN, valN := it.Child("name"), it.Child("value")
		if nameN == nil || valN == nil {
			return nil, errors.New("pcbevent item without name or value")
		}
		name, value := nameN.Text(), valN.Int()
		readable := b.self().DecodePcbevent(name, value)
		b.Log.Infof("PCB Event: %s | %s | %s", b.Proto.Model, b.Proto.PCBID, readable)
		var pcbid any
		if b.Proto.HasPCBID {
			pcbid = b.Proto.PCBID
		}
		b.Data.Base.LogEvent(ctx, "eamuse", "PCBEVENT", int(logging.Info), readable,
			jsonx.O("model", b.Proto.Model.String(), "pcbid", pcbid, "value", value, "evt_raw", name),
			0, 0, 0, b.Proto.ClientIP, b.Proto.Model.GameCode, strconv.FormatInt(b.Proto.Model.Ext, 10))
	}
	return void("pcbevent")
}

// HandlePackageList is handle_package_list.
func (b *Base) HandlePackageList(ctx context.Context, req *eaapi.Node) (*eaapi.Node, error) {
	return void("package")
}

// HandlePackageIntend is handle_package_intend.
func (b *Base) HandlePackageIntend(ctx context.Context, req *eaapi.Node) (*eaapi.Node, error) {
	return void("package")
}

func eacoinStatus(code string) (*eaapi.Node, error) { return void("eacoin", "status", code) }

func childText(req *eaapi.Node, path string) (string, error) {
	n := req.Path(path)
	if n == nil {
		return "", fmt.Errorf("missing %s", path)
	}
	return n.Text(), nil
}

func childInt(req *eaapi.Node, path string) (int64, error) {
	n := req.Path(path)
	if n == nil {
		return 0, fmt.Errorf("missing %s", path)
	}
	return n.Int(), nil
}

// balanceArcade is the wallet's arcade: nil for global balances.
func (b *Base) balanceArcade(machine db.Row) *int64 {
	if b.Core.Eamuse.GlobalPaseliBalances() || machine == nil || machine.IsNil("arcade") {
		return nil
	}
	a := machine.Int("arcade")
	return &a
}

// HandleEacoinCheckin is handle_eacoin_checkin: opens a PASELI session.
func (b *Base) HandleEacoinCheckin(ctx context.Context, req *eaapi.Node) (*eaapi.Node, error) {
	cardID, err := childText(req, "eacoin/cardid")
	if err != nil {
		return nil, err
	}
	passwd, err := childText(req, "eacoin/passwd")
	if err != nil {
		return nil, err
	}
	var accessCode string
	var userID int64
	hasUser := false
	card := b.Data.Card.GetEamuseCardByIdm(ctx, cardID)
	if card == nil && strings.HasPrefix(cardID, "E004") {
		card = b.Data.Card.GetEamuseCardByAccessCode(ctx, cardID)
	}
	if card != nil {
		if card.IsNil("idm") && strings.HasPrefix(strings.ToUpper(cardID), "E004") {
			b.Data.Card.SetEamuseIdmByCardId(ctx, card.Int("id"), cardID)
		}
		accessCode, userID, hasUser = card.Str("access_code"), card.Int("user"), true
	} else {
		ac, err := store.ToAccessCode(cardID)
		if err != nil {
			b.Log.Warnf("Invalid e-amusement card ID %s from %s", cardID, b.Proto.PCBID)
			return eacoinStatus("112")
		}
		accessCode = ac
		if card = b.Data.Card.GetEamuseCardByAccessCode(ctx, ac); card != nil {
			userID, hasUser = card.Int("user"), true
		}
	}
	machine := b.Data.Arcade.GetBemaniMachine(ctx, b.Proto.PCBID)
	if !hasUser {
		b.Log.Warnf("Card %s not registered from %s", accessCode, b.Proto.PCBID)
		return eacoinStatus("112")
	}
	if card.IsNil("pin") {
		b.Log.Warnf("No card pin set for card %s from %s", accessCode, b.Proto.PCBID)
		return eacoinStatus("109")
	}
	if ok, limited := verifyCardPin(card.Int("id"), card.Str("pin"), passwd); !ok {
		if limited {
			b.Log.Warnf("PIN rate limit exceeded for access code %s from %s", accessCode, b.Proto.PCBID)
		} else {
			b.Log.Warnf("Password fail for access code %s from %s", accessCode, b.Proto.PCBID)
		}
		return eacoinStatus("116")
	}
	if machine == nil {
		b.Log.Errorf("Unregistered machine %s attempted paseli checkin!", b.Proto.PCBID)
		return eacoinStatus("110")
	}
	b.Log.Infof("Paseli checkin for user %d", userID)

	bal := int64(InfinitePaseliBalance)
	if !b.Core.Eamuse.GlobalInfinitePaseli() {
		arcade := b.balanceArcade(machine)
		wallet := b.Data.User.GetPaseliBalanceByUserArcade(ctx, userID, arcade)
		if wallet == nil {
			bal = 0
			b.Data.User.CreatePaseliBalance(ctx, userID, arcade, 0)
		} else if !wallet.Bool("is_infinite") {
			bal = wallet.Int("balance")
		}
	}
	sesh, ok := b.Data.User.CreatePaseliSession(ctx, userID, machine.Int("id"), b.Proto.Model.GameCode)
	if !ok {
		b.Log.Errorf("Failed to start paseli session for user %d at machine %s running %s", userID, b.Proto.PCBID, b.Proto.Model)
		return eacoinStatus("116")
	}
	eacoin := eaapi.V("eacoin")
	eacoin.Add("balance", eaapi.S32, bal)
	eacoin.Add("sessid", eaapi.Str, sesh)
	eacoin.Add("acstatus", eaapi.U8, 0)
	eacoin.Add("sequence", eaapi.S16, 0)
	eacoin.Add("acid", eaapi.Str, "PASELI_AC_ID")
	eacoin.Add("acname", eaapi.Str, "PASELI_AC_NAME")
	eacoin.Add("inshopcharge", eaapi.U8, 0)
	return eacoin, nil
}

// sessionMatchesMachine verifies that the requesting cabinet owns session.
func (b *Base) sessionMatchesMachine(ctx context.Context, machine db.Row) bool {
	if machine == nil {
		return false
	}
	if pcbid := rowStr(machine, "pcbid"); pcbid != "" {
		return pcbid == b.Proto.PCBID
	}
	reqMachine := b.Data.Arcade.GetBemaniMachine(ctx, b.Proto.PCBID)
	return reqMachine != nil && reqMachine.Int("id") == machine.Int("id")
}

// HandleEacoinConsume is handle_eacoin_consume: charges a PASELI session.
func (b *Base) HandleEacoinConsume(ctx context.Context, req *eaapi.Node) (*eaapi.Node, error) {
	sesh, err := childText(req, "eacoin/sessid")
	if err != nil {
		return nil, err
	}
	seq, err := childInt(req, "eacoin/sequence")
	if err != nil {
		return nil, err
	}
	amount, err := childInt(req, "eacoin/payment")
	if err != nil {
		return nil, err
	}
	detail, err := childText(req, "eacoin/detail")
	if err != nil {
		return nil, err
	}
	eacoin := eaapi.V("eacoin")
	eacoin.Add("autocharge", eaapi.U8, 0)
	fail := func() (*eaapi.Node, error) {
		eacoin.Add("acstatus", eaapi.U8, 1)
		eacoin.Add("balance", eaapi.S32, 0)
		return eacoin, nil
	}
	if amount <= 0 {
		b.Log.Errorf("%s attempted non-positive paseli payment %d on session %s!", b.Proto.PCBID, amount, sesh)
		return fail()
	}
	session := b.Data.User.GetPaseliSessionById(ctx, sesh)
	if session == nil {
		b.Log.Errorf("Paseli session %s sent by %s does not exist!", sesh, b.Proto.PCBID)
		return fail()
	}
	if !session.IsNil("closed") {
		b.Log.Errorf("%s attempted to add transaction to closed Paseli session %s!", b.Proto.PCBID, sesh)
		return fail()
	}
	if time.Since(session.Time("opened")) > 24*time.Hour {
		b.Log.Errorf("%s attempted to add transaction to stale Paseli session %s!", b.Proto.PCBID, sesh)
		b.Data.User.ClosePaseliSession(ctx, sesh)
		return fail()
	}
	machine := b.Data.Arcade.GetMachine(ctx, "", session.Int("machine"))
	if !b.sessionMatchesMachine(ctx, machine) {
		b.Log.Errorf("%s attempted to charge Paseli session %s belonging to machine %d!", b.Proto.PCBID, sesh, session.Int("machine"))
		return fail()
	}
	readable := b.self().DecodePaseliItem(detail)
	b.Log.Infof("Paseli session %s (user %d machine %d) paid %dp for %s at machine %s (tx #%d)",
		sesh, session.Int("user"), session.Int("machine"), amount, readable, b.Proto.PCBID, seq)

	balance := InfinitePaseliBalance - amount
	acstatus := 0
	charged := true
	if !b.Core.Eamuse.GlobalInfinitePaseli() {
		balance, acstatus, charged = 0, 1, false
		wallet := b.Data.User.GetPaseliBalanceByUserArcade(ctx, session.Int("user"), b.balanceArcade(machine))
		if wallet != nil {
			switch {
			case wallet.Bool("is_infinite"):
				balance, acstatus, charged = InfinitePaseliBalance-amount, 0, true
			default:
				if newBal, ok := b.Data.User.SpendPaseliBalanceById(ctx, wallet.Int("id"), amount); ok {
					balance, acstatus, charged = newBal, 0, true
				} else {
					b.Log.Errorf("%s attempted to charge %d paseli from %d but balance was insufficient!", b.Proto.PCBID, amount, session.Int("user"))
					if cur := b.Data.User.GetPaseliBalanceByUserArcade(ctx, session.Int("user"), b.balanceArcade(machine)); cur != nil {
						balance = cur.Int("balance")
					}
				}
			}
		}
	}
	if charged {
		b.Data.User.PutPaseliTransaction(ctx, session.Str("id"), seq, -amount, detail, readable)
	}
	eacoin.Add("acstatus", eaapi.U8, acstatus)
	eacoin.Add("balance", eaapi.S32, balance)
	return eacoin, nil
}

// HandleEacoinOpcheckin is handle_eacoin_opcheckin.
func (b *Base) HandleEacoinOpcheckin(ctx context.Context, req *eaapi.Node) (*eaapi.Node, error) {
	eacoin := eaapi.V("eacoin")
	eacoin.Add("sessid", eaapi.Str, fmt.Sprintf("OPCK-%s-%d", b.Proto.PCBID, time.Now().Unix()))
	return eacoin, nil
}

// HandleEacoinGetlog is handle_eacoin_getlog.
func (b *Base) HandleEacoinGetlog(ctx context.Context, req *eaapi.Node) (*eaapi.Node, error) {
	logtype, err := childText(req, "eacoin/logtype")
	if err != nil {
		return nil, err
	}
	topic := eaapi.V(logtype)
	topic.Add("sumdate", eaapi.Str, time.Now().Format("2006-01-02"))
	topic.Add("sumfrom", eaapi.Str, "2024-04-07 19:00:00")
	topic.Add("sumto", eaapi.Str, "2024-04-14 19:00:00")
	return eaapi.V("eacoin").Append(topic, eaapi.New("processing", eaapi.U8, 0)), nil
}

// HandleEacoinCheckout is handle_eacoin_checkout.
func (b *Base) HandleEacoinCheckout(ctx context.Context, req *eaapi.Node) (*eaapi.Node, error) {
	sesh, err := childText(req, "eacoin/sessid")
	if err != nil {
		return nil, err
	}
	session := b.Data.User.GetPaseliSessionById(ctx, sesh)
	if session == nil {
		return void("eacoin")
	}
	machine := b.Data.Arcade.GetMachine(ctx, "", session.Int("machine"))
	if !b.sessionMatchesMachine(ctx, machine) {
		b.Log.Errorf("%s attempted to close Paseli session %s belonging to machine %d!", b.Proto.PCBID, sesh, session.Int("machine"))
		return eacoinStatus("110")
	}
	b.Data.User.ClosePaseliSession(ctx, sesh)
	return void("eacoin")
}

// HandleEacoinOpcheckout is handle_eacoin_opcheckout.
func (b *Base) HandleEacoinOpcheckout(ctx context.Context, req *eaapi.Node) (*eaapi.Node, error) {
	return void("eacoin")
}

// HandleEacoinOpchpass is handle_eacoin_opchpass, which returned None.
func (b *Base) HandleEacoinOpchpass(ctx context.Context, req *eaapi.Node) (*eaapi.Node, error) {
	return nil, nil
}

// HandleMessageGet is handle_message_get.
func (b *Base) HandleMessageGet(ctx context.Context, req *eaapi.Node) (*eaapi.Node, error) {
	return void("message")
}

// HandleDlstatusProgress is handle_dlstatus_progress.
func (b *Base) HandleDlstatusProgress(ctx context.Context, req *eaapi.Node) (*eaapi.Node, error) {
	prog, err := childText(req, "dlstatus/progress")
	if err != nil {
		return nil, err
	}
	b.Log.Infof("%s's update of %s is %s%% complete", b.Proto.PCBID, b.Proto.Model.GameCode, prog)
	return void("dlstatus")
}

// HandleDlstatusDone is handle_dlstatus_done.
func (b *Base) HandleDlstatusDone(ctx context.Context, req *eaapi.Node) (*eaapi.Node, error) {
	name, err := childText(req, "dlstatus/name")
	if err != nil {
		return nil, err
	}
	b.Log.Infof("%s's update of %s is complete", b.Proto.PCBID, name)
	root := eaapi.V("dlstatus")
	root.Add("progress", eaapi.S32, 1)
	return root, nil
}
