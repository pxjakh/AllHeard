# AllHeard

**Swap an ingredient. Everyone hears what changed.**

When a small kitchen runs out of something and uses a substitute, the allergen sheet is suddenly wrong and so is what the servers tell guests. AllHeard shows which dishes just changed, gives servers the words to say, and has each one read the change back before it counts as heard.

Built by Palash Jakhotia for independent restaurants and cafes. Track: Community and Social Good.

## Try it

Live demo: https://pxjakh.github.io/AllHeard/

Run it locally with Node 20 or later. There is nothing to install.

```
make start     # http://127.0.0.1:4173
make check     # tests and syntax check
```

A sample restaurant is loaded for you. Press **Pesto ran out**, log the swap, then open **Floor** and read it back as Theo.

## How it works

1. **The kitchen logs the swap.** Pick what ran out and what is going in instead.
2. **AllHeard finds every dish that changed.** It tracks the nine major US allergens, and the exact nut, fish or shellfish. Walnut to cashew is flagged even though both are tree nuts.
3. **Each server reads it back.** Only the correct statement counts as heard. Someone who arrives mid-shift owes the same changes.

An ingredient whose label nobody has read is shown as "can't confirm", never as free of allergens. If a recipe or label is corrected later, everyone has to hear it again.

## What it does not do

It supports staff communication. It does not certify that a dish is suitable for anyone, and it does not track cross-contact. Data stays in one browser, so this version is meant for one shared tablet. Syncing separate phones is the next milestone.

## Under the hood

Plain JavaScript modules, HTML and CSS. No framework, build step, account, API key or tracking. It works offline after the first visit. See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the rules and [docs/EVIDENCE.md](docs/EVIDENCE.md) for sources and what is still unknown.

To host it, serve the repository root as static files. `vercel.json` and `netlify.toml` are included.

## Submission files

- [One-page business brief](submission/business_brief.pdf) (`make brief` rebuilds it)
- [Demo video](demo/demo.mp4), 2:22, with [subtitles](demo/demo.srt) (`make video` rebuilds both)
- [Screenshots](submission/screenshots)

`make e2e` runs the browser tests. The brief, video and browser tests need Playwright and Chrome; the app does not.

## License

Code: MIT, Palash Jakhotia. Typeface: [Archivo](https://github.com/Omnibus-Type/Archivo), SIL Open Font License (`fonts/OFL.txt`).
