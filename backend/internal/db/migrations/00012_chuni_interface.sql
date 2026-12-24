-- Pictures of the CHUNITHM interface for Cozynet, cut out of the game's textures by
-- diana-read. kind is the image folder: logos (key: game version), honorBackgrounds
-- (key: rareType of the trophy), badges and avatarStatic (key: a name).
-- +goose Up
CREATE TABLE cozynet_static_chuni_interface (
	id SERIAL NOT NULL,
	version INTEGER NOT NULL,
	kind VARCHAR(32) NOT NULL,
	key VARCHAR(32) NOT NULL,
	"imagePath" VARCHAR(255) NOT NULL,
	PRIMARY KEY (id),
	CONSTRAINT cozynet_static_chuni_interface_uk UNIQUE (version, kind, key)
);

-- +goose Down
DROP TABLE IF EXISTS cozynet_static_chuni_interface CASCADE;
