package idac

import (
	"context"

	"github.com/PolarisPyra/Cozynet/backend/internal/jsonx"
)

// HandleFactoryAvatargacharesultRequest saves the won item and takes the tickets.
func (s *Season2) HandleFactoryAvatargacharesultRequest(ctx context.Context, data, headers *jsonx.Obj) any {
	uid := userID(headers)
	s.saveStock(ctx, uid, data.Obj("stock_obj"))
	s.data.UseTicket(ctx, uid, ticketAvatar, data.Int("use_ticket_cnt"))
	return jsonx.O("status_code", "0", "ticket_data", s.tickets(ctx, uid))
}

// savePickup stores the order of the favorite cars; cars that are off get 0.
func (s *Season2) savePickup(ctx context.Context, uid int64, data *jsonx.Obj) {
	for _, c := range data.Objs("pickup_on_car_ids") {
		s.data.SetPickup(ctx, uid, c.Int("style_car_id"), c.Int("pickup_seq"))
	}
	for _, c := range data.Objs("pickup_off_car_ids") {
		s.data.SetPickup(ctx, uid, c.Int("style_car_id"), 0)
	}
}

// HandleFactorySavefavoritecarRequest saves the favorite cars.
func (s *Season2) HandleFactorySavefavoritecarRequest(ctx context.Context, data, headers *jsonx.Obj) any {
	s.savePickup(ctx, userID(headers), data)
	return okReply()
}

// HandleFactoryUpdatemultiplecustomizeresultRequest saves several cars.
func (s *Season2) HandleFactoryUpdatemultiplecustomizeresultRequest(ctx context.Context, data, headers *jsonx.Obj) any {
	uid := userID(headers)
	s.data.PutAll(ctx, "idac_user_ticket", uid, data.Objs("ticket_data"))
	s.data.PutAll(ctx, "idac_user_car", uid, data.Objs("car_list"))
	return okReply()
}

// HandleFactoryUpdatecustomizeresultRequest saves one car.
func (s *Season2) HandleFactoryUpdatecustomizeresultRequest(ctx context.Context, data, headers *jsonx.Obj) any {
	uid := userID(headers)
	s.data.PutAll(ctx, "idac_user_ticket", uid, data.Objs("ticket_data"))
	s.data.Put(ctx, "idac_user_car", uid, data)
	return okReply()
}

// HandleFactoryGetcardataRequest sends the whole garage.
func (s *Season2) HandleFactoryGetcardataRequest(ctx context.Context, _, headers *jsonx.Obj) any {
	return jsonx.O("status_code", "0", "car_data", s.cars(s.data.Rows(ctx, "idac_user_car", userID(headers))))
}

// HandleFactoryRenamebeforeRequest is sent before a rename.
func (s *Season2) HandleFactoryRenamebeforeRequest(context.Context, *jsonx.Obj, *jsonx.Obj) any {
	return nil
}

// HandleFactoryBuycarresultRequest saves a new car.
func (s *Season2) HandleFactoryBuycarresultRequest(ctx context.Context, data, headers *jsonx.Obj) any {
	uid := userID(headers)
	s.data.UpdateProfile(ctx, uid, pick(data, "cash", "total_cash"))
	if data.Bool("use_ticket") {
		s.data.UseTicket(ctx, uid, ticketFullTune, 1)
		data.Set("tune_level", fullTuneLevel)
	}
	data.Set("pickup_seq", 0) // unless savePickup finds it among the favorites
	s.data.Put(ctx, "idac_user_car", uid, data)
	s.savePickup(ctx, uid, data)
	_, tuned := s.data.CarCounts(ctx, uid)
	return jsonx.O(
		"status_code", "0",
		"ticket_data", s.tickets(ctx, uid),
		"fulltune_count", tuned,
		"total_car_parts_count", 0,
		"car_layout_count", []any{},
		"car_style_count", []any{},
	)
}

// HandleFactoryRenameresultRequest saves the new name.
func (s *Season2) HandleFactoryRenameresultRequest(ctx context.Context, data, headers *jsonx.Obj) any {
	if str(data, "username") != "" {
		s.data.UpdateProfile(ctx, userID(headers), data)
	}
	return okReply()
}

// HandleFactoryUpdatecustomizeavatarRequest saves the avatar.
func (s *Season2) HandleFactoryUpdatecustomizeavatarRequest(ctx context.Context, data, headers *jsonx.Obj) any {
	uid := userID(headers)
	s.saveStock(ctx, uid, data.Obj("stock_obj"))
	s.saveAvatar(ctx, uid, data.Obj("avatar_obj"))
	return okReply()
}

// HandleFactoryUpdatecustomizeuserRequest saves the title, aura and other items.
func (s *Season2) HandleFactoryUpdatecustomizeuserRequest(ctx context.Context, data, headers *jsonx.Obj) any {
	uid := userID(headers)
	s.saveStock(ctx, uid, data.Obj("stock_obj"))
	s.data.UpdateProfile(ctx, uid, data)
	return okReply()
}
