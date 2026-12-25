package store

import (
	"context"
	"encoding/json"
	"testing"

	"github.com/PolarisPyra/Cozynet/backend/internal/jsonx"
)

func TestHasCabinetVersionAccessLegacyAndPublicCap(t *testing.T) {
	var p *PermissionData // nil-safe when no DB pool is attached
	ctx := context.Background()

	cases := []struct {
		name      string
		machine   *jsonx.Obj
		romVer    int
		publicCap int
		legacyKey string
		wantAllow bool
		wantValid bool
	}{
		{
			name:      "default allows up to public cap",
			machine:   jsonx.O("arcade", int64(1), "data", nil),
			romVer:    329,
			publicCap: 329,
			legacyKey: "max_idac_version",
			wantAllow: true,
			wantValid: true,
		},
		{
			name:      "default blocks above public cap without grant",
			machine:   jsonx.O("arcade", int64(1), "data", nil),
			romVer:    330,
			publicCap: 329,
			legacyKey: "max_idac_version",
			wantAllow: false,
			wantValid: true,
		},
		{
			name:      "legacy numeric override raises cap",
			machine:   jsonx.O("arcade", int64(1), "data", jsonx.O("max_idac_version", int64(341))),
			romVer:    341,
			publicCap: 329,
			legacyKey: "max_idac_version",
			wantAllow: true,
			wantValid: true,
		},
		{
			name:      "legacy json.Number override raises cap",
			machine:   jsonx.O("arcade", int64(1), "data", jsonx.O("max_chuni_version", json.Number("265"))),
			romVer:    265,
			publicCap: 259,
			legacyKey: "max_chuni_version",
			wantAllow: true,
			wantValid: true,
		},
		{
			name:      "legacy null override is unrestricted",
			machine:   jsonx.O("arcade", int64(1), "data", jsonx.O("max_chuni_version", nil)),
			romVer:    999,
			publicCap: 259,
			legacyKey: "max_chuni_version",
			wantAllow: true,
			wantValid: true,
		},
		{
			name:      "legacy non-numeric override reports invalid",
			machine:   jsonx.O("arcade", int64(1), "data", jsonx.O("max_chuni_version", "bad")),
			romVer:    255,
			publicCap: 259,
			legacyKey: "max_chuni_version",
			wantAllow: false,
			wantValid: false,
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			allowed, _, valid := p.HasCabinetVersionAccess(ctx, tc.machine, "idac", 5, tc.romVer, tc.publicCap, tc.legacyKey)
			if allowed != tc.wantAllow || valid != tc.wantValid {
				t.Fatalf("got (allowed=%v, valid=%v), want (allowed=%v, valid=%v)", allowed, valid, tc.wantAllow, tc.wantValid)
			}
		})
	}
}

func TestDefaultPoliciesAndNilOptions(t *testing.T) {
	var p *PermissionData
	ctx := context.Background()

	chuniPol := p.GetGameVersionPolicy(ctx, "chunithm", 0)
	if chuniPol.PublicMaxInternalVersion != 20 || chuniPol.PublicMaxROMVersion != 254 || !chuniPol.EnforceCabinetGate || !chuniPol.EnforceWebGate {
		t.Fatalf("unexpected chunithm policy: %+v", chuniPol)
	}
	ongekiPol := p.GetGameVersionPolicy(ctx, "ongeki", 0)
	if ongekiPol.PublicMaxInternalVersion != 8 || ongekiPol.PublicMaxROMVersion != 159 || !ongekiPol.EnforceCabinetGate || !ongekiPol.EnforceWebGate {
		t.Fatalf("unexpected ongeki policy: %+v", ongekiPol)
	}
	maiPol := p.GetGameVersionPolicy(ctx, "maimaidx", 0)
	if maiPol.PublicMaxInternalVersion != 26 || maiPol.PublicMaxROMVersion != 169 || !maiPol.EnforceCabinetGate || !maiPol.EnforceWebGate {
		t.Fatalf("unexpected maimaidx policy: %+v", maiPol)
	}
	idacPol := p.GetGameVersionPolicy(ctx, "idac", 0)
	if idacPol.PublicMaxInternalVersion != 4 || idacPol.PublicMaxROMVersion != 329 || !idacPol.EnforceCabinetGate || !idacPol.EnforceWebGate {
		t.Fatalf("unexpected idac policy: %+v", idacPol)
	}
	popnPol := p.GetGameVersionPolicy(ctx, "popn", 0)
	if popnPol.PublicMaxInternalVersion != 28 || popnPol.PublicMaxROMVersion != 28 || !popnPol.EnforceCabinetGate || !popnPol.EnforceWebGate {
		t.Fatalf("unexpected popn policy: %+v", popnPol)
	}

	if GameKeyFromCode("SDHD") != "chunithm" || GameKeyFromCode("SDDT") != "ongeki" ||
		GameKeyFromCode("SDEZ") != "maimaidx" || GameKeyFromCode("SDGT") != "idac" ||
		GameKeyFromCode("M39") != "popn" || GameKeyFromCode("XXXX") != "" {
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
