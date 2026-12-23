-- Security hardening indexes (exact 11-character keychip prefix lookup).
-- +goose Up
CREATE INDEX IF NOT EXISTS machine_serial_prefix11_idx ON machine (left(serial, 11));

-- +goose Down
DROP INDEX IF EXISTS machine_serial_prefix11_idx;
