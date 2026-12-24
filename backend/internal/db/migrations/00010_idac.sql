-- Initial D THE ARCADE (game code SDGT): the ARTEMiS titles/idac/schema tables,
-- plus the columns and tables the 3.x versions need (teams, expansion mode,
-- driver debut, support missions, number lottery, imported static data).
-- +goose Up
CREATE TABLE idac_profile (
	"id" SERIAL NOT NULL,
	"user" INTEGER,
	"version" INTEGER NOT NULL,
	"username" VARCHAR(32),
	"country" INTEGER,
	"store" INTEGER,
	"team_id" INTEGER DEFAULT 0,
	"total_play" INTEGER DEFAULT 0,
	"daily_play" INTEGER DEFAULT 0,
	"day_play" INTEGER DEFAULT 0,
	"mileage" INTEGER DEFAULT 0,
	"asset_version" INTEGER DEFAULT 1,
	"last_play_date" TIMESTAMP WITHOUT TIME ZONE DEFAULT now(),
	"mytitle_id" INTEGER DEFAULT 0,
	"mytitle_efffect_id" INTEGER DEFAULT 0,
	"sticker_id" INTEGER DEFAULT 0,
	"sticker_effect_id" INTEGER DEFAULT 0,
	"papercup_id" INTEGER DEFAULT 0,
	"tachometer_id" INTEGER DEFAULT 0,
	"aura_id" INTEGER DEFAULT 0,
	"aura_color_id" INTEGER DEFAULT 0,
	"aura_line_id" INTEGER DEFAULT 0,
	"bgm_id" INTEGER DEFAULT 0,
	"keyholder_id" INTEGER DEFAULT 0,
	"start_menu_bg_id" INTEGER DEFAULT 0,
	"use_car_id" INTEGER DEFAULT 1,
	"use_style_car_id" INTEGER DEFAULT 1,
	"bothwin_count" INTEGER DEFAULT 0,
	"bothwin_score" INTEGER DEFAULT 0,
	"subcard_count" INTEGER DEFAULT 0,
	"vs_history" INTEGER DEFAULT 0,
	"stamp_key_assign_0" INTEGER,
	"stamp_key_assign_1" INTEGER,
	"stamp_key_assign_2" INTEGER,
	"stamp_key_assign_3" INTEGER,
	"name_change_category" INTEGER DEFAULT 0,
	"factory_disp" INTEGER DEFAULT 0,
	"create_date" TIMESTAMP WITHOUT TIME ZONE DEFAULT now(),
	"cash" INTEGER DEFAULT 0,
	"dressup_point" INTEGER DEFAULT 0,
	"avatar_point" INTEGER DEFAULT 0,
	"total_cash" INTEGER DEFAULT 0,
	PRIMARY KEY (id),
	CONSTRAINT idac_profile_uk UNIQUE ("user", "version"),
	FOREIGN KEY ("user") REFERENCES aime_user (id) ON DELETE cascade ON UPDATE cascade
);

CREATE TABLE idac_profile_config (
	"id" SERIAL NOT NULL,
	"user" INTEGER,
	"config_id" INTEGER,
	"steering_intensity" INTEGER,
	"transmission_type" INTEGER,
	"default_viewpoint" INTEGER,
	"favorite_bgm" INTEGER,
	"bgm_volume" INTEGER,
	"se_volume" INTEGER,
	"master_volume" INTEGER,
	"store_battle_policy" INTEGER,
	"battle_onomatope_display" INTEGER,
	"cornering_guide" INTEGER,
	"minimap" INTEGER,
	"line_guide" INTEGER,
	"ghost" INTEGER,
	"race_exit" INTEGER,
	"result_skip" INTEGER,
	"stamp_select_skip" INTEGER,
	"favorite_bgm_list" TEXT DEFAULT '',
	"break_flag" INTEGER DEFAULT 0,
	"visible_my_stats" INTEGER DEFAULT 0,
	"visible_rival_stats" INTEGER DEFAULT 0,
	PRIMARY KEY (id),
	CONSTRAINT idac_profile_config_uk UNIQUE ("user"),
	FOREIGN KEY ("user") REFERENCES aime_user (id) ON DELETE cascade ON UPDATE cascade
);

