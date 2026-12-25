-- +goose Up
-- Canonical version catalog, multi-region ROM-to-internal-version ranges, and
-- retail version feed observations. Single source of truth for both Diana Go
-- servlets and Cozynet Hono/React web APIs.

CREATE TABLE diana_game_versions (
    game VARCHAR(32) NOT NULL,
    internal_version INTEGER NOT NULL,
    name VARCHAR(128) NOT NULL,
    retail_tier VARCHAR(16) NOT NULL DEFAULT 'legacy'
        CHECK (retail_tier IN ('legacy', 'n-2', 'n-1', 'n-0', 'upcoming')),
    primary_game_code VARCHAR(16) NOT NULL,
    jp_min_rom INTEGER NOT NULL,
    jp_max_rom INTEGER NOT NULL,
    released_at DATE NULL,
    is_supported BOOLEAN NOT NULL DEFAULT TRUE,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (game, internal_version),
    CHECK (jp_min_rom <= jp_max_rom)
);

CREATE UNIQUE INDEX idx_diana_game_versions_one_n0
    ON diana_game_versions (game)
    WHERE retail_tier = 'n-0';

CREATE UNIQUE INDEX idx_diana_game_versions_one_n1
    ON diana_game_versions (game)
    WHERE retail_tier = 'n-1';

CREATE INDEX idx_diana_game_versions_game_desc
    ON diana_game_versions (game, internal_version DESC);

CREATE TABLE diana_game_rom_ranges (
    game_code VARCHAR(16) NOT NULL,
    min_rom INTEGER NOT NULL,
    max_rom INTEGER NOT NULL,
    game VARCHAR(32) NOT NULL,
    internal_version INTEGER NOT NULL,
    region VARCHAR(16) NOT NULL DEFAULT 'JP'
        CHECK (region IN ('JP', 'INTL', 'CN', 'LEGACY')),
    label VARCHAR(128) NULL,
    PRIMARY KEY (game_code, min_rom),
    FOREIGN KEY (game, internal_version)
        REFERENCES diana_game_versions (game, internal_version)
        ON DELETE CASCADE,
    CHECK (min_rom <= max_rom)
);

CREATE INDEX idx_diana_game_rom_ranges_game_ver
    ON diana_game_rom_ranges (game, internal_version);

CREATE TABLE diana_version_feed_observations (
    id BIGSERIAL PRIMARY KEY,
    source VARCHAR(32) NOT NULL DEFAULT 'allnet_ver_list',
    game VARCHAR(32) NOT NULL,
    game_code VARCHAR(16) NOT NULL,
    observed_title VARCHAR(160) NOT NULL,
    observed_rom INTEGER NOT NULL,
    observed_patch VARCHAR(64) NOT NULL DEFAULT '',
    observed_date DATE NULL,
    status VARCHAR(16) NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'applied', 'ignored')),
    first_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    resolved_by INTEGER NULL REFERENCES aime_user(id) ON DELETE SET NULL,
    resolved_at TIMESTAMPTZ NULL,
    UNIQUE (source, game, observed_rom, observed_patch)
);

CREATE INDEX idx_diana_version_feed_observations_status_game
    ON diana_version_feed_observations (status, game);

-- Seed canonical versions for all 5 games.
INSERT INTO diana_game_versions
    (game, internal_version, name, retail_tier, primary_game_code, jp_min_rom, jp_max_rom, released_at, is_supported)
