package mucha

import (
	"context"
	"crypto/cipher"
	"encoding/hex"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/PolarisPyra/Cozynet/backend/internal/config"
	"github.com/PolarisPyra/Cozynet/backend/internal/db"
	"github.com/PolarisPyra/Cozynet/backend/internal/logging"
	"github.com/PolarisPyra/Cozynet/backend/internal/router"
	"github.com/PolarisPyra/Cozynet/backend/internal/store"
	"github.com/PolarisPyra/Cozynet/backend/internal/title"

	"golang.org/x/crypto/blowfish"
)

// fakeTitle is a title servlet that answers mucha for one game code.
type fakeTitle struct{ enabled bool }

func (fakeTitle) Routes() []router.Route { return nil }
func (fakeTitle) Setup() error           { return nil }
func (fakeTitle) AllnetInfo(code string, ver int, keychip string) (string, string) {
	return "", ""
}
func (f fakeTitle) MuchaInfo() (bool, []string, []string) {
	return f.enabled, []string{"SDBT"}, []string{"ABxN"}
}

// plainTitle does not implement MuchaServlet.
type plainTitle struct{}

func (plainTitle) Routes() []router.Route { return nil }
func (plainTitle) Setup() error           { return nil }
func (plainTitle) AllnetInfo(code string, ver int, keychip string) (string, string) {
	return "", ""
}

const sendDate = "20240102"

func setup(t *testing.T, allowUnregistered, withDB bool) (*Servlet, *db.DB) {
	cfg := config.NewCore(config.FromMap("core", map[string]any{
		"server": map[string]any{"log_dir": t.TempDir(), "hostname": "mucha.example", "port": 8080,
			"allow_unregistered_serials": allowUnregistered},
	}))
	d := &db.DB{Log: logging.Nop()}
	if withDB {
		dsn := os.Getenv("DIANA_TEST_PG")
		if dsn == "" {
			t.Skip("DIANA_TEST_PG not set")
		}
		var err error
		if d, err = db.OpenDSN(context.Background(), dsn, logging.New("", "", "Database", logging.Info)); err != nil {
			t.Fatal(err)
		}
		if _, err := d.MigrateUp(context.Background(), 0); err != nil {
			t.Fatal(err)
		}
		t.Cleanup(d.Close)
	}
	reg := &title.Registry{
		Servlets: map[string]title.Servlet{"SDBT": fakeTitle{true}, "SDCA": plainTitle{}, "SDZZ": fakeTitle{false}},
		Codes:    []string{"SDBT", "SDCA", "SDZZ"},
	}
	s := New(cfg, store.New(d, cfg), reg)
	s.Now = func() time.Time { return time.Date(2024, 1, 2, 3, 4, 5, 0, time.UTC) }
	return s, d
}

// encryptSerial is the client side of the boardauth serial encryption.
func encryptSerial(t *testing.T, date, serial string) string {
	var key []byte
	for x := 0; x < 8; x++ {
		key = append(key, date[(x-1)&7])
	}
	block, err := blowfish.NewCipher(key)
	if err != nil {
		t.Fatal(err)
	}
	pt := []byte(serial)
	for len(pt)%8 != 0 {
		pt = append(pt, 0)
	}
	ct := make([]byte, len(pt))
	cipher.NewCBCEncrypter(block, key).CryptBlocks(ct, pt)
	return strings.ToUpper(hex.EncodeToString(ct))
}

func post(h http.HandlerFunc, body string) (int, string) {
	r := httptest.NewRequest("POST", "/mucha_front/x", strings.NewReader(body))
	w := httptest.NewRecorder()
	h(w, r)
	return w.Code, w.Body.String()
}

func authBody(t *testing.T, serial, placeID string) string {
	return "gameVer=1.30&sendDate=" + sendDate + "&serialNum=" + encryptSerial(t, sendDate, serial) +
		"&gameCd=SDBT&boardType=1&boardId=ABLN1234567&mac=00-11-22-33-44-55&placeId=" + placeID +
		"&storeRouterIp=192.168.1.1&countryCd=JPN&useToken=0&allToken=0"
}

