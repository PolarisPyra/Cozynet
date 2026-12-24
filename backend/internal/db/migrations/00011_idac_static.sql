-- Names, numbers and pictures of Initial D THE ARCADE for Cozynet, read from the
-- game by diana-read. ARTEMiS has no static tables for this game. docs/idac.md
-- says which saved column each id belongs to.
-- +goose Up
CREATE TABLE cozynet_static_idac_car (
	id SERIAL NOT NULL,
	version INTEGER NOT NULL,
	"carId" INTEGER NOT NULL,
	"makerId" INTEGER NOT NULL,
	"makerName" VARCHAR(255),
	name VARCHAR(255) NOT NULL,
	"shortName" VARCHAR(255) NOT NULL,
	"imagePath" VARCHAR(255),
	PRIMARY KEY (id),
	CONSTRAINT cozynet_static_idac_car_uk UNIQUE (version, "carId")
);

CREATE TABLE cozynet_static_idac_car_color (
	id SERIAL NOT NULL,
	version INTEGER NOT NULL,
	"carId" INTEGER NOT NULL,
	"colorNumber" INTEGER NOT NULL,
	category VARCHAR(8) NOT NULL,
	"colorId" INTEGER NOT NULL,
	name VARCHAR(255) NOT NULL,
	PRIMARY KEY (id),
	CONSTRAINT cozynet_static_idac_car_color_uk UNIQUE (version, "carId", "colorNumber")
);

CREATE TABLE cozynet_static_idac_car_part (
	id SERIAL NOT NULL,
	version INTEGER NOT NULL,
	"carId" INTEGER NOT NULL,
	"partId" INTEGER NOT NULL,
	name VARCHAR(255) NOT NULL,
	"isSet" BOOLEAN NOT NULL,
	"categoryId" INTEGER,
	"makerId" INTEGER NOT NULL,
	PRIMARY KEY (id),
	CONSTRAINT cozynet_static_idac_car_part_uk UNIQUE (version, "carId", "partId")
);

CREATE TABLE cozynet_static_idac_course (
	id SERIAL NOT NULL,
	version INTEGER NOT NULL,
	"courseId" INTEGER NOT NULL,
	name VARCHAR(255) NOT NULL,
	"shortName" VARCHAR(255) NOT NULL,
	direction VARCHAR(255) NOT NULL,
	distance VARCHAR(255) NOT NULL,
	layout VARCHAR(32) NOT NULL,
	"sortOrder" INTEGER NOT NULL,
	"imagePath" VARCHAR(255),
	PRIMARY KEY (id),
	CONSTRAINT cozynet_static_idac_course_uk UNIQUE (version, "courseId")
);

CREATE TABLE cozynet_static_idac_avatar (
	id SERIAL NOT NULL,
	version INTEGER NOT NULL,
	category VARCHAR(32) NOT NULL,
	"itemId" INTEGER NOT NULL,
	name VARCHAR(255) NOT NULL,
	rarity VARCHAR(32) NOT NULL,
	"imagePath" VARCHAR(255),
	PRIMARY KEY (id),
	CONSTRAINT cozynet_static_idac_avatar_uk UNIQUE (version, category, "itemId")
);

CREATE TABLE cozynet_static_idac_title (
	id SERIAL NOT NULL,
	version INTEGER NOT NULL,
	"titleId" INTEGER NOT NULL,
	name VARCHAR(255) NOT NULL,
	"explainText" VARCHAR(255) NOT NULL,
	"imagePath" VARCHAR(255),
	PRIMARY KEY (id),
	CONSTRAINT cozynet_static_idac_title_uk UNIQUE (version, "titleId")
);

CREATE TABLE cozynet_static_idac_music (
	id SERIAL NOT NULL,
	version INTEGER NOT NULL,
	"musicId" INTEGER NOT NULL,
	"rewardId" INTEGER,
	title VARCHAR(255) NOT NULL,
	artist VARCHAR(255) NOT NULL,
	"imagePath" VARCHAR(255),
	PRIMARY KEY (id),
	CONSTRAINT cozynet_static_idac_music_uk UNIQUE (version, "musicId")
);

CREATE TABLE cozynet_static_idac_chapter (
	id SERIAL NOT NULL,
	version INTEGER NOT NULL,
	"chapterId" INTEGER NOT NULL,
	name VARCHAR(255) NOT NULL,
	"imagePath" VARCHAR(255),
	PRIMARY KEY (id),
	CONSTRAINT cozynet_static_idac_chapter_uk UNIQUE (version, "chapterId")
);

CREATE TABLE cozynet_static_idac_episode (
	id SERIAL NOT NULL,
	version INTEGER NOT NULL,
	"episodeId" INTEGER NOT NULL,
	number VARCHAR(255) NOT NULL,
	name VARCHAR(255) NOT NULL,
	PRIMARY KEY (id),
	CONSTRAINT cozynet_static_idac_episode_uk UNIQUE (version, "episodeId")
);

-- Everything that is only an id with a name, a picture or both.
CREATE TABLE cozynet_static_idac_item (
	id SERIAL NOT NULL,
	version INTEGER NOT NULL,
	category VARCHAR(32) NOT NULL,
	"itemId" INTEGER NOT NULL,
	name VARCHAR(255),
	"minValue" INTEGER,
	"imagePath" VARCHAR(255),
	PRIMARY KEY (id),
	CONSTRAINT cozynet_static_idac_item_uk UNIQUE (version, category, "itemId")
);

-- +goose Down
DROP TABLE IF EXISTS cozynet_static_idac_item CASCADE;
DROP TABLE IF EXISTS cozynet_static_idac_episode CASCADE;
DROP TABLE IF EXISTS cozynet_static_idac_chapter CASCADE;
DROP TABLE IF EXISTS cozynet_static_idac_music CASCADE;
DROP TABLE IF EXISTS cozynet_static_idac_title CASCADE;
DROP TABLE IF EXISTS cozynet_static_idac_avatar CASCADE;
DROP TABLE IF EXISTS cozynet_static_idac_course CASCADE;
DROP TABLE IF EXISTS cozynet_static_idac_car_part CASCADE;
DROP TABLE IF EXISTS cozynet_static_idac_car_color CASCADE;
DROP TABLE IF EXISTS cozynet_static_idac_car CASCADE;
