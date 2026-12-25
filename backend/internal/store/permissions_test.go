package store

import (
	"context"
	"encoding/json"
	"testing"

	"github.com/PolarisPyra/Cozynet/backend/internal/jsonx"
)

func TestHasCabinetVersionAccessPoliciesAndRegions(t *testing.T) {
	ctx := context.Background()
	p := &PermissionData{}
	p.SetPolicyForTest(GameVersionPolicy{
		Game:                     "idac",
		PublicMaxInternalVersion: 4,
		PublicMaxROMVersion:      329,
		EnforceWebGate:           true,
		EnforceCabinetGate:       true,
	})
	p.SetPolicyForTest(GameVersionPolicy{
		Game:                     "chunithm",
		PublicMaxInternalVersion: 20,
		PublicMaxROMVersion:      254,
		EnforceWebGate:           true,
		EnforceCabinetGate:       true,
	})
	p.SetPolicyForTest(GameVersionPolicy{
		Game:                     "maimaidx",
		PublicMaxInternalVersion: 26,
		PublicMaxROMVersion:      169,
		EnforceWebGate:           true,
		EnforceCabinetGate:       true,
	})

	cases := []struct {
		name        string
		game        string
		gameCode    string
		internalVer int
		romVer      int
		machine     *jsonx.Obj
		legacyKey   string
		wantAllow   bool
		wantValid   bool
	}{
		{
			name:        "IDAC allows Season 5 up to public cap",
			game:        "idac",
			gameCode:    "SDGT",
			internalVer: 4,
			romVer:      329,
			machine:     jsonx.O("arcade", int64(1), "data", nil),
			legacyKey:   "max_idac_version",
			wantAllow:   true,
			wantValid:   true,
		},
		{
			name:        "IDAC blocks Season 6 above public cap without grant",
			game:        "idac",
			gameCode:    "SDGT",
			internalVer: 5,
			romVer:      330,
			machine:     jsonx.O("arcade", int64(1), "data", nil),
			legacyKey:   "max_idac_version",
			wantAllow:   false,
			wantValid:   true,
		},
		{
			name:        "CHUNITHM Intl SDGS n-1 (MATE v20 / 160) allowed",
			game:        "chunithm",
			gameCode:    "SDGS",
			internalVer: 20,
			romVer:      160,
			machine:     jsonx.O("arcade", int64(1), "data", nil),
			legacyKey:   "max_chuni_version",
			wantAllow:   true,
			wantValid:   true,
		},
		{
			name:        "CHUNITHM Intl SDGS n-0 (MATE PLUS v21 / 165) blocked despite lower numeric ROM",
			game:        "chunithm",
			gameCode:    "SDGS",
			internalVer: 21,
			romVer:      165,
			machine:     jsonx.O("arcade", int64(1), "data", nil),
			legacyKey:   "max_chuni_version",
			wantAllow:   false,
			wantValid:   true,
		},
		{
			name:        "CHUNITHM pre-NEW SDBT (PARADISE v10 / 155) allowed",
			game:        "chunithm",
			gameCode:    "SDBT",
			internalVer: 10,
			romVer:      155,
			machine:     jsonx.O("arcade", int64(1), "data", nil),
			legacyKey:   "max_chuni_version",
			wantAllow:   true,
			wantValid:   true,
		},
		{
			name:        "maimai legacy FiNALE SDEY (v12 / 197) allowed despite ROM > DX cap 169",
			game:        "maimaidx",
			gameCode:    "SDEY",
			internalVer: 12,
			romVer:      197,
			machine:     jsonx.O("arcade", int64(1), "data", nil),
			legacyKey:   "max_mai2_version",
			wantAllow:   true,
			wantValid:   true,
		},
		{
			name:        "maimai DX MAGiCAL SDEZ (v27 / 170) blocked",
			game:        "maimaidx",
			gameCode:    "SDEZ",
			internalVer: 27,
			romVer:      170,
			machine:     jsonx.O("arcade", int64(1), "data", nil),
			legacyKey:   "max_mai2_version",
			wantAllow:   false,
			wantValid:   true,
		},
		{
			name:        "unmapped future internalVersion (-1) fails closed",
			game:        "maimaidx",
			gameCode:    "SDEZ",
			internalVer: -1,
			romVer:      175,
			machine:     jsonx.O("arcade", int64(1), "data", nil),
			legacyKey:   "max_mai2_version",
			wantAllow:   false,
			wantValid:   true,
		},
		{
			name:        "legacy numeric override raises cap",
			game:        "idac",
			gameCode:    "SDGT",
			internalVer: 5,
			romVer:      341,
			machine:     jsonx.O("arcade", int64(1), "data", jsonx.O("max_idac_version", int64(341))),
			legacyKey:   "max_idac_version",
			wantAllow:   true,
			wantValid:   true,
		},
		{
			name:        "legacy json.Number override raises cap",
			game:        "chunithm",
			gameCode:    "SDHD",
			internalVer: 21,
			romVer:      259,
			machine:     jsonx.O("arcade", int64(1), "data", jsonx.O("max_chuni_version", json.Number("259"))),
			legacyKey:   "max_chuni_version",
			wantAllow:   true,
			wantValid:   true,
		},
		{
			name:        "legacy null override is unrestricted",
			game:        "chunithm",
			gameCode:    "SDHD",
			internalVer: 21,
			romVer:      999,
			machine:     jsonx.O("arcade", int64(1), "data", jsonx.O("max_chuni_version", nil)),
			legacyKey:   "max_chuni_version",
			wantAllow:   true,
			wantValid:   true,
		},
		{
			name:        "legacy non-numeric override reports invalid",
			game:        "chunithm",
			gameCode:    "SDHD",
			internalVer: 21,
			romVer:      255,
			machine:     jsonx.O("arcade", int64(1), "data", jsonx.O("max_chuni_version", "bad")),
			legacyKey:   "max_chuni_version",
			wantAllow:   false,
			wantValid:   false,
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			allowed, _, valid := p.HasCabinetVersionAccess(ctx, tc.machine, tc.game, tc.gameCode, tc.internalVer, tc.romVer, tc.legacyKey)
			if allowed != tc.wantAllow || valid != tc.wantValid {
				t.Fatalf("got (allowed=%v, valid=%v), want (allowed=%v, valid=%v)", allowed, valid, tc.wantAllow, tc.wantValid)
			}
		})
	}
}