CREATE TABLE idac_profile_avatar (
	"id" SERIAL NOT NULL,
	"user" INTEGER,
	"sex" INTEGER,
	"face" INTEGER,
	"eye" INTEGER,
	"mouth" INTEGER,
	"hair" INTEGER,
	"glasses" INTEGER,
	"face_accessory" INTEGER,
	"body" INTEGER,
	"body_accessory" INTEGER,
	"behind" INTEGER,
	"bg" INTEGER,
	"effect" INTEGER,
	"special" INTEGER,
	PRIMARY KEY (id),
	CONSTRAINT idac_profile_avatar_uk UNIQUE ("user"),
	FOREIGN KEY ("user") REFERENCES aime_user (id) ON DELETE cascade ON UPDATE cascade
);

CREATE TABLE idac_profile_rank (
	"id" SERIAL NOT NULL,
	"user" INTEGER,
	"version" INTEGER NOT NULL,
	"story_rank_exp" INTEGER DEFAULT 0,
	"story_rank" INTEGER DEFAULT 1,
	"time_trial_rank_exp" INTEGER DEFAULT 0,
	"time_trial_rank" INTEGER DEFAULT 1,
	"online_battle_rank_exp" INTEGER DEFAULT 0,
	"online_battle_rank" INTEGER DEFAULT 1,
	"store_battle_rank_exp" INTEGER DEFAULT 0,
	"store_battle_rank" INTEGER DEFAULT 1,
	"theory_exp" INTEGER DEFAULT 0,
	"theory_rank" INTEGER DEFAULT 1,
	"pride_group_id" INTEGER DEFAULT 0,
	"pride_point" INTEGER DEFAULT 0,
	"grade_exp" INTEGER DEFAULT 0,
	"grade" INTEGER DEFAULT 1,
	"grade_reward_dist" INTEGER DEFAULT 0,
	"story_rank_reward_dist" INTEGER DEFAULT 0,
	"time_trial_rank_reward_dist" INTEGER DEFAULT 0,
	"online_battle_rank_reward_dist" INTEGER DEFAULT 0,
	"store_battle_rank_reward_dist" INTEGER DEFAULT 0,
	"theory_rank_reward_dist" INTEGER DEFAULT 0,
	"max_attained_online_battle_rank" INTEGER DEFAULT 1,
	"max_attained_pride_point" INTEGER DEFAULT 0,
	"is_last_max" INTEGER DEFAULT 0,
	"rankup_chance_num" INTEGER DEFAULT 0,
	PRIMARY KEY (id),
	CONSTRAINT idac_profile_rank_uk UNIQUE ("user", "version"),
	FOREIGN KEY ("user") REFERENCES aime_user (id) ON DELETE cascade ON UPDATE cascade
);

