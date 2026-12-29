.PHONY: start test check e2e brief video

SOURCES := $(shell find src scripts tests -name '*.js' -o -name '*.mjs') sw.js

# Serve the app at http://127.0.0.1:4173 (set PORT to change it)
start:
	node scripts/serve.mjs

test:
	node --test tests/*.test.mjs

# Browser tests. They need Playwright and Chrome, and skip themselves without it
e2e:
	@NODE_PATH="$$(npm root -g)" node tests/e2e.mjs

# Tests, then a syntax check of every source file
check: test
	@for f in $(SOURCES); do node --check "$$f" || exit 1; done
	@echo "Syntax check passed: $(words $(SOURCES)) files"

# Rebuild the one-page brief and the demo video
brief:
	@NODE_PATH="$$(npm root -g)" node scripts/brief.mjs

video:
	@NODE_PATH="$$(npm root -g)" node scripts/video/record.mjs
