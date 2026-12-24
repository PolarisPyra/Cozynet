# Initial D THE ARCADE (SDGT)

| Game version | Internal version | Handlers |
| --- | --- | --- |
| 1.00–1.39 | 0 | none, as in ARTEMiS |
| 1.40–1.70 | 1 | Season 2, the ARTEMiS port |
| 1.71–3.41 | 5 | Season 2 plus `season6.go` and `team.go`, in the format of 3.41 |

ARTEMiS has nothing after Season 2. The 3.41 request and reply layouts were read from the 3.41 client;
`internal/titles/idac/data/schema_v341.txt` lists them. Every reply goes through this schema: missing fields
are sent as zero, unknown ones are dropped. Versions between 1.71 and 3.40 get the same format, which may not
fit them.

**Only the boot has been run against the game** (3.41: configuration, time release data and bookkeeping). The rest
of the 3.x part is covered by tests that send requests in the client's layout.

## Setup

`scripts/install.sh` and `scripts/setup-game.sh` in the repo root do this for you (`docs/deployment.md`, quick setup).
By hand:

1. Copy `config/example/idac.yaml` and set `matching_host` to the address cabinets reach the server at.
2. Open UDP `port_echo1` and `port_echo2`. `server.listen_address` must not be 127.0.0.1.
3. Register the keychip with the country the game is set to. An export client gets no server address when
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
- The client loads the announcement pictures from their URLs, which are on Sega's server.

## Rules that are Diana's own

The client shows what the server decides, so these are guesses and easy to change in `team.go`:

- League points of a play go to the member, to the team and to the team's tokens, one to one.
- Teams hold `team.max_members` players (10). Only the leader manages the team and sees its password.
- When the leader leaves, the member with the most points follows. An empty team is deleted.
- Bought stickers are sent as comma-separated ids.

## Not implemented

League seasons (promotion, rewards, past results), past round events, the number lottery's schedule, expansion
mode events and rankings, online matching (as in ARTEMiS), and a frontend page.