CREATE TABLE idac_profile_stock (
	"id" SERIAL NOT NULL,
	"user" INTEGER,
	"version" INTEGER NOT NULL,
	"mytitle_list" TEXT DEFAULT '',
	"mytitle_new_list" TEXT DEFAULT '',
	"avatar_face_list" TEXT DEFAULT '',
	"avatar_face_new_list" TEXT DEFAULT '',
	"avatar_eye_list" TEXT DEFAULT '',
	"avatar_eye_new_list" TEXT DEFAULT '',
	"avatar_hair_list" TEXT DEFAULT '',
	"avatar_hair_new_list" TEXT DEFAULT '',
	"avatar_body_list" TEXT DEFAULT '',
	"avatar_body_new_list" TEXT DEFAULT '',
	"avatar_mouth_list" TEXT DEFAULT '',
	"avatar_mouth_new_list" TEXT DEFAULT '',
	"avatar_glasses_list" TEXT DEFAULT '',
	"avatar_glasses_new_list" TEXT DEFAULT '',
	"avatar_face_accessory_list" TEXT DEFAULT '',
	"avatar_face_accessory_new_list" TEXT DEFAULT '',
	"avatar_body_accessory_list" TEXT DEFAULT '',
	"avatar_body_accessory_new_list" TEXT DEFAULT '',
	"avatar_behind_list" TEXT DEFAULT '',
	"avatar_behind_new_list" TEXT DEFAULT '',
	"avatar_bg_list" TEXT DEFAULT '',
	"avatar_bg_new_list" TEXT DEFAULT '',
	"avatar_effect_list" TEXT DEFAULT '',
	"avatar_effect_new_list" TEXT DEFAULT '',
	"avatar_special_list" TEXT DEFAULT '',
	"avatar_special_new_list" TEXT DEFAULT '',
	"stamp_list" TEXT DEFAULT '',
	"stamp_new_list" TEXT DEFAULT '',
	"keyholder_list" TEXT DEFAULT '',
	"keyholder_new_list" TEXT DEFAULT '',
	"papercup_list" TEXT DEFAULT '',
	"papercup_new_list" TEXT DEFAULT '',
	"tachometer_list" TEXT DEFAULT '',
	"tachometer_new_list" TEXT DEFAULT '',
	"aura_list" TEXT DEFAULT '',
	"aura_new_list" TEXT DEFAULT '',
	"aura_color_list" TEXT DEFAULT '',
	"aura_color_new_list" TEXT DEFAULT '',
	"aura_line_list" TEXT DEFAULT '',
	"aura_line_new_list" TEXT DEFAULT '',
	"bgm_list" TEXT DEFAULT '',
	"bgm_new_list" TEXT DEFAULT '',
	"dx_color_list" TEXT DEFAULT '',
	"dx_color_new_list" TEXT DEFAULT '',
	"start_menu_bg_list" TEXT DEFAULT '',
	"start_menu_bg_new_list" TEXT DEFAULT '',
	"under_neon_list" TEXT DEFAULT '',
	PRIMARY KEY (id),
	CONSTRAINT idac_profile_stock_uk UNIQUE ("user", "version"),
	FOREIGN KEY ("user") REFERENCES aime_user (id) ON DELETE cascade ON UPDATE cascade
);

CREATE TABLE idac_profile_theory (
	"id" SERIAL NOT NULL,
	"user" INTEGER,
	"version" INTEGER NOT NULL,
	"play_count" INTEGER DEFAULT 0,
	"play_count_multi" INTEGER DEFAULT 0,
	"partner_id" INTEGER,
	"partner_progress" INTEGER,
	"partner_progress_score" INTEGER,
	"practice_start_rank" INTEGER DEFAULT 0,
	"general_flag" INTEGER DEFAULT 0,
	"vs_history" INTEGER DEFAULT 0,
	"vs_history_multi" INTEGER DEFAULT 0,
	"win_count" INTEGER DEFAULT 0,
	"win_count_multi" INTEGER DEFAULT 0,
	"rating" INTEGER DEFAULT 0,
	PRIMARY KEY (id),
	CONSTRAINT idac_profile_theory_uk UNIQUE ("user", "version"),
	FOREIGN KEY ("user") REFERENCES aime_user (id) ON DELETE cascade ON UPDATE cascade
);

CREATE TABLE idac_user_car (
	"id" SERIAL NOT NULL,
	"user" INTEGER,
	"version" INTEGER NOT NULL,
	"car_id" INTEGER,
	"style_car_id" INTEGER,
	"color" INTEGER,
	"bureau" INTEGER,
	"kana" INTEGER,
	"s_no" INTEGER,
	"l_no" INTEGER,
	"car_flag" INTEGER,
	"tune_point" INTEGER,
	"tune_level" INTEGER DEFAULT 1,
	"tune_parts" BIGINT,
	"infinity_tune" INTEGER DEFAULT 0,
	"online_vs_win" INTEGER DEFAULT 0,
	"pickup_seq" INTEGER DEFAULT 1,
	"purchase_seq" INTEGER DEFAULT 1,
	"color_stock_list" TEXT DEFAULT '',
	"color_stock_new_list" TEXT DEFAULT '',
	"parts_stock_list" TEXT DEFAULT '',
	"parts_stock_new_list" TEXT DEFAULT '',
	"parts_set_equip_list" TEXT DEFAULT '',
	"parts_list" JSON,
	"equip_parts_count" INTEGER DEFAULT 0,
	"total_car_parts_count" INTEGER DEFAULT 0,
	"use_count" INTEGER DEFAULT 0,
	"story_use_count" INTEGER DEFAULT 0,
	"timetrial_use_count" INTEGER DEFAULT 0,
	"vs_use_count" INTEGER DEFAULT 0,
	"net_vs_use_count" INTEGER DEFAULT 0,
	"theory_use_count" INTEGER DEFAULT 0,
	"car_mileage" INTEGER DEFAULT 0,
	PRIMARY KEY (id),
	CONSTRAINT idac_user_car_uk UNIQUE ("user", "version", "style_car_id"),
	FOREIGN KEY ("user") REFERENCES aime_user (id) ON DELETE cascade ON UPDATE cascade
);

