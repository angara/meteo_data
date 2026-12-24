BIN := ../target/cli/meteo-cli
PREFIX ?= $(HOME)/.local

.PHONY: build install clean test
build:
	mkdir -p $(dir $(BIN))
	@set -e; commit=$$(git rev-parse --short HEAD); \
	status=$$(git status --porcelain -- .); \
	if [ -n "$$status" ]; then commit="$$commit-dirty"; fi; \
	bun compile --trim --no-compile-autoload-dotenv \
	  --define "BUILD_INFO:\"$$(date -u +%F) $$commit\"" src/main.ts --outfile $(BIN)

install: build
	install -Dm755 $(BIN) $(DESTDIR)$(PREFIX)/bin/meteo-cli

clean:
	rm -f $(BIN)

test: build
	bash test/run.sh
