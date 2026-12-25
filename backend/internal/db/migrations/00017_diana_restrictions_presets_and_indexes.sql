-- +goose Up
-- Scoped user restrictions, explicit allow/deny version rules, relational
-- arcade/machine rules (replacing machine.data JSON caps), reusable access
-- presets, strict n-1 defaults for all 5 games, and missing indexes.
-- Zero JSON/JSONB columns.

-- 1. Scoped user restrictions (global, web, cabinet, game, leaderboard, score_import, rivals)
CREATE TABLE diana_user_restrictions (
	id BIGSERIAL NOT NULL,
	"user" INTEGER NOT NULL,
	scope VARCHAR(32) NOT NULL CHECK (
		scope IN ('global', 'web', 'cabinet', 'game', 'leaderboard', 'score_import', 'rivals')
	),
	game VARCHAR(32) CHECK (
		game IS NULL OR game IN ('chunithm', 'ongeki', 'maimaidx', 'idac', 'popn')
	),
	reason VARCHAR(255) NOT NULL,
	note VARCHAR(512),
	expires_at TIMESTAMP WITHOUT TIME ZONE,
	created_by INTEGER,
	created_at TIMESTAMP WITHOUT TIME ZONE NOT NULL DEFAULT now(),
	revoked_at TIMESTAMP WITHOUT TIME ZONE,
	revoked_by INTEGER,
	revoke_reason VARCHAR(255),
	PRIMARY KEY (id),
	CHECK ((scope = 'game' AND game IS NOT NULL) OR (scope <> 'game')),
	FOREIGN KEY ("user") REFERENCES aime_user (id) ON DELETE CASCADE ON UPDATE CASCADE,
	FOREIGN KEY (created_by) REFERENCES aime_user (id) ON DELETE SET NULL ON UPDATE CASCADE,
	FOREIGN KEY (revoked_by) REFERENCES aime_user (id) ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX diana_user_restrictions_active_idx
	ON diana_user_restrictions ("user", scope, game)
	WHERE revoked_at IS NULL;
CREATE INDEX diana_user_restrictions_created_idx
	ON diana_user_restrictions (created_at DESC);

-- Backfill currently banned or suspended users into active global restrictions
INSERT INTO diana_user_restrictions ("user", scope, reason, expires_at)
SELECT
	u.id,
	'global',
	CASE
		WHEN u.suspend_expire_time IS NOT NULL AND u.suspend_expire_time > NOW()
			THEN 'Migrated from active account suspension'
		ELSE 'Migrated from banned card status'
	END,
	CASE
		WHEN u.suspend_expire_time IS NOT NULL AND u.suspend_expire_time > NOW()
			THEN u.suspend_expire_time
		ELSE NULL
	END
FROM aime_user u
WHERE (u.suspend_expire_time IS NOT NULL AND u.suspend_expire_time > NOW())
   OR EXISTS (SELECT 1 FROM aime_card ac WHERE ac."user" = u.id AND ac.is_banned = TRUE)
   OR EXISTS (SELECT 1 FROM eamuse_card ec WHERE ec."user" = u.id AND ec.is_banned = TRUE);

-- 2. Explicit allow/deny effect on per-user version rules
ALTER TABLE diana_version_permissions
	ADD COLUMN IF NOT EXISTS effect VARCHAR(8) NOT NULL DEFAULT 'allow'
	CHECK (effect IN ('allow', 'deny'));

-- 3. Per-arcade version rules and per-machine restrictions (replaces machine.data JSON caps)
CREATE TABLE diana_arcade_version_rules (
	id SERIAL NOT NULL,
	arcade INTEGER NOT NULL,
	game VARCHAR(32) NOT NULL CHECK (game IN ('chunithm', 'ongeki', 'maimaidx', 'idac', 'popn')),
	version INTEGER NOT NULL DEFAULT -1,
	max_rom_version INTEGER,
	effect VARCHAR(8) NOT NULL DEFAULT 'allow' CHECK (effect IN ('allow', 'deny', 'cap')),
	expires_at TIMESTAMP WITHOUT TIME ZONE,
	granted_by INTEGER,
	note VARCHAR(255),
	created_at TIMESTAMP WITHOUT TIME ZONE NOT NULL DEFAULT now(),
	updated_at TIMESTAMP WITHOUT TIME ZONE NOT NULL DEFAULT now(),
	PRIMARY KEY (id),
	CONSTRAINT diana_arcade_version_rules_uk UNIQUE (arcade, game, version),
	FOREIGN KEY (arcade) REFERENCES arcade (id) ON DELETE CASCADE ON UPDATE CASCADE,
	FOREIGN KEY (granted_by) REFERENCES aime_user (id) ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX diana_arcade_version_rules_lookup_idx
	ON diana_arcade_version_rules (arcade, game, effect);

CREATE TABLE diana_machine_restrictions (
	machine INTEGER NOT NULL,
	is_disabled BOOLEAN NOT NULL DEFAULT false,
	game VARCHAR(32) CHECK (
		game IS NULL OR game IN ('chunithm', 'ongeki', 'maimaidx', 'idac', 'popn')
	),
	max_rom_version INTEGER,
	reason VARCHAR(255),
	expires_at TIMESTAMP WITHOUT TIME ZONE,
	updated_by INTEGER,
	updated_at TIMESTAMP WITHOUT TIME ZONE NOT NULL DEFAULT now(),
	PRIMARY KEY (machine),
	FOREIGN KEY (machine) REFERENCES machine (id) ON DELETE CASCADE ON UPDATE CASCADE,
	FOREIGN KEY (updated_by) REFERENCES aime_user (id) ON DELETE SET NULL ON UPDATE CASCADE
);

-- Backfill legacy numeric machine.data caps into diana_arcade_version_rules
INSERT INTO diana_arcade_version_rules (arcade, game, version, max_rom_version, effect, note)
SELECT
	m.arcade,
	v.game,
	-1,
	CASE
		WHEN (m.data::jsonb ->> v.data_key) ~ '^[0-9]+$'
			THEN (m.data::jsonb ->> v.data_key)::INTEGER
		ELSE NULL
	END,
	CASE
		WHEN jsonb_typeof(m.data::jsonb -> v.data_key) = 'null' THEN 'allow'
		ELSE 'cap'
	END,
	'Migrated from legacy machine.data.' || v.data_key
FROM machine m
CROSS JOIN (VALUES
	('chunithm', 'max_chuni_version'),
	('ongeki',   'max_ongeki_version'),
	('maimaidx', 'max_mai2_version'),
	('idac',     'max_idac_version')
) AS v(game, data_key)
WHERE m.data IS NOT NULL
  AND jsonb_typeof(m.data::jsonb) = 'object'
  AND (m.data::jsonb ? v.data_key)
  AND (
      jsonb_typeof(m.data::jsonb -> v.data_key) = 'null'
      OR (m.data::jsonb ->> v.data_key) ~ '^[0-9]+$'
  )
ON CONFLICT (arcade, game, version) DO NOTHING;

-- 4. Reusable pure-relational access presets
CREATE TABLE diana_access_presets (
	id SERIAL NOT NULL,
	slug VARCHAR(48) NOT NULL,
	name VARCHAR(80) NOT NULL,
	description VARCHAR(255),
	default_duration_days SMALLINT CHECK (default_duration_days IS NULL OR default_duration_days > 0),
	created_by INTEGER,
	created_at TIMESTAMP WITHOUT TIME ZONE NOT NULL DEFAULT now(),
	updated_at TIMESTAMP WITHOUT TIME ZONE NOT NULL DEFAULT now(),
	PRIMARY KEY (id),
	CONSTRAINT diana_access_presets_slug_uk UNIQUE (slug),
	FOREIGN KEY (created_by) REFERENCES aime_user (id) ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE TABLE diana_access_preset_roles (
	preset_id INTEGER NOT NULL,
	role_id INTEGER NOT NULL,
	PRIMARY KEY (preset_id, role_id),
	FOREIGN KEY (preset_id) REFERENCES diana_access_presets (id) ON DELETE CASCADE ON UPDATE CASCADE,
	FOREIGN KEY (role_id) REFERENCES diana_roles (id) ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE diana_access_preset_versions (
	id SERIAL NOT NULL,
	preset_id INTEGER NOT NULL,
	game VARCHAR(32) NOT NULL CHECK (game IN ('chunithm', 'ongeki', 'maimaidx', 'idac', 'popn')),
	version INTEGER NOT NULL DEFAULT -1,
	max_rom_version INTEGER,
	effect VARCHAR(8) NOT NULL DEFAULT 'allow' CHECK (effect IN ('allow', 'deny')),
	web_access BOOLEAN NOT NULL DEFAULT true,
	game_access BOOLEAN NOT NULL DEFAULT true,
	PRIMARY KEY (id),
	CONSTRAINT diana_access_preset_versions_uk UNIQUE (preset_id, game, version),
	FOREIGN KEY (preset_id) REFERENCES diana_access_presets (id) ON DELETE CASCADE ON UPDATE CASCADE
);

-- Seed starter presets
INSERT INTO diana_access_presets (slug, name, description, default_duration_days) VALUES
	('preview-full',      'Full n-0 Preview',      'Grants the Preview role for n-0 web and cabinet access across all games', NULL),
	('idac-s6-cab',       'IDAC Season 6 Access',  'Allows Initial D Season 6 on both web and owned cabinets',               NULL),
	('chuni-preview-web', 'CHUNITHM n-0 Web Only', 'Allows CHUNITHM MATE PLUS (n-0) web data without opening cabinets',      NULL)
ON CONFLICT (slug) DO NOTHING;

INSERT INTO diana_access_preset_roles (preset_id, role_id)
SELECT p.id, r.id
FROM diana_access_presets p
INNER JOIN diana_roles r ON r.slug = 'preview'
WHERE p.slug = 'preview-full'
ON CONFLICT (preset_id, role_id) DO NOTHING;

INSERT INTO diana_access_preset_versions (preset_id, game, version, max_rom_version, effect, web_access, game_access)
SELECT p.id, v.game, v.version, v.max_rom_version, 'allow', v.web_access, v.game_access
FROM diana_access_presets p
INNER JOIN (VALUES
	('idac-s6-cab',       'idac',     -1, NULL::INTEGER, true, true),
	('chuni-preview-web', 'chunithm', -1, NULL::INTEGER, true, false)
) AS v(slug, game, version, max_rom_version, web_access, game_access) ON v.slug = p.slug
ON CONFLICT (preset_id, game, version) DO NOTHING;

-- 5. Enforce strict n-1 public baselines across all 5 games for untouched seeded policies
UPDATE diana_game_version_policy
SET public_max_internal_version = 20,
    public_max_rom_version = 254,
    enforce_web_gate = true,
    enforce_cabinet_gate = true
WHERE game = 'chunithm' AND updated_by IS NULL;

UPDATE diana_game_version_policy
SET public_max_internal_version = 28,
    public_max_rom_version = 28,
    enforce_web_gate = true,
    enforce_cabinet_gate = true
WHERE game = 'popn' AND updated_by IS NULL;

INSERT INTO diana_game_version_policy (game, public_max_internal_version, public_max_rom_version, enforce_web_gate, enforce_cabinet_gate) VALUES
	('chunithm', 20, 254, true, true),
	('ongeki',   8,  159, true, true),
	('maimaidx', 24, 159, true, true),
	('idac',     1,  340, true, true),
	('popn',     28, 28,  true, true)
ON CONFLICT (game) DO NOTHING;

-- 6. Audit-identified constraints and performance indexes
DROP INDEX IF EXISTS diana_version_permissions_user_game_idx;

CREATE UNIQUE INDEX IF NOT EXISTS machine_serial_uk
	ON machine (serial);

CREATE UNIQUE INDEX IF NOT EXISTS popn_profile_g_pm_id_uk
	ON popn_profile (g_pm_id);

CREATE UNIQUE INDEX IF NOT EXISTS paseli_balance_global_user_uk
	ON paseli_balance ("user")
	WHERE arcade IS NULL;

CREATE INDEX IF NOT EXISTS chuni_score_best_leaderboard_idx
	ON chuni_score_best ("musicId", level, "scoreMax" DESC);

CREATE INDEX IF NOT EXISTS ongeki_score_best_leaderboard_idx
	ON ongeki_score_best ("musicId", level, "techScoreMax" DESC);

CREATE INDEX IF NOT EXISTS chuni_score_playlog_user_id_desc_idx
	ON chuni_score_playlog ("user", id DESC);

CREATE INDEX IF NOT EXISTS ongeki_score_playlog_user_id_desc_idx
	ON ongeki_score_playlog ("user", id DESC);

CREATE INDEX IF NOT EXISTS mai2_playlog_user_id_desc_idx
	ON mai2_playlog ("user", id DESC);

CREATE INDEX IF NOT EXISTS popn_playlog_user_music_sheet_id_idx
	ON popn_playlog (user_id, music_num, sheet_num, id DESC);

CREATE INDEX IF NOT EXISTS ongeki_user_event_point_board_idx
	ON ongeki_user_event_point (version, "eventId", point DESC, id);

CREATE INDEX IF NOT EXISTS ongeki_tech_event_ranking_board_idx
	ON ongeki_tech_event_ranking (version, "eventId", "totalTechScore" DESC, "totalPlatinumScore" DESC, id);

CREATE INDEX IF NOT EXISTS diana_audit_log_actor_idx
	ON diana_audit_log (actor_user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS diana_audit_log_action_idx
	ON diana_audit_log (action, created_at DESC);

CREATE INDEX IF NOT EXISTS chuni_static_login_bonus_preset_ver_idx
	ON chuni_static_login_bonus ("presetId", version);

-- +goose Down
DROP INDEX IF EXISTS chuni_static_login_bonus_preset_ver_idx;
DROP INDEX IF EXISTS diana_audit_log_action_idx;
DROP INDEX IF EXISTS diana_audit_log_actor_idx;
DROP INDEX IF EXISTS ongeki_tech_event_ranking_board_idx;
DROP INDEX IF EXISTS ongeki_user_event_point_board_idx;
DROP INDEX IF EXISTS popn_playlog_user_music_sheet_id_idx;
DROP INDEX IF EXISTS mai2_playlog_user_id_desc_idx;
DROP INDEX IF EXISTS ongeki_score_playlog_user_id_desc_idx;
DROP INDEX IF EXISTS chuni_score_playlog_user_id_desc_idx;
DROP INDEX IF EXISTS ongeki_score_best_leaderboard_idx;
DROP INDEX IF EXISTS chuni_score_best_leaderboard_idx;
DROP INDEX IF EXISTS paseli_balance_global_user_uk;
DROP INDEX IF EXISTS popn_profile_g_pm_id_uk;
DROP INDEX IF EXISTS machine_serial_uk;
CREATE INDEX IF NOT EXISTS diana_version_permissions_user_game_idx
	ON diana_version_permissions ("user", game);

DROP TABLE IF EXISTS "diana_access_preset_versions" CASCADE;
DROP TABLE IF EXISTS "diana_access_preset_roles" CASCADE;
DROP TABLE IF EXISTS "diana_access_presets" CASCADE;
DROP TABLE IF EXISTS "diana_machine_restrictions" CASCADE;
DROP TABLE IF EXISTS "diana_arcade_version_rules" CASCADE;
ALTER TABLE diana_version_permissions DROP COLUMN IF EXISTS effect;
DROP TABLE IF EXISTS "diana_user_restrictions" CASCADE;