CREATE TABLE idac_user_ticket (
	"id" SERIAL NOT NULL,
	"user" INTEGER,
	"ticket_id" INTEGER,
	"ticket_cnt" INTEGER,
	PRIMARY KEY (id),
	CONSTRAINT idac_user_ticket_uk UNIQUE ("user", "ticket_id"),
	FOREIGN KEY ("user") REFERENCES aime_user (id) ON DELETE cascade ON UPDATE cascade
);

CREATE TABLE idac_user_story (
	"id" SERIAL NOT NULL,
	"user" INTEGER,
	"story_type" INTEGER,
	"chapter" INTEGER,
	"loop_count" INTEGER DEFAULT 1,
	PRIMARY KEY (id),
	CONSTRAINT idac_user_story_uk UNIQUE ("user", "chapter"),
	FOREIGN KEY ("user") REFERENCES aime_user (id) ON DELETE cascade ON UPDATE cascade
);

CREATE TABLE idac_user_story_episode (
	"id" SERIAL NOT NULL,
	"user" INTEGER,
	"chapter" INTEGER,
	"episode" INTEGER,
	"play_status" INTEGER,
	PRIMARY KEY (id),
	CONSTRAINT idac_user_story_episode_uk UNIQUE ("user", "chapter", "episode"),
	FOREIGN KEY ("user") REFERENCES aime_user (id) ON DELETE cascade ON UPDATE cascade
);

CREATE TABLE idac_user_story_episode_difficulty (
	"id" SERIAL NOT NULL,
	"user" INTEGER,
	"episode" INTEGER,
	"difficulty" INTEGER,
	"play_count" INTEGER,
	"clear_count" INTEGER,
	"play_status" INTEGER,
	"play_score" INTEGER,
	PRIMARY KEY (id),
	CONSTRAINT idac_user_story_episode_difficulty_uk UNIQUE ("user", "episode", "difficulty"),
	FOREIGN KEY ("user") REFERENCES aime_user (id) ON DELETE cascade ON UPDATE cascade
);

CREATE TABLE idac_user_course (
	"id" SERIAL NOT NULL,
	"user" INTEGER,
	"course_id" INTEGER,
	"run_counts" INTEGER DEFAULT 1,
	"skill_level_exp" INTEGER DEFAULT 0,
	PRIMARY KEY (id),
	CONSTRAINT idac_user_course_uk UNIQUE ("user", "course_id"),
	FOREIGN KEY ("user") REFERENCES aime_user (id) ON DELETE cascade ON UPDATE cascade
);

CREATE TABLE idac_user_time_trial (
	"id" SERIAL NOT NULL,
	"user" INTEGER,
	"version" INTEGER NOT NULL,
	"style_car_id" INTEGER,
	"course_id" INTEGER,
	"eval_id" INTEGER DEFAULT 0,
	"goal_time" INTEGER,
	"section_time_1" INTEGER,
	"section_time_2" INTEGER,
	"section_time_3" INTEGER,
	"section_time_4" INTEGER,
	"mission" INTEGER,
	"play_dt" TIMESTAMP WITHOUT TIME ZONE DEFAULT now(),
	PRIMARY KEY (id),
	CONSTRAINT idac_user_time_trial_uk UNIQUE ("user", "version", "course_id", "style_car_id"),
	FOREIGN KEY ("user") REFERENCES aime_user (id) ON DELETE cascade ON UPDATE cascade
);

