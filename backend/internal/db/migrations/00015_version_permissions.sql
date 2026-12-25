-- +goose Up
CREATE TABLE diana_version_permissions (
	id SERIAL NOT NULL,
	"user" INTEGER NOT NULL,
	game VARCHAR(32) NOT NULL,
	version INTEGER NOT NULL,
	max_rom_version INTEGER,
	web_access BOOLEAN NOT NULL DEFAULT true,
	game_access BOOLEAN NOT NULL DEFAULT true,
	expires_at TIMESTAMP WITHOUT TIME ZONE,
	granted_by INTEGER,
	note VARCHAR(255),
	created_at TIMESTAMP WITHOUT TIME ZONE NOT NULL DEFAULT now(),
	updated_at TIMESTAMP WITHOUT TIME ZONE NOT NULL DEFAULT now(),
	PRIMARY KEY (id),
	CONSTRAINT diana_version_permissions_uk UNIQUE ("user", game, version),
	FOREIGN KEY("user") REFERENCES aime_user (id) ON DELETE cascade ON UPDATE cascade,
	FOREIGN KEY(granted_by) REFERENCES aime_user (id) ON DELETE SET NULL ON UPDATE cascade
);

CREATE INDEX diana_version_permissions_user_game_idx
	ON diana_version_permissions ("user", game);

-- Migrate legacy cozynet_web_permissions grants (status = 1) into explicit
-- web-only grants for Chunithm and Ongeki so existing whitelisted users keep
-- their web access without automatically opening cabinet access.
INSERT INTO diana_version_permissions ("user", game, version, web_access, game_access, note)
SELECT "user", g.game, -1, true, false, 'Migrated from cozynet_web_permissions'
FROM cozynet_web_permissions
CROSS JOIN (VALUES ('chunithm'), ('ongeki')) AS g(game)
WHERE status = 1
ON CONFLICT ("user", game, version) DO NOTHING;

-- +goose Down
DROP TABLE IF EXISTS "diana_version_permissions" CASCADE;
