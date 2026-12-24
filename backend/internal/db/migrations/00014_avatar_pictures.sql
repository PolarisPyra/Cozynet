-- +goose Up
-- Older imports kept the game's own file names for some avatar pictures, and
-- nothing has those files. A later import has the same item with its picture.
UPDATE chuni_static_avatar b
SET "iconPath" = n."iconPath", "texturePath" = n."texturePath"
FROM (
    SELECT DISTINCT ON ("avatarAccessoryId") "avatarAccessoryId", "iconPath", "texturePath"
    FROM chuni_static_avatar
    WHERE "iconPath" ~ '^[0-9a-f]{32}[.]webp$' AND "texturePath" ~ '^[0-9a-f]{32}[.]webp$'
    ORDER BY "avatarAccessoryId", version DESC
) n
WHERE n."avatarAccessoryId" = b."avatarAccessoryId"
  AND (b."iconPath" LIKE 'CHU\_UI%' OR b."texturePath" LIKE 'CHU\_UI%');

-- +goose Down
SELECT 1;