CREATE TABLE idac_user_challenge (
	"id" SERIAL NOT NULL,
	"user" INTEGER,
	"vs_type" INTEGER,
	"play_difficulty" INTEGER,
	"cleared_difficulty" INTEGER,
	"story_type" INTEGER,
	"play_count" INTEGER DEFAULT 1,
	"weak_difficulty" INTEGER DEFAULT 0,
	"eval_id" INTEGER,
	"advantage" INTEGER,
	"sec1_advantage_avg" INTEGER,
	"sec2_advantage_avg" INTEGER,
	"sec3_advantage_avg" INTEGER,
	"sec4_advantage_avg" INTEGER,
	"nearby_advantage_rate" INTEGER,
	"win_flag" INTEGER,
	"result" INTEGER,
	"record" INTEGER,
	"course_id" INTEGER,
	"last_play_course_id" INTEGER,
	"style_car_id" INTEGER,
	"course_day" INTEGER,
	PRIMARY KEY (id),
	CONSTRAINT idac_user_challenge_uk UNIQUE ("user", "vs_type", "play_difficulty"),
	FOREIGN KEY ("user") REFERENCES aime_user (id) ON DELETE cascade ON UPDATE cascade
);

CREATE TABLE idac_user_theory_course (
	"id" SERIAL NOT NULL,
	"user" INTEGER,
	"course_id" INTEGER,
	"max_victory_grade" INTEGER DEFAULT 0,
	"run_count" INTEGER DEFAULT 1,
	"powerhouse_lv" INTEGER,
	"powerhouse_exp" INTEGER,
	"played_powerhouse_lv" INTEGER,
	"update_dt" TIMESTAMP WITHOUT TIME ZONE DEFAULT now(),
	PRIMARY KEY (id),
	CONSTRAINT idac_user_theory_course_uk UNIQUE ("user", "course_id"),
	FOREIGN KEY ("user") REFERENCES aime_user (id) ON DELETE cascade ON UPDATE cascade
);

CREATE TABLE idac_user_theory_partner (
	"id" SERIAL NOT NULL,
	"user" INTEGER,
	"partner_id" INTEGER,
	"fellowship_lv" INTEGER,
	"fellowship_exp" INTEGER,
	PRIMARY KEY (id),
	CONSTRAINT idac_user_theory_partner_uk UNIQUE ("user", "partner_id"),
	FOREIGN KEY ("user") REFERENCES aime_user (id) ON DELETE cascade ON UPDATE cascade
);

CREATE TABLE idac_user_theory_running (
	"id" SERIAL NOT NULL,
	"user" INTEGER,
	"course_id" INTEGER,
	"attack" INTEGER,
	"defense" INTEGER,
	"safety" INTEGER,
	"runaway" INTEGER,
	"trick_flag" INTEGER,
	PRIMARY KEY (id),
	CONSTRAINT idac_user_theory_running_uk UNIQUE ("user", "course_id"),
	FOREIGN KEY ("user") REFERENCES aime_user (id) ON DELETE cascade ON UPDATE cascade
);

CREATE TABLE idac_user_vs_info (
	"id" SERIAL NOT NULL,
	"user" INTEGER,
	"group_key" VARCHAR(64),
	"win_flg" INTEGER,
	"style_car_id" INTEGER,
	"course_id" INTEGER,
	"course_day" INTEGER,
	"players_num" INTEGER,
	"winning" INTEGER,
	"advantage_1" INTEGER,
	"advantage_2" INTEGER,
	"advantage_3" INTEGER,
	"advantage_4" INTEGER,
	"select_course_id" INTEGER,
	"select_course_day" INTEGER,
	"select_course_random" INTEGER,
	"matching_success_sec" INTEGER,
	"boost_flag" INTEGER,
	"vs_history" INTEGER,
	"break_count" INTEGER,
	"break_penalty_flag" INTEGER,
	"battle_mode" INTEGER DEFAULT 0,
	"course_select_priority" INTEGER DEFAULT 0,
	"packet_loss" INTEGER DEFAULT 0,
	PRIMARY KEY (id),
	CONSTRAINT idac_user_vs_info_uk UNIQUE ("user", "group_key"),
	FOREIGN KEY ("user") REFERENCES aime_user (id) ON DELETE cascade ON UPDATE cascade
);

