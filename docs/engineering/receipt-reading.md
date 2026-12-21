# Receipt reading: measuring it

## Why this exists

v0.17.1 fixed four real defects in the receipt pipeline and added two prompt rules aimed at two
specific misreads: a line with no price belongs to the item above it, and never change a price to
make the items add up. After deployment, both misreads were still there on the live receipt.

Nothing in the repository could tell the difference between a rule that worked and a rule that was
politely ignored. `npm run receipts:score` can.

## Running it

```sh
npm run receipts:score                 # clean renders
npm run receipts:score -- --photo      # the same receipts as a phone sees them
npm run receipts:score -- --only us-diner-gratuity --keep /tmp/shots
OLLAMA_URL=http://host:11434 OLLAMA_MODEL=gemma4:26b-mlx npm run receipts:score
```

It is deliberately not part of `npm test`: it calls the real vision model, takes minutes, and needs
a host that is not always up. Run it by hand before and after a change to the prompt or the image
preparation.

The fixtures in [`tests/receipts/fixtures.ts`](../../tests/receipts/fixtures.ts) are entirely
invented — this repository is public and a real receipt carries a merchant, an address, a card
number and a server's name. What is taken from life is the *shape*: each one reproduces a layout
that has misread in production or that the extraction rules make a promise about.

## The two tiers measure different things

**Clean** renders the receipt flat and sharp. It tests whether the prompt is understood at all.

**`--photo`** tilts the same receipt 4.5°, drops a soft diagonal shadow across it, softens focus and
saves it as a mediocre phone JPEG. It tests whether the receipt can be *read*.

The difference between the two is the whole point, and it is where the interesting answer was.

## Baseline

Measured 2026-12-21 against `gemma4:26b-mlx`, on the four fixtures, at commit `158622ce`.

| | Clean | Photo |
|---|---|---|
| extracted at all | 4/4 | **3/4** |
| currency | 4/4 | 3/3 |
| date | 4/4 | 3/3 |
| total | 4/4 | **2/3** |
| items exact | **22/25 (88%)** | **4/21 (19%)** |

## What that says

**The prompt is not the bottleneck. The tilt is.**

On clean renders the reader is good: every currency, every date, every total, and 88% of items. All
three misses were labels merged with their modifier lines (`1 Oatmeal Yogurt no pepitas`) with the
amount correct — cosmetic, not monetary. It even read `1 Extra Plate $0.00` correctly, which is one
of the two misreads that survived v0.17.1 in production.

At 4.5° it collapses. Item accuracy falls from 88% to 19%, one receipt fails to extract at all, and
— worst of the lot — a German receipt came back with a total of `€4.80` instead of `€23.10`. The
failure is systematic rather than random: every label pairs with the price of the *next* line down,
because rotating the page moves a left-hand label and its right-hand price onto different heights.

The prompt already contains a rule for exactly this: *"The photo may be tilted: follow each printed
line along its slant to find its price."* The measurement shows that rule does not work. That is
worth knowing before anyone writes a third one.

It also explains the production failures. The live receipt was photographed on a cafe table at a
slight angle. The clean tier does not reproduce its misreads; the photo tier reproduces them and
worse.

## What to do with it

1. **Deskew before sending.** `forModel` in `apps/server/src/receipt.ts` already greyscales,
   normalises and sharpens. Detecting the dominant text angle and rotating it flat is the fix this
   measurement points at, and it is testable here: the photo tier should move towards the clean one.
2. **Do not write another prompt rule for tilt.** Two exist; both measurably fail. A third is
   guessing, and this harness exists so that guessing stops.
3. **Ask for a squarer photo.** The cheapest intervention is in the camera screen, not the model.

## Reading a score honestly

The model is not deterministic. A one- or two-item difference between runs is noise; look at the
named misreads, not the percentage. Two runs before and two after is the minimum for believing a
change helped.

The numbers are **comparative, not absolute**. Difficulty depends on fixture width, the gap between
label and price, and how hard the photo tier degrades — all of which are parameters in this
repository. A score of 19% does not mean the product misreads 81% of real receipts; it means that
*these* receipts at *this* tilt pair badly, and that the figure is the thing to beat.
