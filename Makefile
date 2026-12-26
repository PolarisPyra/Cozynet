# Diana monorepo: backend/ (Go game server) and frontend/ (Cozynet web UI and API).
# Each half also works on its own: make -C backend ..., cd frontend && pnpm ...
#
# Releases are built and shipped automatically by GitHub Actions (.github/workflows/ci.yml)
# on every push to main (trunk-based development).

# Several targets prompt or must run in order; never run recipes in parallel,
# even with make -j (or an alias like make='make -j16').
.NOTPARALLEL:

.PHONY: all install build build-backend build-frontend test check check-backend check-frontend \
	deploy sync harden health doctor versions rollback service https logs clean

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

# Master deploy & ops CLI (interactive menu when run with no args, or pass ARGS=...).
deploy:
	scripts/deploy.sh $(ARGS)

sync:
	scripts/deploy.sh sync

harden:
	scripts/deploy.sh harden

health:
	scripts/deploy.sh health

doctor:
	scripts/deploy.sh health

versions:
	scripts/deploy.sh versions $(TARGET)

rollback:
	scripts/deploy.sh rollback $(TARGET)

service:
	scripts/deploy.sh service $(ACTION) $(SERVICE)

https:
	scripts/deploy.sh config https

logs:
	scripts/deploy.sh logs $(SERVICE)

clean:
	$(MAKE) -C backend clean
	rm -rf frontend/build frontend/dist
