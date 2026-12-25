package title

import (
	"context"
	"slices"
	"testing"

	"github.com/PolarisPyra/Cozynet/backend/internal/logging"
)

func TestReadersForCaseInsensitiveAndRegisteredGames(t *testing.T) {
	// Save and restore registry state.
	orig := readers
	readers = nil
	t.Cleanup(func() { readers = orig })

	called := 0
	fn := func(context.Context, *Env, *logging.Logger, ReaderArgs) error {
		called++
		return nil
	}
	RegisterReader([]string{"SDHD", "SDBT"}, fn)
	RegisterReader([]string{"SDGT"}, fn)

	for _, code := range []string{"SDHD", "sdhd", "SdHd", "sdbt", "sdgt"} {
		got := ReadersFor(code)
		if len(got) != 1 {
			t.Fatalf("ReadersFor(%q) returned %d readers, want 1", code, len(got))
		}
	}
	if got := ReadersFor("NOPE"); len(got) != 0 {
		t.Fatalf("ReadersFor(NOPE) = %d, want 0", len(got))
	}
	want := []string{"SDBT", "SDGT", "SDHD"}
	if got := RegisteredGames(); !slices.Equal(got, want) {
		t.Fatalf("RegisteredGames() = %v, want %v", got, want)
	}
}
