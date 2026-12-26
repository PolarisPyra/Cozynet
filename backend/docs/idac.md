# Initial D THE ARCADE (SDGT)

| Game version | Internal version | Handlers |
| --- | --- | --- |
| 1.00–1.39 | 0 | none, as in ARTEMiS |
| 1.40–1.70 | 1 | Season 2, the ARTEMiS port |
| 2.00–3.41 | 5 | Season 2 plus `season6.go` and `team.go`, in the format of 3.41 |

ARTEMiS has nothing after Season 2. The 3.41 request and reply layouts were read from the 3.41 client;
`internal/titles/idac/data/schema_v341.txt` lists them. Every reply goes through this schema: missing fields
are sent as zero, unknown ones are dropped. Versions between 2.00 and 3.40 get the same format, which may not
fit them.

When `allow_unregistered_serials` is false, cabinets are capped by the `idac` row in `diana_game_version_policies`
(seeded to Season 5 `n-1` / ROM `321` from `diana_game_versions`) unless an owner of the cabinet's arcade holds the
Preview/Admin/Owner role or an active `diana_version_permissions` grant for `idac` with `game_access = true`
(configurable in the Admin Users panel), or the cabinet's legacy `machine.data` JSON sets `max_idac_version`
(e.g. `341`, or `null` to disable the cap).

**Only the boot has been run against the game** (3.41: configuration, time release data and bookkeeping). The rest
of the 3.x part is covered by tests that send requests in the client's layout.

## Setup

`scripts/install.sh` and `scripts/setup-game.sh` in the repo root do this for you (`docs/deployment.md`, quick setup).
By hand:

1. Copy `config/example/idac.yaml` and set `matching_host` to the server's public IPv4 (used for P2P room matching).
2. For proper HTTPS title and matching domains (recommended so the 3.x client connects over TLS to a real domain), set `server.use_https: True` in `core.yaml` (or `idac.yaml`) with a publicly trusted TLS certificate on port 443 (`docs/deployment.md` section 4.8). Set `server.matching_domain` in `idac.yaml` if you want a separate subdomain for `domain_matching`.
3. Open UDP `port_echo1` and `port_echo2`. `server.listen_address` must not be 127.0.0.1.
4. Register the keychip with the country the game is set to. An export client gets no server address when
   ALL.Net answers JPN, which is also the answer for an unregistered keychip.

## Time release data

This is what is out: cars, courses, story chapters, parts, music, menus, announcements and the battle balance.
Diana does not ship with any for 3.x, so import it yourself:

    bin/diana-read --config config --game SDGT --version 5 --binfolder /path/to/InitialD_Game

This stores the `TimeReleaseData*.bin` files found below the folder. If you have newer data as a
`<date>_timeRelease_v<version>.json` file, put it in the folder too, or give its path as `--binfolder`.

- The date in the JSON's file name is the data's number. The `TimeReleaseData*.bin` files of the game have a number of
  their own (561 for 3.41), so dated files always win over them.
- A cabinet gets the newest data for its version, or else for the version before it. An import never replaces
  newer data.
- The client asks for the data at boot when the number differs from the one it has saved. With number 0 it uses the
  data in the game.
- The client loads the announcement pictures from their URLs. During import, `diana-read` downloads any missing
  `annaunce_image` files locally into `titles/idac/img/pictures/` and uploads them to `<cdn.paths.idac>/pictures/`.
  When serving `boot/gettimereleasedata`, Diana rewrites every `annaunce_image[].url` to
  `<cdn.public_url>/idac/assets/pictures/<file>` (or `server.announce_url` from `idac.yaml` if set), and clears Sega
  URLs if neither is configured so cabinets never request assets from Sega's servers.

## Names and pictures for the website

With `--version 5`, the same import reads the game's paks (`GameProject-WindowsNoEditor.pak` and its update
`GameProject-WindowsNoEditor_0_P.pak`) into tables for Cozynet, and writes the pictures to
`titles/idac/img/<folder>/<imagePath>` as WebP: 5,440 files, 386 MB for 3.41. ARTEMiS has no static tables for this
game, so they follow the naming of the other tables Cozynet added: `cozynet_static_<game>_<thing>`. Tables that come
from ARTEMiS keep its names (`chuni_static_music`). The rows' `version` is the one given with `--version`.