func TestFailClosedWithoutDBAndNilOptions(t *testing.T) {
	var p *PermissionData
	ctx := context.Background()

	pol := p.GetGameVersionPolicy(ctx, "chunithm")
	if pol.PublicMaxInternalVersion != -1 || pol.PublicMaxROMVersion != -1 || !pol.EnforceCabinetGate || !pol.EnforceWebGate {
		t.Fatalf("expected fail-closed policy when DB is unavailable, got: %+v", pol)
	}
	if ok, _ := p.PublicCabinetAllowed(ctx, "chunithm", "SDHD", 20, 254); ok {
		t.Fatalf("expected PublicCabinetAllowed to fail closed when DB is unavailable")
	}

	if GameKeyFromCode("SDHD") != "chunithm" || GameKeyFromCode("SDBT") != "chunithm" ||
		GameKeyFromCode("SDDT") != "ongeki" || GameKeyFromCode("SDEZ") != "maimaidx" ||
		GameKeyFromCode("SDGT") != "idac" || GameKeyFromCode("M39") != "popn" ||
		GameKeyFromCode("XXXX") != "" {
		t.Fatalf("unexpected GameKeyFromCode mapping")
	}

	var opts *OptionsData
	chuniOpts := opts.GetChuniOptions(ctx, 1)
	if chuniOpts.UnlockAllSongs || chuniOpts.MaxTickets {
		t.Fatalf("unexpected default chuni options: %+v", chuniOpts)
	}
	popnOpts := opts.GetPopnOptions(ctx, 1)
	if !popnOpts.ForceUnlockSongs || !popnOpts.ForceUnlockDeco || popnOpts.MusicPhase != 8 || popnOpts.ExtraStagePhase != 4 || popnOpts.TataitePonponPhase != 12 {
		t.Fatalf("unexpected default popn options: %+v", popnOpts)
	}
}
