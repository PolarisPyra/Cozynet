package db

// Tables added in Diana after the schemagen dump (not in the ARTEMiS models).
func init() {
	register(&Table{
		Name: "chuni_item_login_challenge",
		Columns: []Column{
			{Name: "id", Kind: KInt, Nullable: false, HasDefault: true, OnUpdateNow: false},
			{Name: "user", Kind: KInt, Nullable: false, HasDefault: false, OnUpdateNow: false},
			{Name: "version", Kind: KInt, Nullable: false, HasDefault: false, OnUpdateNow: false},
			{Name: "challengeId", Kind: KInt, Nullable: false, HasDefault: false, OnUpdateNow: false},
			{Name: "status", Kind: KInt, Nullable: true, HasDefault: false, OnUpdateNow: false},
			{Name: "exLoopCount", Kind: KInt, Nullable: true, HasDefault: false, OnUpdateNow: false},
			{Name: "count", Kind: KInt, Nullable: true, HasDefault: false, OnUpdateNow: false},
			{Name: "lastUpdateDate", Kind: KString, Nullable: true, HasDefault: false, OnUpdateNow: false},
			{Name: "isValid", Kind: KBool, Nullable: true, HasDefault: false, OnUpdateNow: false},
		},
		PK:      []string{"id"},
		Uniques: [][]string{{"user", "version", "challengeId"}},
	})
	register(&Table{
		Name: "cozynet_static_chuni_interface",
		Columns: []Column{
			{Name: "id", Kind: KInt, Nullable: false, HasDefault: true, OnUpdateNow: false},
			{Name: "version", Kind: KInt, Nullable: false, HasDefault: false, OnUpdateNow: false},
			{Name: "kind", Kind: KString, Nullable: false, HasDefault: false, OnUpdateNow: false},
			{Name: "key", Kind: KString, Nullable: false, HasDefault: false, OnUpdateNow: false},
			{Name: "imagePath", Kind: KString, Nullable: false, HasDefault: false, OnUpdateNow: false},
		},
		PK:      []string{"id"},
		Uniques: [][]string{{"version", "kind", "key"}},
	})
	register(&Table{
		Name: "diana_version_permissions",
		Columns: []Column{
			{Name: "id", Kind: KInt, Nullable: false, HasDefault: true, OnUpdateNow: false},
			{Name: "user", Kind: KInt, Nullable: false, HasDefault: false, OnUpdateNow: false},
			{Name: "game", Kind: KString, Nullable: false, HasDefault: false, OnUpdateNow: false},
			{Name: "version", Kind: KInt, Nullable: false, HasDefault: false, OnUpdateNow: false},
			{Name: "max_rom_version", Kind: KInt, Nullable: true, HasDefault: false, OnUpdateNow: false},
			{Name: "effect", Kind: KString, Nullable: false, HasDefault: true, OnUpdateNow: false},
			{Name: "web_access", Kind: KBool, Nullable: false, HasDefault: true, OnUpdateNow: false},
			{Name: "game_access", Kind: KBool, Nullable: false, HasDefault: true, OnUpdateNow: false},
			{Name: "expires_at", Kind: KTime, Nullable: true, HasDefault: false, OnUpdateNow: false},
			{Name: "granted_by", Kind: KInt, Nullable: true, HasDefault: false, OnUpdateNow: false},
			{Name: "note", Kind: KString, Nullable: true, HasDefault: false, OnUpdateNow: false},
			{Name: "created_at", Kind: KTime, Nullable: false, HasDefault: true, OnUpdateNow: false},
			{Name: "updated_at", Kind: KTime, Nullable: false, HasDefault: true, OnUpdateNow: true},
		},
		PK:      []string{"id"},
		Uniques: [][]string{{"user", "game", "version"}},
	})
	register(&Table{
		Name: "diana_roles",
		Columns: []Column{
			{Name: "id", Kind: KInt, Nullable: false, HasDefault: true},
			{Name: "slug", Kind: KString, Nullable: false},
			{Name: "name", Kind: KString, Nullable: false},
			{Name: "description", Kind: KString, Nullable: true},
			{Name: "rank", Kind: KInt, Nullable: false, HasDefault: true},
			{Name: "is_system", Kind: KBool, Nullable: false, HasDefault: true},
			{Name: "created_at", Kind: KTime, Nullable: false, HasDefault: true},
			{Name: "updated_at", Kind: KTime, Nullable: false, HasDefault: true, OnUpdateNow: true},
		},
		PK:      []string{"id"},
		Uniques: [][]string{{"slug"}},
	})
	register(&Table{
		Name: "diana_role_capabilities",
		Columns: []Column{
			{Name: "role_id", Kind: KInt, Nullable: false},
			{Name: "capability", Kind: KString, Nullable: false},
		},
		PK: []string{"role_id", "capability"},
	})
	register(&Table{
		Name: "diana_user_roles",
		Columns: []Column{
			{Name: "user", Kind: KInt, Nullable: false},
			{Name: "role_id", Kind: KInt, Nullable: false},
			{Name: "granted_by", Kind: KInt, Nullable: true},
			{Name: "expires_at", Kind: KTime, Nullable: true},
			{Name: "note", Kind: KString, Nullable: true},
			{Name: "created_at", Kind: KTime, Nullable: false, HasDefault: true},
		},
		PK: []string{"user", "role_id"},
	})
	register(&Table{
		Name: "diana_user_capability_overrides",
		Columns: []Column{
			{Name: "user", Kind: KInt, Nullable: false},
			{Name: "capability", Kind: KString, Nullable: false},
			{Name: "effect", Kind: KString, Nullable: false},
			{Name: "granted_by", Kind: KInt, Nullable: true},
			{Name: "expires_at", Kind: KTime, Nullable: true},
			{Name: "note", Kind: KString, Nullable: true},
			{Name: "created_at", Kind: KTime, Nullable: false, HasDefault: true},
			{Name: "updated_at", Kind: KTime, Nullable: false, HasDefault: true, OnUpdateNow: true},
		},
		PK: []string{"user", "capability"},
	})
	register(&Table{
		Name: "diana_game_version_policy",
		Columns: []Column{
			{Name: "game", Kind: KString, Nullable: false},
			{Name: "public_max_internal_version", Kind: KInt, Nullable: false},
			{Name: "public_max_rom_version", Kind: KInt, Nullable: false},
			{Name: "enforce_web_gate", Kind: KBool, Nullable: false, HasDefault: true},
			{Name: "enforce_cabinet_gate", Kind: KBool, Nullable: false, HasDefault: true},
			{Name: "updated_by", Kind: KInt, Nullable: true},
			{Name: "updated_at", Kind: KTime, Nullable: false, HasDefault: true, OnUpdateNow: true},
		},
		PK: []string{"game"},
	})
	register(&Table{
		Name: "diana_user_settings",
		Columns: []Column{
			{Name: "user", Kind: KInt, Nullable: false},
			{Name: "hide_aime_card", Kind: KBool, Nullable: false, HasDefault: true},
			{Name: "session_revoked_before", Kind: KBigInt, Nullable: false, HasDefault: true},
			{Name: "created_at", Kind: KTime, Nullable: false, HasDefault: true},
			{Name: "updated_at", Kind: KTime, Nullable: false, HasDefault: true, OnUpdateNow: true},
		},
		PK: []string{"user"},
	})
	register(&Table{
		Name: "diana_user_game_versions",
		Columns: []Column{
			{Name: "user", Kind: KInt, Nullable: false},
			{Name: "game", Kind: KString, Nullable: false},
			{Name: "selected_version", Kind: KInt, Nullable: false},
			{Name: "updated_at", Kind: KTime, Nullable: false, HasDefault: true, OnUpdateNow: true},
		},
		PK: []string{"user", "game"},
	})
	register(&Table{
		Name: "diana_chuni_user_options",
		Columns: []Column{
			{Name: "user", Kind: KInt, Nullable: false},
			{Name: "unlock_all_songs", Kind: KBool, Nullable: false, HasDefault: true},
			{Name: "max_tickets", Kind: KBool, Nullable: false, HasDefault: true},
			{Name: "updated_at", Kind: KTime, Nullable: false, HasDefault: true, OnUpdateNow: true},
		},
		PK: []string{"user"},
	})
	register(&Table{
		Name: "diana_popn_user_options",
		Columns: []Column{
			{Name: "user", Kind: KInt, Nullable: false},
			{Name: "force_unlock_songs", Kind: KBool, Nullable: false, HasDefault: true},
			{Name: "force_unlock_deco", Kind: KBool, Nullable: false, HasDefault: true},
			{Name: "enable_time_play_mode", Kind: KBool, Nullable: false, HasDefault: true},
			{Name: "enable_licenses", Kind: KBool, Nullable: false, HasDefault: true},
			{Name: "music_phase", Kind: KInt, Nullable: false, HasDefault: true},
			{Name: "extra_stage_phase", Kind: KInt, Nullable: false, HasDefault: true},
			{Name: "tataite_ponpon_phase", Kind: KInt, Nullable: false, HasDefault: true},
			{Name: "updated_at", Kind: KTime, Nullable: false, HasDefault: true, OnUpdateNow: true},
		},
		PK: []string{"user"},
	})
	register(&Table{
		Name: "diana_audit_log",
		Columns: []Column{
			{Name: "id", Kind: KBigInt, Nullable: false, HasDefault: true},
			{Name: "actor_user_id", Kind: KInt, Nullable: true},
			{Name: "target_user_id", Kind: KInt, Nullable: true},
			{Name: "action", Kind: KString, Nullable: false},
			{Name: "resource_type", Kind: KString, Nullable: false},
			{Name: "resource_id", Kind: KString, Nullable: true},
			{Name: "detail", Kind: KString, Nullable: true},
			{Name: "ip_address", Kind: KString, Nullable: true},
			{Name: "created_at", Kind: KTime, Nullable: false, HasDefault: true},
		},
		PK: []string{"id"},
	})
	register(&Table{
		Name: "diana_user_restrictions",
		Columns: []Column{
			{Name: "id", Kind: KBigInt, Nullable: false, HasDefault: true},
			{Name: "user", Kind: KInt, Nullable: false},
			{Name: "scope", Kind: KString, Nullable: false},
			{Name: "game", Kind: KString, Nullable: true},
			{Name: "reason", Kind: KString, Nullable: false},
			{Name: "note", Kind: KString, Nullable: true},
			{Name: "expires_at", Kind: KTime, Nullable: true},
			{Name: "created_by", Kind: KInt, Nullable: true},
			{Name: "created_at", Kind: KTime, Nullable: false, HasDefault: true},
			{Name: "revoked_at", Kind: KTime, Nullable: true},
			{Name: "revoked_by", Kind: KInt, Nullable: true},
			{Name: "revoke_reason", Kind: KString, Nullable: true},
		},
		PK: []string{"id"},
	})
	register(&Table{
		Name: "diana_arcade_version_rules",
		Columns: []Column{
			{Name: "id", Kind: KInt, Nullable: false, HasDefault: true},
			{Name: "arcade", Kind: KInt, Nullable: false},
			{Name: "game", Kind: KString, Nullable: false},
			{Name: "version", Kind: KInt, Nullable: false, HasDefault: true},
			{Name: "max_rom_version", Kind: KInt, Nullable: true},
			{Name: "effect", Kind: KString, Nullable: false, HasDefault: true},
			{Name: "expires_at", Kind: KTime, Nullable: true},
			{Name: "granted_by", Kind: KInt, Nullable: true},
			{Name: "note", Kind: KString, Nullable: true},
			{Name: "created_at", Kind: KTime, Nullable: false, HasDefault: true},
			{Name: "updated_at", Kind: KTime, Nullable: false, HasDefault: true, OnUpdateNow: true},
		},
		PK:      []string{"id"},
		Uniques: [][]string{{"arcade", "game", "version"}},
	})
	register(&Table{
		Name: "diana_machine_restrictions",
		Columns: []Column{
			{Name: "machine", Kind: KInt, Nullable: false},
			{Name: "is_disabled", Kind: KBool, Nullable: false, HasDefault: true},
			{Name: "game", Kind: KString, Nullable: true},
			{Name: "max_rom_version", Kind: KInt, Nullable: true},
			{Name: "reason", Kind: KString, Nullable: true},
			{Name: "expires_at", Kind: KTime, Nullable: true},
			{Name: "updated_by", Kind: KInt, Nullable: true},
			{Name: "updated_at", Kind: KTime, Nullable: false, HasDefault: true, OnUpdateNow: true},
		},
		PK: []string{"machine"},
	})
	register(&Table{
		Name: "diana_access_presets",
		Columns: []Column{
			{Name: "id", Kind: KInt, Nullable: false, HasDefault: true},
			{Name: "slug", Kind: KString, Nullable: false},
			{Name: "name", Kind: KString, Nullable: false},
			{Name: "description", Kind: KString, Nullable: true},
			{Name: "default_duration_days", Kind: KInt, Nullable: true},
			{Name: "created_by", Kind: KInt, Nullable: true},
			{Name: "created_at", Kind: KTime, Nullable: false, HasDefault: true},
			{Name: "updated_at", Kind: KTime, Nullable: false, HasDefault: true, OnUpdateNow: true},
		},
		PK:      []string{"id"},
		Uniques: [][]string{{"slug"}},
	})
	register(&Table{
		Name: "diana_access_preset_roles",
		Columns: []Column{
			{Name: "preset_id", Kind: KInt, Nullable: false},
			{Name: "role_id", Kind: KInt, Nullable: false},
		},
		PK: []string{"preset_id", "role_id"},
	})
	register(&Table{
		Name: "diana_access_preset_versions",
		Columns: []Column{
			{Name: "id", Kind: KInt, Nullable: false, HasDefault: true},
			{Name: "preset_id", Kind: KInt, Nullable: false},
			{Name: "game", Kind: KString, Nullable: false},
			{Name: "version", Kind: KInt, Nullable: false, HasDefault: true},
			{Name: "max_rom_version", Kind: KInt, Nullable: true},
			{Name: "effect", Kind: KString, Nullable: false, HasDefault: true},
			{Name: "web_access", Kind: KBool, Nullable: false, HasDefault: true},
			{Name: "game_access", Kind: KBool, Nullable: false, HasDefault: true},
		},
		PK:      []string{"id"},
		Uniques: [][]string{{"preset_id", "game", "version"}},
	})
	register(&Table{
		Name: "diana_game_versions",
		Columns: []Column{
			{Name: "game", Kind: KString, Nullable: false},
			{Name: "internal_version", Kind: KInt, Nullable: false},
			{Name: "name", Kind: KString, Nullable: false},
			{Name: "retail_tier", Kind: KString, Nullable: false, HasDefault: true},
			{Name: "primary_game_code", Kind: KString, Nullable: false},
			{Name: "jp_min_rom", Kind: KInt, Nullable: false},
			{Name: "jp_max_rom", Kind: KInt, Nullable: false},
			{Name: "released_at", Kind: KTime, Nullable: true},
			{Name: "is_supported", Kind: KBool, Nullable: false, HasDefault: true},
			{Name: "updated_at", Kind: KTime, Nullable: false, HasDefault: true, OnUpdateNow: true},
		},
		PK: []string{"game", "internal_version"},
	})
	register(&Table{
		Name: "diana_game_rom_ranges",
		Columns: []Column{
			{Name: "game_code", Kind: KString, Nullable: false},
			{Name: "min_rom", Kind: KInt, Nullable: false},
			{Name: "max_rom", Kind: KInt, Nullable: false},
			{Name: "game", Kind: KString, Nullable: false},
			{Name: "internal_version", Kind: KInt, Nullable: false},
			{Name: "region", Kind: KString, Nullable: false, HasDefault: true},
			{Name: "label", Kind: KString, Nullable: true},
		},
		PK: []string{"game_code", "min_rom"},
	})
	register(&Table{
		Name: "diana_version_feed_observations",
		Columns: []Column{
			{Name: "id", Kind: KBigInt, Nullable: false, HasDefault: true},
			{Name: "source", Kind: KString, Nullable: false, HasDefault: true},
			{Name: "game", Kind: KString, Nullable: false},
			{Name: "game_code", Kind: KString, Nullable: false},
			{Name: "observed_title", Kind: KString, Nullable: false},
			{Name: "observed_rom", Kind: KInt, Nullable: false},
			{Name: "observed_patch", Kind: KString, Nullable: false, HasDefault: true},
			{Name: "observed_date", Kind: KTime, Nullable: true},
			{Name: "status", Kind: KString, Nullable: false, HasDefault: true},
			{Name: "first_seen_at", Kind: KTime, Nullable: false, HasDefault: true},
			{Name: "last_seen_at", Kind: KTime, Nullable: false, HasDefault: true},
			{Name: "resolved_by", Kind: KInt, Nullable: true},
			{Name: "resolved_at", Kind: KTime, Nullable: true},
		},
		PK:      []string{"id"},
		Uniques: [][]string{{"source", "game", "observed_rom", "observed_patch"}},
	})
}
