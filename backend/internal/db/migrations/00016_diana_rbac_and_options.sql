-- +goose Up
-- Pure relational RBAC, game version policy, typed per-domain user options,
-- and audit logging. Zero JSON/JSONB columns.

CREATE TABLE diana_roles (
	id SERIAL NOT NULL,
	slug VARCHAR(32) NOT NULL,
	name VARCHAR(64) NOT NULL,
	description VARCHAR(255),
	rank SMALLINT NOT NULL DEFAULT 0,
	is_system BOOLEAN NOT NULL DEFAULT false,
	created_at TIMESTAMP WITHOUT TIME ZONE NOT NULL DEFAULT now(),
	updated_at TIMESTAMP WITHOUT TIME ZONE NOT NULL DEFAULT now(),
	PRIMARY KEY (id),
	CONSTRAINT diana_roles_slug_uk UNIQUE (slug)
);

CREATE TABLE diana_role_capabilities (
	role_id INTEGER NOT NULL,
	capability VARCHAR(64) NOT NULL,
	PRIMARY KEY (role_id, capability),
	FOREIGN KEY (role_id) REFERENCES diana_roles (id) ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE diana_user_roles (
	"user" INTEGER NOT NULL,
	role_id INTEGER NOT NULL,
	granted_by INTEGER,
	expires_at TIMESTAMP WITHOUT TIME ZONE,
	note VARCHAR(255),
	created_at TIMESTAMP WITHOUT TIME ZONE NOT NULL DEFAULT now(),
	PRIMARY KEY ("user", role_id),
	FOREIGN KEY ("user") REFERENCES aime_user (id) ON DELETE CASCADE ON UPDATE CASCADE,
	FOREIGN KEY (role_id) REFERENCES diana_roles (id) ON DELETE CASCADE ON UPDATE CASCADE,
	FOREIGN KEY (granted_by) REFERENCES aime_user (id) ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX diana_user_roles_role_idx ON diana_user_roles (role_id);

CREATE TABLE diana_user_capability_overrides (
	"user" INTEGER NOT NULL,
	capability VARCHAR(64) NOT NULL,
	effect VARCHAR(8) NOT NULL CHECK (effect IN ('allow', 'deny')),
	granted_by INTEGER,
	expires_at TIMESTAMP WITHOUT TIME ZONE,
	note VARCHAR(255),
	created_at TIMESTAMP WITHOUT TIME ZONE NOT NULL DEFAULT now(),
	updated_at TIMESTAMP WITHOUT TIME ZONE NOT NULL DEFAULT now(),
	PRIMARY KEY ("user", capability),
	FOREIGN KEY ("user") REFERENCES aime_user (id) ON DELETE CASCADE ON UPDATE CASCADE,
	FOREIGN KEY (granted_by) REFERENCES aime_user (id) ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE TABLE diana_game_version_policy (
	game VARCHAR(32) NOT NULL,
	public_max_internal_version INTEGER NOT NULL,
	public_max_rom_version INTEGER NOT NULL,
	enforce_web_gate BOOLEAN NOT NULL DEFAULT true,
	enforce_cabinet_gate BOOLEAN NOT NULL DEFAULT true,
	updated_by INTEGER,
	updated_at TIMESTAMP WITHOUT TIME ZONE NOT NULL DEFAULT now(),
	PRIMARY KEY (game),
	FOREIGN KEY (updated_by) REFERENCES aime_user (id) ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX diana_version_permissions_user_active_idx
	ON diana_version_permissions ("user", game, web_access, game_access);

CREATE TABLE diana_user_settings (
	"user" INTEGER NOT NULL,
	hide_aime_card BOOLEAN NOT NULL DEFAULT true,
	session_revoked_before BIGINT NOT NULL DEFAULT 0,
	created_at TIMESTAMP WITHOUT TIME ZONE NOT NULL DEFAULT now(),
	updated_at TIMESTAMP WITHOUT TIME ZONE NOT NULL DEFAULT now(),
	PRIMARY KEY ("user"),
	FOREIGN KEY ("user") REFERENCES aime_user (id) ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE diana_user_game_versions (
	"user" INTEGER NOT NULL,
	game VARCHAR(32) NOT NULL,
	selected_version INTEGER NOT NULL,
	updated_at TIMESTAMP WITHOUT TIME ZONE NOT NULL DEFAULT now(),
	PRIMARY KEY ("user", game),
	FOREIGN KEY ("user") REFERENCES aime_user (id) ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE diana_chuni_user_options (
	"user" INTEGER NOT NULL,
	unlock_all_songs BOOLEAN NOT NULL DEFAULT false,
	max_tickets BOOLEAN NOT NULL DEFAULT false,
	updated_at TIMESTAMP WITHOUT TIME ZONE NOT NULL DEFAULT now(),
	PRIMARY KEY ("user"),
	FOREIGN KEY ("user") REFERENCES aime_user (id) ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE diana_popn_user_options (
	"user" INTEGER NOT NULL,
	force_unlock_songs BOOLEAN NOT NULL DEFAULT true,
	force_unlock_deco BOOLEAN NOT NULL DEFAULT true,
	enable_time_play_mode BOOLEAN NOT NULL DEFAULT false,
	enable_licenses BOOLEAN NOT NULL DEFAULT true,
	music_phase SMALLINT NOT NULL DEFAULT 8,
	extra_stage_phase SMALLINT NOT NULL DEFAULT 4,
	tataite_ponpon_phase SMALLINT NOT NULL DEFAULT 12,
	updated_at TIMESTAMP WITHOUT TIME ZONE NOT NULL DEFAULT now(),
	PRIMARY KEY ("user"),
	FOREIGN KEY ("user") REFERENCES aime_user (id) ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE diana_audit_log (
	id BIGSERIAL NOT NULL,
	actor_user_id INTEGER,
	target_user_id INTEGER,
	action VARCHAR(64) NOT NULL,
	resource_type VARCHAR(32) NOT NULL,
	resource_id VARCHAR(64),
	detail VARCHAR(512),
	ip_address VARCHAR(64),
	created_at TIMESTAMP WITHOUT TIME ZONE NOT NULL DEFAULT now(),
	PRIMARY KEY (id),
	FOREIGN KEY (actor_user_id) REFERENCES aime_user (id) ON DELETE SET NULL ON UPDATE CASCADE,
	FOREIGN KEY (target_user_id) REFERENCES aime_user (id) ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX diana_audit_log_target_idx ON diana_audit_log (target_user_id, created_at DESC);
CREATE INDEX diana_audit_log_created_idx ON diana_audit_log (created_at DESC);

-- Seed system roles
INSERT INTO diana_roles (slug, name, description, rank, is_system) VALUES
	('member',    'Member',    'Standard player on the public n-1 baseline',                               0,   true),
	('preview',   'Preview',   'Early/n-0 data and cabinet version access without admin privileges',       10,  true),
	('moderator', 'Moderator', 'User moderation and audit access on the public n-1 baseline',              30,  true),
	('admin',     'Admin',     'Operational server administration with n-0 access',                        80,  true),
	('owner',     'Owner',     'Full server ownership including role hierarchy and policy administration', 100, true)
ON CONFLICT (slug) DO NOTHING;

-- Seed default capabilities per system role
INSERT INTO diana_role_capabilities (role_id, capability)
SELECT r.id, c.capability
FROM diana_roles r
INNER JOIN (VALUES
	('preview',   'versions.preview'),

	('moderator', 'users.read'),
	('moderator', 'users.moderate'),
	('moderator', 'audit.read'),

	('admin',     'users.read'),
	('admin',     'users.edit'),
	('admin',     'users.moderate'),
	('admin',     'users.delete'),
	('admin',     'users.roles.manage'),
	('admin',     'profiles.edit'),
	('admin',     'versions.manage'),
	('admin',     'versions.preview'),
	('admin',     'arcades.read'),
	('admin',     'arcades.manage'),
	('admin',     'policy.manage'),
	('admin',     'audit.read'),

	('owner',     'users.read'),
	('owner',     'users.edit'),
	('owner',     'users.moderate'),
	('owner',     'users.delete'),
	('owner',     'users.roles.manage'),
	('owner',     'profiles.edit'),
	('owner',     'versions.manage'),
	('owner',     'versions.preview'),
	('owner',     'arcades.read'),
	('owner',     'arcades.manage'),
	('owner',     'policy.manage'),
	('owner',     'roles.system.manage'),
	('owner',     'audit.read')
) AS c(slug, capability) ON c.slug = r.slug
ON CONFLICT (role_id, capability) DO NOTHING;

-- Seed default public n-1 version policies
INSERT INTO diana_game_version_policy (game, public_max_internal_version, public_max_rom_version, enforce_web_gate, enforce_cabinet_gate) VALUES
	('chunithm', 21, 259,   true,  true),
	('ongeki',   8,  159,   true,  true),
	('maimaidx', 24, 159,   true,  true),
	('idac',     1,  340,   true,  true),
	('popn',     0,  99999, false, false)
ON CONFLICT (game) DO NOTHING;

-- Backfill roles from aime_user.permissions:
-- Earliest admin account (lowest id with permissions = 2) becomes owner,
-- remaining permissions = 2 accounts become admin, everyone else becomes member.
WITH ranked_admins AS (
	SELECT id, ROW_NUMBER() OVER (ORDER BY id ASC) AS rn
	FROM aime_user
	WHERE permissions = 2
)
INSERT INTO diana_user_roles ("user", role_id, note)
SELECT ra.id, r.id, 'Migrated from aime_user.permissions'
FROM ranked_admins ra
INNER JOIN diana_roles r ON r.slug = CASE WHEN ra.rn = 1 THEN 'owner' ELSE 'admin' END
ON CONFLICT ("user", role_id) DO NOTHING;

INSERT INTO diana_user_roles ("user", role_id, note)
SELECT u.id, r.id, 'Migrated from aime_user.permissions'
FROM aime_user u
INNER JOIN diana_roles r ON r.slug = 'member'
WHERE COALESCE(u.permissions, 1) <> 2
ON CONFLICT ("user", role_id) DO NOTHING;

-- Backfill diana_user_settings from cozynet_user_option
INSERT INTO diana_user_settings ("user", hide_aime_card, session_revoked_before)
SELECT
	u.id,
	COALESCE(
		(SELECT CASE WHEN LOWER(TRIM(o.value)) IN ('0', 'false', 'f') THEN false ELSE true END
		 FROM cozynet_user_option o
		 WHERE o."user" = u.id AND o."key" = 'hide_aime_card'
		 LIMIT 1),
		true
	),
	COALESCE(
		(SELECT CASE WHEN TRIM(o.value) ~ '^[0-9]+$' THEN TRIM(o.value)::BIGINT ELSE 0 END
		 FROM cozynet_user_option o
		 WHERE o."user" = u.id AND o."key" = 'session_revoked_before'
		 LIMIT 1),
		0
	)
FROM aime_user u
WHERE EXISTS (
	SELECT 1 FROM cozynet_user_option o
	WHERE o."user" = u.id AND o."key" IN ('hide_aime_card', 'session_revoked_before')
)
ON CONFLICT ("user") DO NOTHING;

-- Backfill diana_user_game_versions from cozynet_user_option
INSERT INTO diana_user_game_versions ("user", game, selected_version)
SELECT
	o."user",
	CASE o."key"
		WHEN 'chunithm_version' THEN 'chunithm'
		WHEN 'ongeki_version'   THEN 'ongeki'
		WHEN 'maimaidx_version' THEN 'maimaidx'
		WHEN 'idac_version'     THEN 'idac'
	END AS game,
	TRIM(o.value)::INTEGER AS selected_version
FROM cozynet_user_option o
WHERE o."key" IN ('chunithm_version', 'ongeki_version', 'maimaidx_version', 'idac_version')
  AND o.value IS NOT NULL
  AND TRIM(o.value) ~ '^-?[0-9]+$'
ON CONFLICT ("user", game) DO NOTHING;

-- Backfill diana_chuni_user_options from cozynet_user_option
INSERT INTO diana_chuni_user_options ("user", unlock_all_songs, max_tickets)
SELECT
	u.id,
	COALESCE(
		(SELECT CASE WHEN LOWER(TRIM(o.value)) IN ('1', 'true', 't') THEN true ELSE false END
		 FROM cozynet_user_option o
		 WHERE o."user" = u.id AND o."key" = 'unlock_all_songs'
		 LIMIT 1),
		false
	),
	COALESCE(
		(SELECT CASE WHEN LOWER(TRIM(o.value)) IN ('1', 'true', 't') THEN true ELSE false END
		 FROM cozynet_user_option o
		 WHERE o."user" = u.id AND o."key" = 'max_tickets'
		 LIMIT 1),
		false
	)
FROM aime_user u
WHERE EXISTS (
	SELECT 1 FROM cozynet_user_option o
	WHERE o."user" = u.id AND o."key" IN ('unlock_all_songs', 'max_tickets')
)
ON CONFLICT ("user") DO NOTHING;

-- Backfill diana_popn_user_options from cozynet_user_option
INSERT INTO diana_popn_user_options (
	"user",
	force_unlock_songs,
	force_unlock_deco,
	enable_time_play_mode,
	enable_licenses,
	music_phase,
	extra_stage_phase,
	tataite_ponpon_phase
)
SELECT
	u.id,
	COALESCE(
		(SELECT CASE WHEN LOWER(TRIM(o.value)) IN ('0', 'false', 'f') THEN false ELSE true END
		 FROM cozynet_user_option o
		 WHERE o."user" = u.id AND o."key" = 'popn_force_unlock_songs'
		 LIMIT 1),
		true
	),
	COALESCE(
		(SELECT CASE WHEN LOWER(TRIM(o.value)) IN ('0', 'false', 'f') THEN false ELSE true END
		 FROM cozynet_user_option o
		 WHERE o."user" = u.id AND o."key" = 'popn_force_unlock_deco'
		 LIMIT 1),
		true
	),
	COALESCE(
		(SELECT CASE WHEN LOWER(TRIM(o.value)) IN ('1', 'true', 't') THEN true ELSE false END
		 FROM cozynet_user_option o
		 WHERE o."user" = u.id AND o."key" = 'popn_enable_time_play_mode'
		 LIMIT 1),
		false
	),
	COALESCE(
		(SELECT CASE WHEN LOWER(TRIM(o.value)) IN ('0', 'false', 'f') THEN false ELSE true END
		 FROM cozynet_user_option o
		 WHERE o."user" = u.id AND o."key" = 'popn_enable_licenses'
		 LIMIT 1),
		true
	),
	COALESCE(
		(SELECT CASE WHEN TRIM(o.value) ~ '^[0-9]+$' THEN LEAST(32767, TRIM(o.value)::INTEGER)::SMALLINT END
		 FROM cozynet_user_option o
		 WHERE o."user" = u.id AND o."key" = 'popn_music_phase'
		 LIMIT 1),
		8
	),
	COALESCE(
		(SELECT CASE WHEN TRIM(o.value) ~ '^[0-9]+$' THEN LEAST(32767, TRIM(o.value)::INTEGER)::SMALLINT END
		 FROM cozynet_user_option o
		 WHERE o."user" = u.id AND o."key" = 'popn_extra_stage_phase'
		 LIMIT 1),
		4
	),
	COALESCE(
		(SELECT CASE WHEN TRIM(o.value) ~ '^[0-9]+$' THEN LEAST(32767, TRIM(o.value)::INTEGER)::SMALLINT END
		 FROM cozynet_user_option o
		 WHERE o."user" = u.id AND o."key" = 'popn_tataite_ponpon_phase'
		 LIMIT 1),
		12
	)
FROM aime_user u
WHERE EXISTS (
	SELECT 1 FROM cozynet_user_option o
	WHERE o."user" = u.id AND o."key" IN (
		'popn_force_unlock_songs',
		'popn_force_unlock_deco',
		'popn_enable_time_play_mode',
		'popn_enable_licenses',
		'popn_music_phase',
		'popn_extra_stage_phase',
		'popn_tataite_ponpon_phase'
	)
)
ON CONFLICT ("user") DO NOTHING;

-- +goose Down
DROP TABLE IF EXISTS "diana_audit_log" CASCADE;
DROP TABLE IF EXISTS "diana_popn_user_options" CASCADE;
DROP TABLE IF EXISTS "diana_chuni_user_options" CASCADE;
DROP TABLE IF EXISTS "diana_user_game_versions" CASCADE;
DROP TABLE IF EXISTS "diana_user_settings" CASCADE;
DROP INDEX IF EXISTS "diana_version_permissions_user_active_idx";
DROP TABLE IF EXISTS "diana_game_version_policy" CASCADE;
DROP TABLE IF EXISTS "diana_user_capability_overrides" CASCADE;
DROP TABLE IF EXISTS "diana_user_roles" CASCADE;
DROP TABLE IF EXISTS "diana_role_capabilities" CASCADE;
DROP TABLE IF EXISTS "diana_roles" CASCADE;
