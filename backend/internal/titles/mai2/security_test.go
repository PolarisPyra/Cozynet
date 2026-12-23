package mai2

import (
	"context"
	"encoding/base64"
	"os"
	"path/filepath"
	"strconv"
	"testing"

	"github.com/PolarisPyra/Cozynet/backend/internal/config"
	"github.com/PolarisPyra/Cozynet/backend/internal/jsonx"
	"github.com/PolarisPyra/Cozynet/backend/internal/logging"
)

func TestGetGameMusicScorePathTraversalRejected(t *testing.T) {
	dir := t.TempDir()
	// Put a sensitive file outside the charts folder.
	chartsDir := filepath.Join(dir, "charts")
	chartFile := filepath.Join(chartsDir, strconv.Itoa(VerMaimaiDXPrism), "music000123", "000123_03.ma2")
	if err := os.MkdirAll(filepath.Dir(chartFile), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(chartFile, []byte("CHARTDATA"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "secret.ma2"), []byte("SECRET"), 0o600); err != nil {
		t.Fatal(err)
	}

	core := config.NewCore(config.FromMap("core", map[string]any{}))
	cfg := NewConfig(config.FromMap("mai2", map[string]any{
		"chart_deliver": map[string]any{"enable": true, "chart_folder": chartsDir},
	}))
	p := NewPrism(core, cfg, nil, logging.Nop())

	// Legitimate request succeeds.
	res := p.HandleGetGameMusicScoreApiRequest(context.Background(), jsonx.O("musicId", 123, "level", 3, "type", 0)).(*jsonx.Obj)
	score := res.Get("gameMusicScore").(*jsonx.Obj).Str("scoreData")
	if got, _ := base64.StdEncoding.DecodeString(score); string(got) != "CHARTDATA" {
		t.Fatalf("valid chart: got %q, want CHARTDATA", string(got))
	}

	// Traversal and invalid inputs must return empty scoreData.
	for _, tc := range []*jsonx.Obj{
		jsonx.O("musicId", "../../secret", "level", 0, "type", 0),
		jsonx.O("musicId", 123, "level", "../../secret", "type", 0),
		jsonx.O("musicId", -1, "level", 0, "type", 0),
		jsonx.O("musicId", 123, "level", -1, "type", 0),
	} {
		res := p.HandleGetGameMusicScoreApiRequest(context.Background(), tc).(*jsonx.Obj)
		if sd := res.Get("gameMusicScore").(*jsonx.Obj).Str("scoreData"); sd != "" {
			t.Errorf("traversal %v returned non-empty scoreData %q", tc, sd)
		}
	}
}

func TestHasValidPhotoMagic(t *testing.T) {
	if !hasValidPhotoMagic([]byte{0xFF, 0xD8, 0xFF, 0xE0}) {
		t.Error("JPEG magic rejected")
	}
	if !hasValidPhotoMagic([]byte{0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A}) {
		t.Error("PNG magic rejected")
	}
	if hasValidPhotoMagic([]byte("not an image")) {
		t.Error("plain text accepted")
	}
}