CREATE TABLE idac_user_stamp (
	"id" SERIAL NOT NULL,
	"user" INTEGER NOT NULL,
	"m_stamp_event_id" INTEGER,
	"select_flag" INTEGER,
	"stamp_masu" INTEGER,
	"daily_bonus" INTEGER,
	"weekly_bonus" INTEGER,
	"weekday_bonus" INTEGER,
	"weekend_bonus" INTEGER,
	"total_bonus" INTEGER,
	"day_total_bonus" INTEGER,
	"store_battle_bonus" INTEGER,
	"story_bonus" INTEGER,
	"online_battle_bonus" INTEGER,
	"timetrial_bonus" INTEGER,
	"fasteststreetlegaltheory_bonus" INTEGER,
	"collaboration_bonus" INTEGER,
	"add_bonus_daily_flag_1" INTEGER,
	"add_bonus_daily_flag_2" INTEGER,
	"add_bonus_daily_flag_3" INTEGER,
	"create_date_daily" TIMESTAMP WITHOUT TIME ZONE DEFAULT now(),
	"create_date_weekly" TIMESTAMP WITHOUT TIME ZONE DEFAULT now(),
	PRIMARY KEY (id),
	CONSTRAINT idac_user_stamp_uk UNIQUE ("user", "m_stamp_event_id"),
	FOREIGN KEY ("user") REFERENCES aime_user (id) ON DELETE cascade ON UPDATE cascade
);

CREATE TABLE idac_user_timetrial_event (
	"id" SERIAL NOT NULL,
	"user" INTEGER NOT NULL,
	"timetrial_event_id" INTEGER,
	"point" INTEGER,
	PRIMARY KEY (id),
	CONSTRAINT idac_user_timetrial_event_uk UNIQUE ("user", "timetrial_event_id"),
	FOREIGN KEY ("user") REFERENCES aime_user (id) ON DELETE cascade ON UPDATE cascade
);

-- Play counters, shown tips and the special mode hint (3.x).
CREATE TABLE idac_profile_tips (
	"id" SERIAL NOT NULL,
	"user" INTEGER NOT NULL,
	"version" INTEGER NOT NULL,
	"tips_list" TEXT DEFAULT '',
	"timetrial_play_count" INTEGER DEFAULT 0,
	"story_play_count" INTEGER DEFAULT 0,
	"store_battle_play_count" INTEGER DEFAULT 0,
	"online_battle_play_count" INTEGER DEFAULT 0,
	"special_play_count" INTEGER DEFAULT 0,
	"challenge_play_count" INTEGER DEFAULT 0,
	"theory_play_count" INTEGER DEFAULT 0,
	"expansion_play_count" INTEGER DEFAULT 0,
	"last_team_join_dt" BIGINT DEFAULT 0,
	"hint_story_type" INTEGER DEFAULT 0,
	"hint_display_flag" INTEGER DEFAULT 0,
	PRIMARY KEY (id),
	CONSTRAINT idac_profile_tips_uk UNIQUE ("user", "version"),
	FOREIGN KEY ("user") REFERENCES aime_user (id) ON DELETE cascade ON UPDATE cascade
);

CREATE TABLE idac_user_driver_debut (
	"id" SERIAL NOT NULL,
	"user" INTEGER NOT NULL,
	"version" INTEGER NOT NULL,
	"play_count" INTEGER DEFAULT 0,
	"daily_play" INTEGER DEFAULT 0,
	"last_play_dt" BIGINT DEFAULT 0,
	"use_start_date" BIGINT DEFAULT 0,
	"use_end_date" BIGINT DEFAULT 0,
	"use_dt" BIGINT DEFAULT 0,
	"ticket_cnt" INTEGER DEFAULT 0,
	"ticket_get_bit" INTEGER DEFAULT 0,
	PRIMARY KEY (id),
	CONSTRAINT idac_user_driver_debut_uk UNIQUE ("user", "version"),
	FOREIGN KEY ("user") REFERENCES aime_user (id) ON DELETE cascade ON UPDATE cascade
);

CREATE TABLE idac_user_support_mission (
	"id" SERIAL NOT NULL,
	"user" INTEGER NOT NULL,
	"version" INTEGER NOT NULL,
	"mission_no" INTEGER NOT NULL,
	"generic_num" INTEGER DEFAULT 0,
	"success_count" INTEGER DEFAULT 0,
	"get_status" INTEGER DEFAULT 0,
	PRIMARY KEY (id),
	CONSTRAINT idac_user_support_mission_uk UNIQUE ("user", "version", "mission_no"),
	FOREIGN KEY ("user") REFERENCES aime_user (id) ON DELETE cascade ON UPDATE cascade
);

