-- What O.N.G.E.K.I. Re:Fresh Act.2 saves that Act.1 did not.
-- +goose Up
ALTER TABLE ongeki_profile_option ADD COLUMN "fieldWall" INTEGER DEFAULT 0;
ALTER TABLE ongeki_profile_rating_log ADD COLUMN "newHighestRating" INTEGER DEFAULT 0;

-- Pictures of the O.N.G.E.K.I. interface for Cozynet, cut out of the game's textures by
-- diana-read. kind is the image folder: logos (key: game version) and badges (key: a name).
CREATE TABLE cozynet_static_ongeki_interface (
	id SERIAL NOT NULL,
	version INTEGER NOT NULL,
	kind VARCHAR(32) NOT NULL,
	key VARCHAR(32) NOT NULL,
	"imagePath" VARCHAR(255) NOT NULL,
	PRIMARY KEY (id),
	CONSTRAINT cozynet_static_ongeki_interface_uk UNIQUE (version, kind, key)
);

-- +goose Down
DROP TABLE IF EXISTS cozynet_static_ongeki_interface CASCADE;
ALTER TABLE ongeki_profile_rating_log DROP COLUMN "newHighestRating";
ALTER TABLE ongeki_profile_option DROP COLUMN "fieldWall";