VALUES
    -- CHUNITHM (pre-NEW SDBT v0-v10, NEW+ SDHD v11-v21)
    ('chunithm', 0,  'CHUNITHM',          'legacy', 'SDBT', 100, 104, '2015-07-16', TRUE),
    ('chunithm', 1,  'CHUNITHM PLUS',     'legacy', 'SDBT', 105, 109, '2016-02-04', TRUE),
    ('chunithm', 2,  'AIR',               'legacy', 'SDBT', 110, 114, '2016-08-25', TRUE),
    ('chunithm', 3,  'AIR PLUS',          'legacy', 'SDBT', 115, 119, '2017-02-09', TRUE),
    ('chunithm', 4,  'STAR',              'legacy', 'SDBT', 120, 124, '2017-08-24', TRUE),
    ('chunithm', 5,  'STAR PLUS',         'legacy', 'SDBT', 125, 129, '2018-03-08', TRUE),
    ('chunithm', 6,  'AMAZON',            'legacy', 'SDBT', 130, 134, '2018-10-25', TRUE),
    ('chunithm', 7,  'AMAZON PLUS',       'legacy', 'SDBT', 135, 139, '2019-04-11', TRUE),
    ('chunithm', 8,  'CRYSTAL',           'legacy', 'SDBT', 140, 144, '2019-10-24', TRUE),
    ('chunithm', 9,  'CRYSTAL PLUS',      'legacy', 'SDBT', 145, 149, '2020-07-16', TRUE),
    ('chunithm', 10, 'PARADISE / LOST',   'legacy', 'SDBT', 150, 199, '2021-01-21', TRUE),
    ('chunithm', 11, 'NEW',               'legacy', 'SDHD', 200, 204, '2021-11-04', TRUE),
    ('chunithm', 12, 'NEW PLUS',          'legacy', 'SDHD', 205, 209, '2022-04-14', TRUE),
    ('chunithm', 13, 'SUN',               'legacy', 'SDHD', 210, 214, '2022-10-13', TRUE),
    ('chunithm', 14, 'SUN PLUS',          'legacy', 'SDHD', 215, 219, '2023-05-11', TRUE),
    ('chunithm', 15, 'LUMINOUS',          'legacy', 'SDHD', 220, 224, '2023-12-14', TRUE),
    ('chunithm', 16, 'LUMINOUS PLUS',     'legacy', 'SDHD', 225, 229, '2024-06-20', TRUE),
    ('chunithm', 17, 'VERSE',             'legacy', 'SDHD', 230, 239, '2024-12-12', TRUE),
    ('chunithm', 18, 'X-VERSE',           'legacy', 'SDHD', 240, 244, '2025-07-16', TRUE),
    ('chunithm', 19, 'X-VERSE-X',         'n-2',    'SDHD', 245, 249, '2025-12-11', TRUE),
    ('chunithm', 20, 'MATE',              'n-1',    'SDHD', 250, 254, '2026-07-16', TRUE),
    ('chunithm', 21, 'MATE PLUS',         'n-0',    'SDHD', 255, 259, '2026-12-10', TRUE),

    -- O.N.G.E.K.I. (SDDT v0-v9)
    ('ongeki', 0, 'O.N.G.E.K.I.',         'legacy', 'SDDT', 100, 104, '2018-07-26', TRUE),
    ('ongeki', 1, 'O.N.G.E.K.I. PLUS',    'legacy', 'SDDT', 105, 109, '2019-02-07', TRUE),
    ('ongeki', 2, 'SUMMER',               'legacy', 'SDDT', 110, 114, '2019-08-22', TRUE),
    ('ongeki', 3, 'SUMMER PLUS',          'legacy', 'SDDT', 115, 119, '2020-02-20', TRUE),
    ('ongeki', 4, 'R.E.D.',               'legacy', 'SDDT', 120, 124, '2020-09-30', TRUE),
    ('ongeki', 5, 'R.E.D. PLUS',          'legacy', 'SDDT', 125, 129, '2021-03-31', TRUE),
    ('ongeki', 6, 'bright',               'legacy', 'SDDT', 130, 134, '2021-10-21', TRUE),
    ('ongeki', 7, 'bright MEMORY',        'n-2',    'SDDT', 135, 149, '2022-03-03', TRUE),
    ('ongeki', 8, 'Re:Fresh',             'n-1',    'SDDT', 150, 159, '2025-03-27', TRUE),
    ('ongeki', 9, 'Re:Fresh Act.2',       'n-0',    'SDDT', 160, 169, '2026-04-23', TRUE),

    -- maimai (pre-DX v0-v12) and maimai DX (SDEZ v13-v27)
    ('maimaidx', 0,  'maimai',                   'legacy', 'SBXL', 100, 109, '2012-07-11', TRUE),
    ('maimaidx', 1,  'maimai PLUS',              'legacy', 'SBXL', 110, 119, '2012-12-13', TRUE),
    ('maimaidx', 2,  'maimai GreeN',             'legacy', 'SBZF', 120, 129, '2013-07-11', TRUE),
    ('maimaidx', 3,  'maimai GreeN PLUS',        'legacy', 'SBZF', 130, 139, '2014-02-26', TRUE),
    ('maimaidx', 4,  'maimai ORANGE',            'legacy', 'SDBM', 140, 149, '2014-09-18', TRUE),
    ('maimaidx', 5,  'maimai ORANGE PLUS',       'legacy', 'SDBM', 150, 159, '2015-03-19', TRUE),
    ('maimaidx', 6,  'maimai PiNK',              'legacy', 'SDCQ', 160, 169, '2015-12-09', TRUE),
    ('maimaidx', 7,  'maimai PiNK PLUS',         'legacy', 'SDCQ', 170, 179, '2016-06-30', TRUE),
    ('maimaidx', 8,  'maimai MURASAKi',          'legacy', 'SDDK', 180, 184, '2016-12-15', TRUE),
    ('maimaidx', 9,  'maimai MURASAKi PLUS',     'legacy', 'SDDK', 185, 189, '2017-06-22', TRUE),
    ('maimaidx', 10, 'maimai MiLK',              'legacy', 'SDDZ', 190, 194, '2017-12-14', TRUE),
    ('maimaidx', 11, 'maimai MiLK PLUS',         'legacy', 'SDDZ', 195, 196, '2018-06-21', TRUE),
    ('maimaidx', 12, 'maimai FiNALE',            'legacy', 'SDEY', 197, 199, '2018-12-13', TRUE),
    ('maimaidx', 13, 'maimai DX',                'legacy', 'SDEZ', 100, 109, '2019-07-11', TRUE),
    ('maimaidx', 14, 'maimai DX PLUS',           'legacy', 'SDEZ', 110, 113, '2020-01-23', TRUE),
    ('maimaidx', 15, 'maimai DX Splash',         'legacy', 'SDEZ', 114, 116, '2020-09-17', TRUE),
    ('maimaidx', 16, 'maimai DX Splash PLUS',    'legacy', 'SDEZ', 117, 119, '2021-03-18', TRUE),
    ('maimaidx', 17, 'maimai DX UNiVERSE',       'legacy', 'SDEZ', 120, 124, '2021-09-16', TRUE),
    ('maimaidx', 18, 'maimai DX UNiVERSE PLUS',  'legacy', 'SDEZ', 125, 129, '2022-03-24', TRUE),
    ('maimaidx', 19, 'maimai DX FESTiVAL',       'legacy', 'SDEZ', 130, 134, '2022-09-15', TRUE),
    ('maimaidx', 20, 'maimai DX FESTiVAL PLUS',  'legacy', 'SDEZ', 135, 139, '2023-03-23', TRUE),
    ('maimaidx', 21, 'maimai DX BUDDiES',        'legacy', 'SDEZ', 140, 144, '2023-09-14', TRUE),
    ('maimaidx', 22, 'maimai DX BUDDiES PLUS',   'legacy', 'SDEZ', 145, 149, '2024-03-21', TRUE),
    ('maimaidx', 23, 'maimai DX PRiSM',          'legacy', 'SDEZ', 150, 154, '2024-09-12', TRUE),
    ('maimaidx', 24, 'maimai DX PRiSM PLUS',     'legacy', 'SDEZ', 155, 159, '2025-03-13', TRUE),
    ('maimaidx', 25, 'maimai DX CiRCLE',         'n-2',    'SDEZ', 160, 164, '2025-09-18', TRUE),
    ('maimaidx', 26, 'maimai DX CiRCLE PLUS',    'n-1',    'SDEZ', 165, 169, '2026-03-19', TRUE),
    ('maimaidx', 27, 'maimai DX MAGiCAL',        'n-0',    'SDEZ', 170, 174, '2026-09-17', FALSE),

    -- Initial D THE ARCADE (SDGT v0-v5)
    ('idac', 0, 'Season 1', 'legacy', 'SDGT', 100, 139, '2021-02-25', TRUE),
    ('idac', 1, 'Season 2', 'legacy', 'SDGT', 140, 199, '2022-04-21', TRUE),
    ('idac', 2, 'Season 3', 'legacy', 'SDGT', 200, 239, '2023-04-20', TRUE),
    ('idac', 3, 'Season 4', 'n-2',    'SDGT', 240, 299, '2024-04-18', TRUE),
    ('idac', 4, 'Season 5', 'n-1',    'SDGT', 300, 329, '2025-04-17', TRUE),
    ('idac', 5, 'Season 6', 'n-0',    'SDGT', 330, 349, '2026-04-09', TRUE),

    -- pop'n music (M39 v24-v29)
    ('popn', 24, 'Usaneko',       'legacy', 'M39', 24, 24, '2016-12-14', TRUE),
    ('popn', 25, 'peace',         'legacy', 'M39', 25, 25, '2018-10-17', TRUE),
    ('popn', 26, 'Kaimei Riddles','legacy', 'M39', 26, 26, '2020-12-09', TRUE),
    ('popn', 27, 'UniLab',        'n-2',    'M39', 27, 27, '2022-09-13', TRUE),
    ('popn', 28, 'Jam&Fizz',      'n-1',    'M39', 28, 28, '2024-09-25', TRUE),
    ('popn', 29, 'High☆Cheers!!', 'n-0',    'M39', 29, 29, '2025-12-18', TRUE)
