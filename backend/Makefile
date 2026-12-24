# Diana: ARTEMiS ported to Go/Postgres
GO      ?= go
BIN     ?= bin
CONFIG  ?= config
# Set to a test database (it may be empty; the tests migrate it) to run the
# DB-backed tests, e.g.
# DIANA_TEST_PG="host=127.0.0.1 port=5432 user=postgres dbname=diana_test sslmode=disable"
DIANA_TEST_PG ?=

# nodynamic: the WebP encoder does not look for a libwebp on the system.
TAGS := nodynamic

CMDS := diana diana-read diana-db

.PHONY: all build vet fmt test migrate difftest clean

all: build

build:
	@mkdir -p $(BIN)
	$(foreach c,$(CMDS),$(GO) build -trimpath -tags $(TAGS) -ldflags "-s -w" -o $(BIN)/$(c) ./cmd/$(c) &&) true
	$(GO) build -tags $(TAGS) -o $(BIN)/difftest ./tools/difftest

vet:
	$(GO) vet -tags $(TAGS) ./...

fmt:
	gofmt -l -w cmd internal tools

test:
	DIANA_TEST_PG="$(DIANA_TEST_PG)" $(GO) test -tags $(TAGS) -count=1 -p 1 ./...

migrate: build
	$(BIN)/diana-db -c $(CONFIG) migrate

# Compares a Python ARTEMiS (MariaDB) and this server (Postgres) on the
# scenarios in tools/difftest/scenarios; see tools/difftest/README.md.
difftest: build
	$(BIN)/difftest $(DIFFTEST_ARGS) tools/difftest/scenarios/*.json

clean:
	rm -rf $(BIN)
