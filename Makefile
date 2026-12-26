# Diana monorepo: backend/ (Go game server) and frontend/ (Cozynet web UI and API).
# Each half also works on its own: make -C backend ..., cd frontend && pnpm ...
#
# Releases are built and shipped automatically by GitHub Actions (.github/workflows/ci.yml)
# on every push to main (trunk-based development). The rollback/status targets here start
# that workflow with gh for operational recovery and inspection.

TARGET ?= both

# Several targets prompt or must run in order; never run recipes in parallel,
# even with make -j (or an alias like make='make -j16').
.NOTPARALLEL:

.PHONY: all install build build-backend build-frontend test check check-backend check-frontend \
	rollback status watch setup setup-server setup-ci setup-https-title clean

all: build

install:
	cd frontend && pnpm install --frozen-lockfile

build: build-backend build-frontend

build-backend:
	$(MAKE) -C backend build

build-frontend:
	cd frontend && pnpm run build

# Set DIANA_TEST_PG to a test database to run the backend's DB tests (see backend/Makefile).
test:
	$(MAKE) -C backend test

check: check-backend check-frontend

check-backend:
	cd backend && test -z "$$(gofmt -l .)" || { gofmt -l .; exit 1; }
	$(MAKE) -C backend vet test

# The SQL check needs DATABASE_URL pointing at a database migrated with backend's schema.
check-frontend:
	cd frontend && pnpm run typecheck
	@if [ -n "$$DATABASE_URL" ]; then cd frontend && pnpm run check:sql; \
	else echo "DATABASE_URL not set; skipping the SQL check"; fi

# Deploys happen automatically on push to main.
# make rollback | status [TARGET=both|backend|frontend]
# make watch [RUN=<id>] watches the latest (or given) CI run with a live progress bar.
rollback status:
	python3 scripts/watch-ci.py --dispatch --ref main --target $(TARGET) --action $@

watch:
	python3 scripts/watch-ci.py $(RUN)

# One-time setup (and again whenever a release helper changes).
# Runs the two steps one after the other: both prompt on the terminal.
setup:
	scripts/setup-server.sh
	scripts/setup-ci.sh
	git config core.hooksPath .githooks

setup-server:
	scripts/setup-server.sh

setup-ci:
	scripts/setup-ci.sh

setup-https-title:
	scripts/setup-https-title.sh

clean:
	$(MAKE) -C backend clean
	rm -rf frontend/build frontend/dist