func parse(s string) ([]string, map[string]string) {
	var keys []string
	vals := map[string]string{}
	for _, kv := range strings.Split(s, "&") {
		k, v, _ := strings.Cut(kv, "=")
		keys = append(keys, k)
		vals[k] = v
	}
	return keys, vals
}

const authKeys = "RESULTS,AUTH_INTERVAL,SERVER_TIME,SERVER_TIME_UTC,CHARGE_URL,FILE_URL,URL_1,URL_2,URL_3,PLACE_ID,COUNTRY_CD," +
	"SHOP_NAME,SHOP_NICKNAME,AREA_0,AREA_1,AREA_2,AREA_3,AREA_FULL_0,AREA_FULL_1,AREA_FULL_2,AREA_FULL_3,SHOP_NAME_EN," +
	"SHOP_NICKNAME_EN,AREA_0_EN,AREA_1_EN,AREA_2_EN,AREA_3_EN,AREA_FULL_0_EN,AREA_FULL_1_EN,AREA_FULL_2_EN,AREA_FULL_3_EN," +
	"PREFECTURE_ID,EXPIRATION_DATE,USE_TOKEN,CONSUME_TOKEN,DONGLE_FLG,FORCE_BOOT"

func TestRegistry(t *testing.T) {
	s, _ := setup(t, false, false)
	if len(s.Registry) != 1 || s.Registry["SDBT"] != "ABxN" {
		t.Fatalf("%v", s.Registry)
	}
	var got []string
	for _, r := range s.Routes() {
		got = append(got, r.Path)
	}
	if strings.Join(got, ",") != "/mucha_front/boardauth.do,/mucha_front/updatacheck.do,/mucha_front/downloadstate.do" {
		t.Fatal(got)
	}
}

func TestBoardauthRejects(t *testing.T) {
	s, _ := setup(t, false, false)
	for name, body := range map[string]string{
		"missing":     "gameVer=1.30&gameCd=SDBT",
		"unknown":     strings.Replace(authBody(t, "ABLN09876543", ""), "gameCd=SDBT", "gameCd=SXXX", 1),
		"bad hex":     "gameVer=1.30&sendDate=" + sendDate + "&serialNum=XYZ&gameCd=SDBT&countryCd=JPN",
		"misaligned":  "gameVer=1.30&sendDate=" + sendDate + "&serialNum=0011&gameCd=SDBT&countryCd=JPN",
		"not utf8":    "gameVer=\xff",
		"three parts": "gameVer=1=2&sendDate=" + sendDate,
	} {
		if code, body := post(s.HandleBoardauth, body); code != 200 || body != "RESULTS=000" {
			t.Errorf("%s: %d %q", name, code, body)
		}
	}
	// sendDate shorter than 8 characters raised outside the try: 500.
	code, _ := post(s.HandleBoardauth, "gameVer=1.30&sendDate=2024&serialNum=00&gameCd=SDBT&countryCd=JPN")
	if code != 500 {
		t.Errorf("short sendDate: %d", code)
	}
}

func TestBoardauthUnregistered(t *testing.T) {
	// The machine lookup runs first, so this needs the database too.
	s, _ := setup(t, true, true)
	code, body := post(s.HandleBoardauth, authBody(t, "ABLN09876543", ""))
	keys, vals := parse(body)
	if code != 200 || strings.Join(keys, ",") != authKeys {
		t.Fatalf("%d %q", code, body)
	}
	local := s.Now().Local().Format("200601021504")
	for k, v := range map[string]string{"RESULTS": "001", "SERVER_TIME": local, "SERVER_TIME_UTC": "202401020304",
		"CHARGE_URL": "https://mucha.example:8080/charge/", "URL_3": "https://mucha.example:8080/url3/",
		"PLACE_ID": "JPN123", "EXPIRATION_DATE": "null", "AREA_FULL_0": "", "PREFECTURE_ID": "1"} {
		if vals[k] != v {
			t.Errorf("%s = %q, want %q", k, vals[k], v)
		}
	}
}

