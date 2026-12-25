-- +goose Up
-- Align seeded diana_game_version_policy rows with actual retail n-1 baselines:
--   - maimaidx: CiRCLE PLUS (v26, ROM <= 169) is retail n-1 (MAGiCAL v27 / 170+ is n-0; CiRCLE v25 / 160-164 is retail n-2)
--   - idac:     Season 5 (v4, 3.00-3.21, ROM <= 329) is retail n-1 (Season 6 v5, 3.30-3.41, ROM 330+ is n-0)

UPDATE diana_game_version_policy
SET public_max_internal_version = 26,
    public_max_rom_version = 169,
    enforce_web_gate = true,
    enforce_cabinet_gate = true
WHERE game = 'maimaidx'
  AND (
    updated_by IS NULL
    OR (public_max_internal_version = 24 AND public_max_rom_version = 159)
  );

UPDATE diana_game_version_policy
SET public_max_internal_version = 4,
    public_max_rom_version = 329,
    enforce_web_gate = true,
    enforce_cabinet_gate = true
WHERE game = 'idac'
  AND (
    updated_by IS NULL
    OR (public_max_internal_version = 1 AND public_max_rom_version = 340)
  );

INSERT INTO diana_game_version_policy (game, public_max_internal_version, public_max_rom_version, enforce_web_gate, enforce_cabinet_gate) VALUES
	('chunithm', 20, 254, true, true),
	('ongeki',   8,  159, true, true),
	('maimaidx', 26, 169, true, true),
	('idac',     4,  329, true, true),
	('popn',     28, 28,  true, true)
ON CONFLICT (game) DO NOTHING;

-- +goose Down
UPDATE diana_game_version_policy
SET public_max_internal_version = 24,
    public_max_rom_version = 159
WHERE game = 'maimaidx' AND updated_by IS NULL;

UPDATE diana_game_version_policy
SET public_max_internal_version = 1,
    public_max_rom_version = 340
WHERE game = 'idac' AND updated_by IS NULL;
