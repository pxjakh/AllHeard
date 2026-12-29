# AllHeard

**Tagline:** Swap an ingredient. Everyone hears what changed.

**Track:** Community and Social Good

## The problem

When a small kitchen runs out of something and uses a substitute, the allergen sheet is wrong from that moment, and so is what servers tell guests.

In a US patient registry study, 53.9% of the restaurant reactions happened even though staff had been told about the allergy. The study doesn't say why. In a CDC study of six sites from 2014 to 2015, 25.3% of 277 restaurant managers said they had no ingredient lists or recipes for menu items. UK government guidance already tells food businesses to check ingredients and update allergen information when a substitution happens.

I found no source that measures how many reactions substitutions cause, so I don't claim a number.

## What it does

AllHeard is for owner-managers of independent restaurants and cafes with 1 to 5 locations. It shows which dishes a swap changed, gives servers words to say to guests, and has each server read the change back before it counts as heard.

## How it works

1. **The kitchen logs the swap.** Pick what ran out and what is going in.
2. **AllHeard finds every dish that changed.** It tracks the nine major US allergens and the exact nut, fish or shellfish. Walnut to cashew is flagged even though both are tree nuts.
3. **Each server reads it back.** They pick the correct statement from three. A wrong pick is logged and doesn't count.

Someone who arrives mid-shift owes the same changes. If nobody has read an ingredient's label, the dish shows "can't confirm". If a correction changes what a swap did, everyone has to confirm it again.

To try it, open the demo, press **Pesto ran out**, log the swap, then open **Floor** and read it back as Theo.

## How it was built

The allergen rules sit in one file of pure functions, separate from the interface and storage. That let me test the rules directly, including undone swaps, late arrivals and corrected labels. The app is a static site with no build step, account or API key. A service worker keeps it running offline after the first visit.

**Stack and tools:** JavaScript modules, HTML, CSS, a service worker, the Node test runner, Playwright, ffmpeg, and Python with NumPy for the video's music.

## Business

I plan a free tier for one location with up to 15 dishes, and Pro at $19 a month per location with unlimited dishes, multi-phone sync and shift history. That pricing is proposed, and the demo doesn't enforce it.

I estimate $15.52 of each $19 is left after card, billing, hosting and support costs. Except for the card and billing rates, those inputs are my assumptions. The US had 412,498 independent restaurants at the end of 2025. If every one paid full price, that would be $94.0 million a year, which is a ceiling and not a forecast.

## What's next

- **January:** interview 10 owners, start 3 pilot kitchens, and measure the time from a swap to all heard.
- **February:** sync across phones, add Spanish, and reach 10 active kitchens.
- **March:** turn on billing, reach 10 paying locations, and sign one allergy or restaurant association partner.

## Limits

AllHeard supports staff communication. It doesn't certify that a dish is suitable for anyone, and it doesn't track cross-contact. Data stays in one browser, so this version is meant for one shared tablet. I haven't run a pilot, so I don't yet know whether read-backs reduce mistakes during real service.

## What Palash Jakhotia built

The AllHeard web app: the kitchen, floor and guest views, the swap and read-back rules, a sample restaurant to try them on, and the tests. The submission also includes a one-page business brief and a demo video.

## Links

- Live demo: https://pxjakh.github.io/AllHeard/
- Code: https://github.com/pxjakh/AllHeard
- Video: add YouTube link

## Outside sources

- Restaurant reactions: [Oriel et al., 2021](https://www.sciencedirect.com/science/article/abs/pii/S2213219820313507)
- Restaurant managers: [CDC MMWR, 2017](https://www.cdc.gov/mmwr/volumes/66/wr/mm6615a2.htm)
- Substitution guidance: [GOV.UK best practice, paragraph 59](https://www.gov.uk/government/publications/allergen-information-for-non-prepacked-foods-best-practice/allergen-information-for-non-prepacked-foods-best-practice)
- Independent restaurant count: [Restaurant Business, citing Technomic](https://restaurantbusinessonline.com/operations/number-independent-restaurants-declined-23-2025)
- Card and billing rates: [Stripe pricing](https://stripe.com/pricing), [Stripe Billing](https://stripe.com/billing/pricing)
- Typeface: [Archivo](https://github.com/Omnibus-Type/Archivo), SIL Open Font License