func TestBoardauthRegistered(t *testing.T) {
	s, d := setup(t, false, true)
	ctx := context.Background()
	const netid = "ABxN9876543"
	d.Run(ctx, "DELETE FROM machine WHERE serial = $1", netid)
	name := "Mucha Holder Arcade"
	holder, ok := s.Data.Arcade.CreateArcade(ctx, &name, nil, "JPN", 0, "", "", 1)
	if !ok {
		t.Fatal("create arcade")
	}
	mid, ok := s.Data.Arcade.CreateMachine(ctx, holder, netid, nil, nil, false, nil)
	if !ok {
		t.Fatal("create machine")
	}
	// Python reads the arcade with the machine id: make sure one exists.
	created := false
	if s.Data.Arcade.GetArcade(ctx, mid) == nil {
		if _, err := d.Exec(ctx, "INSERT INTO arcade (id, name, nickname, country, city, region_id) VALUES ($1, 'Mucha Arcade', 'MA', 'JPN', 'Shibuya', 13)", mid); err != nil {
			t.Fatal(err)
		}
		created = true
	}
	t.Cleanup(func() {
		d.Run(ctx, "DELETE FROM machine WHERE id = $1", mid)
		d.Run(ctx, "DELETE FROM arcade WHERE id = $1", holder)
		if created {
			d.Run(ctx, "DELETE FROM arcade WHERE id = $1", mid)
		}
	})
	arcade := s.Data.Arcade.GetArcade(ctx, mid)

	_, body := post(s.HandleBoardauth, authBody(t, "ABLN09876543", ""))
	keys, vals := parse(body)
	if strings.Join(keys, ",") != authKeys {
		t.Fatalf("%q", body)
	}
	country := "JPN"
	if c := arcade.Str("country"); c != "" {
		country = c
	}
	want := map[string]string{
		"RESULTS": "001", "COUNTRY_CD": country, "AREA_1": country, "AREA_FULL_1_EN": country,
		"AREA_2": arcade.Str("city"), "AREA_3": "", "PREFECTURE_ID": fmt.Sprint(arcade.Get("region_id")),
		"PLACE_ID": fmt.Sprintf("%s%04X", country, mid), "SHOP_NAME": arcade.Str("name"),
	}
	if created {
		want["AREA_0"], want["SHOP_NICKNAME_EN"], want["PREFECTURE_ID"] = "13", "MA", "13"
	}
	for k, v := range want {
		if vals[k] != v {
			t.Errorf("%s = %q, want %q", k, vals[k], v)
		}
	}

	// A serial with no machine is refused.
	if _, body = post(s.HandleBoardauth, authBody(t, "ABLN09876542", "")); body != "RESULTS=000" {
		t.Fatalf("unknown serial: %q", body)
	}

	// A placeId in the request wins.
	_, body = post(s.HandleBoardauth, authBody(t, "ABLN09876543", "JPN0FF"))
	if _, vals = parse(body); vals["PLACE_ID"] != "JPN0FF" {
		t.Fatalf("%q", body)
	}
}

func TestUpdatecheckAndDlstate(t *testing.T) {
	s, _ := setup(t, false, false)
	_, body := post(s.HandleUpdatecheck, "gameVer=1.30&gameCd=SDBT&serialNum=ABLN1234567&countryCd=JPN")
	want := "RESULTS=001&EXE_VER=1.30&UPDATE_VER_1=1.30&UPDATE_URL_1=http://mucha.example:8080/updUrl1/&UPDATE_SIZE_1=20" +
		"&CHECK_CRC_1=0000000000000000&CHECK_URL_1=http://mucha.example:8080/checkUrl/&CHECK_SIZE_1=20&INFO_SIZE_1=0" +
		"&COM_SIZE_1=0&COM_TIME_1=0&LAN_INFO_SIZE_1=0&USER_ID=&PASSWORD="
	if body != want {
		t.Fatalf("%q", body)
	}
	if _, body = post(s.HandleUpdatecheck, "gameVer=1.30&gameCd=SXXX"); body != "RESULTS=000" {
		t.Fatalf("%q", body)
	}
	if _, body = post(s.HandleDlstate, "gameCd=SXXX"); body != "RESULTS=001" {
		t.Fatalf("%q", body)
	}
	if _, body = post(s.HandleDlstate, "\xff"); body != "RESULTS=000" {
		t.Fatalf("%q", body)
	}
}
