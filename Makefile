.PHONY: start test check

SOURCES := $(shell find src scripts tests -name '*.js' -o -name '*.mjs') sw.js

# Serve the app at http://127.0.0.1:4173 (set PORT to change it)
start:
	node scripts/serve.mjs

test:
	node --test tests/*.test.mjs

# Tests, then a syntax check of every source file
check: test
	@for f in $(SOURCES); do node --check "$$f" || exit 1; done
	@echo "Syntax check passed: $(words $(SOURCES)) files"