ON CONFLICT (game, internal_version) DO NOTHING;

-- Seed multi-region ROM ranges for every game code Diana accepts.
INSERT INTO diana_game_rom_ranges
    (game_code, min_rom, max_rom, game, internal_version, region, label)
VALUES
    -- CHUNITHM pre-NEW (SDBT)
    ('SDBT', 100, 104, 'chunithm', 0,  'LEGACY', 'CHUNITHM'),
    ('SDBT', 105, 109, 'chunithm', 1,  'LEGACY', 'CHUNITHM PLUS'),
    ('SDBT', 110, 114, 'chunithm', 2,  'LEGACY', 'AIR'),
    ('SDBT', 115, 119, 'chunithm', 3,  'LEGACY', 'AIR PLUS'),
    ('SDBT', 120, 124, 'chunithm', 4,  'LEGACY', 'STAR'),
    ('SDBT', 125, 129, 'chunithm', 5,  'LEGACY', 'STAR PLUS'),
    ('SDBT', 130, 134, 'chunithm', 6,  'LEGACY', 'AMAZON'),
    ('SDBT', 135, 139, 'chunithm', 7,  'LEGACY', 'AMAZON PLUS'),
    ('SDBT', 140, 144, 'chunithm', 8,  'LEGACY', 'CRYSTAL'),
    ('SDBT', 145, 149, 'chunithm', 9,  'LEGACY', 'CRYSTAL PLUS'),
    ('SDBT', 150, 154, 'chunithm', 10, 'LEGACY', 'PARADISE'),
    ('SDBT', 155, 199, 'chunithm', 10, 'LEGACY', 'PARADISE LOST'),

    -- CHUNITHM NEW+ JP (SDHD)
    ('SDHD', 200, 204, 'chunithm', 11, 'JP', 'NEW'),
    ('SDHD', 205, 209, 'chunithm', 12, 'JP', 'NEW PLUS'),
    ('SDHD', 210, 214, 'chunithm', 13, 'JP', 'SUN'),
    ('SDHD', 215, 219, 'chunithm', 14, 'JP', 'SUN PLUS'),
    ('SDHD', 220, 224, 'chunithm', 15, 'JP', 'LUMINOUS'),
    ('SDHD', 225, 229, 'chunithm', 16, 'JP', 'LUMINOUS PLUS'),
    ('SDHD', 230, 239, 'chunithm', 17, 'JP', 'VERSE'),
    ('SDHD', 240, 244, 'chunithm', 18, 'JP', 'X-VERSE'),
    ('SDHD', 245, 249, 'chunithm', 19, 'JP', 'X-VERSE-X'),
    ('SDHD', 250, 254, 'chunithm', 20, 'JP', 'MATE'),
    ('SDHD', 255, 259, 'chunithm', 21, 'JP', 'MATE PLUS'),

    -- CHUNITHM International (SDGS)
    ('SDGS', 100, 104, 'chunithm', 9,  'INTL', 'SUPERSTAR'),
    ('SDGS', 105, 109, 'chunithm', 10, 'INTL', 'SUPERSTAR PLUS'),
    ('SDGS', 110, 114, 'chunithm', 11, 'INTL', 'NEW'),
    ('SDGS', 115, 119, 'chunithm', 12, 'INTL', 'NEW PLUS'),
    ('SDGS', 120, 124, 'chunithm', 13, 'INTL', 'SUN'),
    ('SDGS', 125, 129, 'chunithm', 14, 'INTL', 'SUN PLUS'),
    ('SDGS', 130, 134, 'chunithm', 15, 'INTL', 'LUMINOUS'),
    ('SDGS', 135, 139, 'chunithm', 16, 'INTL', 'LUMINOUS PLUS'),
    ('SDGS', 140, 149, 'chunithm', 17, 'INTL', 'VERSE'),
    ('SDGS', 150, 154, 'chunithm', 18, 'INTL', 'X-VERSE'),
    ('SDGS', 155, 159, 'chunithm', 19, 'INTL', 'X-VERSE-X'),
    ('SDGS', 160, 164, 'chunithm', 20, 'INTL', 'MATE'),
    ('SDGS', 165, 169, 'chunithm', 21, 'INTL', 'MATE PLUS'),

    -- CHUNITHM CN (SDHJ)
    ('SDHJ', 100, 109, 'chunithm', 11, 'CN', 'NEW'),
    ('SDHJ', 110, 119, 'chunithm', 12, 'CN', 'NEW PLUS'),
    ('SDHJ', 120, 129, 'chunithm', 15, 'CN', 'LUMINOUS'),
    ('SDHJ', 130, 139, 'chunithm', 17, 'CN', 'VERSE'),

    -- O.N.G.E.K.I. JP (SDDT)
    ('SDDT', 100, 104, 'ongeki', 0, 'JP', 'O.N.G.E.K.I.'),
    ('SDDT', 105, 109, 'ongeki', 1, 'JP', 'O.N.G.E.K.I. PLUS'),
    ('SDDT', 110, 114, 'ongeki', 2, 'JP', 'SUMMER'),
    ('SDDT', 115, 119, 'ongeki', 3, 'JP', 'SUMMER PLUS'),
    ('SDDT', 120, 124, 'ongeki', 4, 'JP', 'R.E.D.'),
    ('SDDT', 125, 129, 'ongeki', 5, 'JP', 'R.E.D. PLUS'),
    ('SDDT', 130, 134, 'ongeki', 6, 'JP', 'bright'),
    ('SDDT', 135, 149, 'ongeki', 7, 'JP', 'bright MEMORY'),
    ('SDDT', 150, 159, 'ongeki', 8, 'JP', 'Re:Fresh'),
    ('SDDT', 160, 169, 'ongeki', 9, 'JP', 'Re:Fresh Act.2'),

    -- maimai pre-DX legacy (SBXL..SDEY)
    ('SBXL', 100, 109, 'maimaidx', 0,  'LEGACY', 'maimai'),
    ('SBXL', 110, 119, 'maimaidx', 1,  'LEGACY', 'maimai PLUS'),
    ('SBZF', 120, 129, 'maimaidx', 2,  'LEGACY', 'maimai GreeN'),
    ('SBZF', 130, 139, 'maimaidx', 3,  'LEGACY', 'maimai GreeN PLUS'),
    ('SDBM', 140, 149, 'maimaidx', 4,  'LEGACY', 'maimai ORANGE'),
    ('SDBM', 150, 159, 'maimaidx', 5,  'LEGACY', 'maimai ORANGE PLUS'),
    ('SDCQ', 160, 169, 'maimaidx', 6,  'LEGACY', 'maimai PiNK'),
    ('SDCQ', 170, 179, 'maimaidx', 7,  'LEGACY', 'maimai PiNK PLUS'),
    ('SDDK', 180, 184, 'maimaidx', 8,  'LEGACY', 'maimai MURASAKi'),
    ('SDDK', 185, 189, 'maimaidx', 9,  'LEGACY', 'maimai MURASAKi PLUS'),
    ('SDDZ', 190, 194, 'maimaidx', 10, 'LEGACY', 'maimai MiLK'),
    ('SDDZ', 195, 196, 'maimaidx', 11, 'LEGACY', 'maimai MiLK PLUS'),
    ('SDEY', 197, 199, 'maimaidx', 12, 'LEGACY', 'maimai FiNALE'),

    -- maimai DX JP (SDEZ)
    ('SDEZ', 100, 109, 'maimaidx', 13, 'JP', 'maimai DX'),
    ('SDEZ', 110, 113, 'maimaidx', 14, 'JP', 'maimai DX PLUS'),
    ('SDEZ', 114, 116, 'maimaidx', 15, 'JP', 'maimai DX Splash'),
    ('SDEZ', 117, 119, 'maimaidx', 16, 'JP', 'maimai DX Splash PLUS'),
    ('SDEZ', 120, 124, 'maimaidx', 17, 'JP', 'maimai DX UNiVERSE'),
    ('SDEZ', 125, 129, 'maimaidx', 18, 'JP', 'maimai DX UNiVERSE PLUS'),
    ('SDEZ', 130, 134, 'maimaidx', 19, 'JP', 'maimai DX FESTiVAL'),
    ('SDEZ', 135, 139, 'maimaidx', 20, 'JP', 'maimai DX FESTiVAL PLUS'),
    ('SDEZ', 140, 144, 'maimaidx', 21, 'JP', 'maimai DX BUDDiES'),
    ('SDEZ', 145, 149, 'maimaidx', 22, 'JP', 'maimai DX BUDDiES PLUS'),
    ('SDEZ', 150, 154, 'maimaidx', 23, 'JP', 'maimai DX PRiSM'),
    ('SDEZ', 155, 159, 'maimaidx', 24, 'JP', 'maimai DX PRiSM PLUS'),
    ('SDEZ', 160, 164, 'maimaidx', 25, 'JP', 'maimai DX CiRCLE'),
    ('SDEZ', 165, 169, 'maimaidx', 26, 'JP', 'maimai DX CiRCLE PLUS'),
    ('SDEZ', 170, 174, 'maimaidx', 27, 'JP', 'maimai DX MAGiCAL'),

    -- maimai DX International (SDGA)
    ('SDGA', 100, 104, 'maimaidx', 13, 'INTL', 'maimai DX'),
    ('SDGA', 105, 109, 'maimaidx', 14, 'INTL', 'maimai DX PLUS'),
    ('SDGA', 110, 114, 'maimaidx', 15, 'INTL', 'maimai DX Splash'),
    ('SDGA', 115, 119, 'maimaidx', 16, 'INTL', 'maimai DX Splash PLUS'),
    ('SDGA', 120, 124, 'maimaidx', 17, 'INTL', 'maimai DX UNiVERSE'),
    ('SDGA', 125, 129, 'maimaidx', 18, 'INTL', 'maimai DX UNiVERSE PLUS'),
    ('SDGA', 130, 134, 'maimaidx', 19, 'INTL', 'maimai DX FESTiVAL'),
    ('SDGA', 135, 139, 'maimaidx', 20, 'INTL', 'maimai DX FESTiVAL PLUS'),
    ('SDGA', 140, 144, 'maimaidx', 21, 'INTL', 'maimai DX BUDDiES'),
    ('SDGA', 145, 149, 'maimaidx', 22, 'INTL', 'maimai DX BUDDiES PLUS'),
    ('SDGA', 150, 154, 'maimaidx', 23, 'INTL', 'maimai DX PRiSM'),
    ('SDGA', 155, 159, 'maimaidx', 24, 'INTL', 'maimai DX PRiSM PLUS'),
    ('SDGA', 160, 164, 'maimaidx', 25, 'INTL', 'maimai DX CiRCLE'),
    ('SDGA', 165, 169, 'maimaidx', 26, 'INTL', 'maimai DX CiRCLE PLUS'),
    ('SDGA', 170, 174, 'maimaidx', 27, 'INTL', 'maimai DX MAGiCAL'),

    -- maimai DX CN (SDGB)
    ('SDGB', 100, 104, 'maimaidx', 13, 'CN', 'maimai DX'),
    ('SDGB', 105, 109, 'maimaidx', 14, 'CN', 'maimai DX PLUS'),
    ('SDGB', 110, 114, 'maimaidx', 15, 'CN', 'maimai DX Splash'),
    ('SDGB', 115, 119, 'maimaidx', 16, 'CN', 'maimai DX Splash PLUS'),
    ('SDGB', 120, 124, 'maimaidx', 17, 'CN', 'maimai DX UNiVERSE'),
    ('SDGB', 125, 129, 'maimaidx', 18, 'CN', 'maimai DX UNiVERSE PLUS'),
    ('SDGB', 130, 134, 'maimaidx', 19, 'CN', 'maimai DX FESTiVAL'),
    ('SDGB', 135, 139, 'maimaidx', 20, 'CN', 'maimai DX FESTiVAL PLUS'),
    ('SDGB', 140, 144, 'maimaidx', 21, 'CN', 'maimai DX BUDDiES'),
    ('SDGB', 145, 149, 'maimaidx', 22, 'CN', 'maimai DX BUDDiES PLUS'),
    ('SDGB', 150, 154, 'maimaidx', 23, 'CN', 'maimai DX PRiSM'),

    -- Initial D THE ARCADE (SDGT)
    ('SDGT', 100, 139, 'idac', 0, 'JP', 'Season 1'),
    ('SDGT', 140, 199, 'idac', 1, 'JP', 'Season 2'),
    ('SDGT', 200, 239, 'idac', 2, 'JP', 'Season 3'),
    ('SDGT', 240, 299, 'idac', 3, 'JP', 'Season 4'),
    ('SDGT', 300, 329, 'idac', 4, 'JP', 'Season 5'),
    ('SDGT', 330, 349, 'idac', 5, 'JP', 'Season 6'),

    -- pop'n music (M39)
    ('M39', 24, 24, 'popn', 24, 'JP', 'Usaneko'),
    ('M39', 25, 25, 'popn', 25, 'JP', 'peace'),
    ('M39', 26, 26, 'popn', 26, 'JP', 'Kaimei Riddles'),
    ('M39', 27, 27, 'popn', 27, 'JP', 'UniLab'),
    ('M39', 28, 28, 'popn', 28, 'JP', 'Jam&Fizz'),
    ('M39', 29, 29, 'popn', 29, 'JP', 'High☆Cheers!!')
ON CONFLICT (game_code, min_rom) DO NOTHING;

-- +goose Down
DROP TABLE IF EXISTS diana_version_feed_observations;
DROP TABLE IF EXISTS diana_game_rom_ranges;
DROP TABLE IF EXISTS diana_game_versions;