-- Expansion mode progress, one row per map position.
CREATE TABLE idac_user_expansion_map (
	"id" SERIAL NOT NULL,
	"user" INTEGER NOT NULL,
	"version" INTEGER NOT NULL,
	"content_id" INTEGER NOT NULL,
	"map_id" INTEGER NOT NULL,
	"position_id" INTEGER NOT NULL,
	"clear_flag" INTEGER DEFAULT 0,
	"play_count" INTEGER DEFAULT 0,
	"clear_count" INTEGER DEFAULT 0,
	"advantage" INTEGER DEFAULT 0,
	"update_dt" BIGINT DEFAULT 0,
	PRIMARY KEY (id),
	CONSTRAINT idac_user_expansion_map_uk UNIQUE ("user", "version", "content_id", "map_id", "position_id"),
	FOREIGN KEY ("user") REFERENCES aime_user (id) ON DELETE cascade ON UPDATE cascade
);

CREATE TABLE idac_user_expansion_content (
	"id" SERIAL NOT NULL,
	"user" INTEGER NOT NULL,
	"version" INTEGER NOT NULL,
	"content_id" INTEGER NOT NULL,
	"general_flag" INTEGER DEFAULT 0,
	"param_1" INTEGER DEFAULT 0,
	"param_2" INTEGER DEFAULT 0,
	"param_3" INTEGER DEFAULT 0,
	PRIMARY KEY (id),
	CONSTRAINT idac_user_expansion_content_uk UNIQUE ("user", "version", "content_id"),
	FOREIGN KEY ("user") REFERENCES aime_user (id) ON DELETE cascade ON UPDATE cascade
);

-- Number lottery: the win_number 0 row holds the draw count, the others are wins.
CREATE TABLE idac_user_number_lottery (
	"id" SERIAL NOT NULL,
	"user" INTEGER NOT NULL,
	"version" INTEGER NOT NULL,
	"m_number_lottery_schedule_no" INTEGER NOT NULL,
	"win_number" INTEGER NOT NULL,
	"lottery_count" INTEGER DEFAULT 0,
	PRIMARY KEY (id),
	CONSTRAINT idac_user_number_lottery_uk UNIQUE ("user", "version", "m_number_lottery_schedule_no", "win_number"),
	FOREIGN KEY ("user") REFERENCES aime_user (id) ON DELETE cascade ON UPDATE cascade
);

CREATE TABLE idac_team (
	"id" SERIAL NOT NULL,
	"version" INTEGER NOT NULL,
	"name" VARCHAR(64) NOT NULL,
	"password" VARCHAR(16) NOT NULL,
	"auto_invite_flag" INTEGER DEFAULT 0,
	"sticker_id" INTEGER DEFAULT 0,
	"league_rank_id" INTEGER DEFAULT 1,
	"team_point" INTEGER DEFAULT 0,
	"token" INTEGER DEFAULT 0,
	"country" INTEGER DEFAULT 0,
	"store" INTEGER DEFAULT 0,
	"create_date" TIMESTAMP WITHOUT TIME ZONE DEFAULT now(),
	PRIMARY KEY (id),
	CONSTRAINT idac_team_uk UNIQUE ("version", "password")
);

-- A player is in at most one team per version.
CREATE TABLE idac_team_member (
	"id" SERIAL NOT NULL,
	"user" INTEGER NOT NULL,
	"version" INTEGER NOT NULL,
	"team" INTEGER NOT NULL,
	"role" INTEGER DEFAULT 0,
	"point" INTEGER DEFAULT 0,
	"team_mileage" INTEGER DEFAULT 0,
	"daily_bonus" INTEGER DEFAULT 0,
	"weekly_bonus" INTEGER DEFAULT 0,
	"join_date" TIMESTAMP WITHOUT TIME ZONE DEFAULT now(),
	"bonus_date" TIMESTAMP WITHOUT TIME ZONE DEFAULT now(),
	PRIMARY KEY (id),
	CONSTRAINT idac_team_member_uk UNIQUE ("user", "version"),
	FOREIGN KEY ("user") REFERENCES aime_user (id) ON DELETE cascade ON UPDATE cascade,
	FOREIGN KEY ("team") REFERENCES idac_team (id) ON DELETE cascade ON UPDATE cascade
);