| Table `cozynet_static_idac_` | Id | Saved as |
| --- | --- | --- |
| `car` | `carId` | the low 16 bits of `style_car_id` (`style_car_id & 65535`); the high bits are the tuning style, 0 to 2 |
| `car_color` | `carId`, `colorNumber` | `idac_user_car.color` |
| `car_part` | `carId`, `partId` | the parts in `idac_user_car`; `isSet` for `parts_set_equip_list` |
| `course` | `courseId` | `course_id`: course * 4 + direction * 2. Day and night are not part of it |
| `avatar` | `category`, `itemId` | the columns of `idac_profile_avatar`; `category` is the column's name |
| `title` | `titleId` | `idac_profile.mytitle_id` |
| `music` | `musicId`, `rewardId` | `musicId` is the time release data's `music_id`; `bgm_id`, see below |
| `chapter`, `episode` | `chapterId`, `episodeId` | `chapter` and `episode` in `idac_user_story*` |
| `item` | `category`, `itemId` | everything else, see below |

The picture folders are `car`, `course`, `avatar`, `title`, `music`, `chapter` and the categories of `item`:

| `category` | Saved as |
| --- | --- |
| `papercup`, `tachometer`, `aura`, `aura_color`, `start_menu_bg`, `keyholder` | `idac_profile.<category>_id` and the lists in `idac_profile_stock` |
| `dx_color`, `under_neon` | `idac_profile_stock.<category>_list` |
| `stamp` | `idac_profile.stamp_key_assign_0` to `_3`, `stamp_list` |
| `story_rank`, `time_trial_rank`, `online_battle_rank`, `store_battle_rank`, `theory_rank`, `grade` | the same columns of `idac_profile_rank`; `minValue` is the experience a level starts at |
| `pride_group` | `idac_profile_rank.pride_group_id`, only pictures |
| `eval` | `eval_id` of time trials and challenges |
| `skill_level` | the level of a course's `skill_level_exp`, which starts at `minValue` |
| `course_reputation` | the level of `idac_user_theory_course.run_count`, which starts at `minValue` |
| `partner`, `fellowship_lv` | `partner_id` and `fellowship_lv` in `idac_user_theory_partner` |
| `reward_category` | `idac_user_ticket.ticket_id` |
| `store_battle_policy` | `idac_profile_config.store_battle_policy` |
| `team_sticker`, `league_rank` | `sticker_id` and `league_rank_id` in `idac_team` |
| `part_category`, `parts_maker` | `categoryId` and `makerId` of `car_part`; makers only have a picture, their logo |

- Every car, course, chapter, song and part in the 3.41 time release data has a name. Where the id 0 has no row
  (titles, team stickers, partners, pride groups), it means that nothing is chosen. The import fails when the game has
  something it can't name, for example a new course: add its number to `courseNumbers` in `gamedata.go`.
- `imagePath` is null where the game has no picture: rivals' cars, "nothing worn", the guest's rank.
- `aura_line_id` has no names. It is the strength of the aura, 0 to 10.
- Not checked against a played profile yet: whether `bgm_id` is the `musicId` or the `rewardId`. The table has both.
- The avatar pictures are the game's icons in the item's color. The team stickers are without the text the game
  writes on some of them.
- The update pak's index is encrypted, but not its files. `internal/unreal/walk.go` finds them without the index.
- The file names are hashed with `cdn.asset_hmac_key` in `core.yaml`, as in the other games. With `cdn.enable` the
  pictures are uploaded to `<cdn.paths.idac>/<folder>`; without it they stay in `titles/`.

## Rules that are Diana's own

The client shows what the server decides, so these are guesses and easy to change in `team.go`:

- League points of a play go to the member, to the team and to the team's tokens, one to one.
- Teams hold `team.max_members` players (10). Only the leader manages the team and sees its password.
- When the leader leaves, the member with the most points follows. An empty team is deleted.
- Bought stickers are sent as comma-separated ids.

## Not implemented

League seasons (promotion, rewards, past results), past round events, the number lottery's schedule, expansion
mode events and rankings, online matching (as in ARTEMiS), and a frontend page.
