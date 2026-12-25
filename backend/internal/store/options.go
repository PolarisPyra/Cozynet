package store

import (
	"context"
)

// OptionsData provides typed per-game user options backed by
// diana_chuni_user_options and diana_popn_user_options.
type OptionsData struct{ *BaseData }

// ChuniUserOptions mirrors diana_chuni_user_options.
type ChuniUserOptions struct {
	UnlockAllSongs bool
	MaxTickets     bool
}

// PopnUserOptions mirrors diana_popn_user_options.
type PopnUserOptions struct {
	ForceUnlockSongs   bool
	ForceUnlockDeco    bool
	EnableTimePlayMode bool
	EnableLicenses     bool
	MusicPhase         int64
	ExtraStagePhase    int64
	TataitePonponPhase int64
}

// DefaultPopnUserOptions returns the Hi~Cheers cabinet defaults.
func DefaultPopnUserOptions() PopnUserOptions {
	return PopnUserOptions{
		ForceUnlockSongs:   true,
		ForceUnlockDeco:    true,
		EnableTimePlayMode: false,
		EnableLicenses:     true,
		MusicPhase:         8,
		ExtraStagePhase:    4,
		TataitePonponPhase: 12,
	}
}

// GetChuniOptions reads a user's Chunithm options with safe defaults.
func (o *OptionsData) GetChuniOptions(ctx context.Context, userID int64) ChuniUserOptions {
	if o == nil || o.DB == nil || o.DB.Pool == nil || userID <= 0 {
		return ChuniUserOptions{}
	}
	row := o.DB.One(ctx, `
		SELECT unlock_all_songs, max_tickets
		FROM diana_chuni_user_options
		WHERE "user" = $1
		LIMIT 1
	`, userID)
	if row == nil {
		return ChuniUserOptions{}
	}
	return ChuniUserOptions{
		UnlockAllSongs: row.Bool("unlock_all_songs"),
		MaxTickets:     row.Bool("max_tickets"),
	}
}

// GetPopnOptions reads a user's pop'n music options with safe defaults.
func (o *OptionsData) GetPopnOptions(ctx context.Context, userID int64) PopnUserOptions {
	def := DefaultPopnUserOptions()
	if o == nil || o.DB == nil || o.DB.Pool == nil || userID <= 0 {
		return def
	}
	row := o.DB.One(ctx, `
		SELECT
			force_unlock_songs,
			force_unlock_deco,
			enable_time_play_mode,
			enable_licenses,
			music_phase,
			extra_stage_phase,
			tataite_ponpon_phase
		FROM diana_popn_user_options
		WHERE "user" = $1
		LIMIT 1
	`, userID)
	if row == nil {
		return def
	}
	return PopnUserOptions{
		ForceUnlockSongs:   row.Bool("force_unlock_songs"),
		ForceUnlockDeco:    row.Bool("force_unlock_deco"),
		EnableTimePlayMode: row.Bool("enable_time_play_mode"),
		EnableLicenses:     row.Bool("enable_licenses"),
		MusicPhase:         row.Int("music_phase"),
		ExtraStagePhase:    row.Int("extra_stage_phase"),
		TataitePonponPhase: row.Int("tataite_ponpon_phase"),
	}
}
