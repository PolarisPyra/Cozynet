package ongeki

import (
	"context"

	"github.com/PolarisPyra/Cozynet/backend/internal/config"
	"github.com/PolarisPyra/Cozynet/backend/internal/jsonx"
	"github.com/PolarisPyra/Cozynet/backend/internal/logging"
)

// OngekiBrightMemory is brightmemory.py (a subclass of OngekiBright).
type OngekiBrightMemory struct{ *OngekiBright }

// NewOngekiBrightMemory is OngekiBrightMemory(core_cfg, game_cfg).
func NewOngekiBrightMemory(core *config.Core, gameCfg *Config, data *Data, logger *logging.Logger) *OngekiBrightMemory {
	v := &OngekiBrightMemory{NewOngekiBright(core, gameCfg, data, logger)}
	v.Version = VerOngekiBrightMemory
	v.self = v
	return v
}

// HandleGetGameSettingApiRequest is handle_get_game_setting_api_request.
func (v *OngekiBrightMemory) HandleGetGameSettingApiRequest(ctx context.Context, data *jsonx.Obj) any {
	ret, gs := gameSetting(v.OngekiBright.HandleGetGameSettingApiRequest(ctx, data))
	setDataVersion(gs, "1.45.00")
	gs.Set("maxCountCharacter", 50)
	gs.Set("maxCountCard", 300)
	gs.Set("maxCountItem", 300)
	gs.Set("maxCountMusic", 50)
	gs.Set("maxCountMusicItem", 300)
	gs.Set("maxCountRivalMusic", 300)
	return ret
}

// defaultMemoryChapters are the chapters get_user_memory_chapter returns
// for a user without any.
var defaultMemoryChapters = []int{70001, 70002, 70003, 70004, 70005, 70099}

// HandleGetUserMemoryChapterApiRequest is handle_get_user_memory_chapter_api_request.
func (v *OngekiBrightMemory) HandleGetUserMemoryChapterApiRequest(ctx context.Context, data *jsonx.Obj) any {
	raw, uid := userID(data)
	memories := v.Data.Item.GetMemorychapters(ctx, uid)
	if len(memories) == 0 {
		list := []any{}
		for _, id := range defaultMemoryChapters {
			list = append(list, jsonx.O(
				"gaugeId", 0,
				"isClear", false,
				"gaugeNum", 0,
				"chapterId", id,
				"jewelCount", 0,
				"isBossWatched", false,
				"isStoryWatched", false,
				"isDialogWatched", false,
				"isEndingWatched", false,
				"lastPlayMusicId", 0,
				"lastPlayMusicLevel", 0,
				"lastPlayMusicCategory", 0,
			))
		}
		return jsonx.O("userId", mustGet(data, "userId"), "length", 6, "userMemoryChapterList", list)
	}
	list := rowList(memories, "id", "user")
	return jsonx.O("userId", raw, "length", len(list), "userMemoryChapterList", list)
}

// HandleGetGameMusicReleaseStateApiRequest is handle_get_game_music_release_state_api_request.
func (v *OngekiBrightMemory) HandleGetGameMusicReleaseStateApiRequest(ctx context.Context, data *jsonx.Obj) any {
	return jsonx.O("techScore", 0, "cardNum", 0)
}