CREATE TABLE idac_team_item (
	"id" SERIAL NOT NULL,
	"team" INTEGER NOT NULL,
	"item_category_id" INTEGER NOT NULL,
	"item_id" INTEGER NOT NULL,
	PRIMARY KEY (id),
	CONSTRAINT idac_team_item_uk UNIQUE ("team", "item_category_id", "item_id"),
	FOREIGN KEY ("team") REFERENCES idac_team (id) ON DELETE cascade ON UPDATE cascade
);

CREATE TABLE idac_team_activity (
	"id" SERIAL NOT NULL,
	"team" INTEGER NOT NULL,
	"username" VARCHAR(32),
	"action_id" INTEGER NOT NULL,
	"create_date" TIMESTAMP WITHOUT TIME ZONE DEFAULT now(),
	PRIMARY KEY (id),
	FOREIGN KEY ("team") REFERENCES idac_team (id) ON DELETE cascade ON UPDATE cascade
);

-- Time release and gacha data read by diana-read, one row per kind and game version.
CREATE TABLE idac_static_data (
	"id" SERIAL NOT NULL,
	"kind" VARCHAR(32) NOT NULL,
	"version" INTEGER NOT NULL,
	"number" INTEGER NOT NULL,
	"data" JSON NOT NULL,
	PRIMARY KEY (id),
	CONSTRAINT idac_static_data_uk UNIQUE ("kind", "version")
);

CREATE INDEX idac_user_time_trial_course_idx ON idac_user_time_trial ("version", "course_id", "goal_time");
CREATE INDEX idac_user_car_version_idx ON idac_user_car ("version");
CREATE INDEX idac_team_member_team_idx ON idac_team_member ("team");
CREATE INDEX idac_team_activity_team_idx ON idac_team_activity ("team");

-- +goose Down
DROP TABLE IF EXISTS "idac_static_data" CASCADE;
DROP TABLE IF EXISTS "idac_team_activity" CASCADE;
DROP TABLE IF EXISTS "idac_team_item" CASCADE;
DROP TABLE IF EXISTS "idac_team_member" CASCADE;
DROP TABLE IF EXISTS "idac_team" CASCADE;
DROP TABLE IF EXISTS "idac_user_number_lottery" CASCADE;
DROP TABLE IF EXISTS "idac_user_expansion_content" CASCADE;
DROP TABLE IF EXISTS "idac_user_expansion_map" CASCADE;
DROP TABLE IF EXISTS "idac_user_support_mission" CASCADE;
DROP TABLE IF EXISTS "idac_user_driver_debut" CASCADE;
DROP TABLE IF EXISTS "idac_profile_tips" CASCADE;
DROP TABLE IF EXISTS "idac_user_timetrial_event" CASCADE;
DROP TABLE IF EXISTS "idac_user_stamp" CASCADE;
DROP TABLE IF EXISTS "idac_user_vs_info" CASCADE;
DROP TABLE IF EXISTS "idac_user_theory_running" CASCADE;
DROP TABLE IF EXISTS "idac_user_theory_partner" CASCADE;
DROP TABLE IF EXISTS "idac_user_theory_course" CASCADE;
DROP TABLE IF EXISTS "idac_user_challenge" CASCADE;
DROP TABLE IF EXISTS "idac_user_time_trial" CASCADE;
DROP TABLE IF EXISTS "idac_user_course" CASCADE;
DROP TABLE IF EXISTS "idac_user_story_episode_difficulty" CASCADE;
DROP TABLE IF EXISTS "idac_user_story_episode" CASCADE;
DROP TABLE IF EXISTS "idac_user_story" CASCADE;
DROP TABLE IF EXISTS "idac_user_ticket" CASCADE;
DROP TABLE IF EXISTS "idac_user_car" CASCADE;
DROP TABLE IF EXISTS "idac_profile_theory" CASCADE;
DROP TABLE IF EXISTS "idac_profile_stock" CASCADE;
DROP TABLE IF EXISTS "idac_profile_rank" CASCADE;
DROP TABLE IF EXISTS "idac_profile_avatar" CASCADE;
DROP TABLE IF EXISTS "idac_profile_config" CASCADE;
DROP TABLE IF EXISTS "idac_profile" CASCADE;
