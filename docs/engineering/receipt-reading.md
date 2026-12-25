# Receipt reading: measuring it

## Why this exists

v0.17.1 fixed four real defects in the receipt pipeline and added two prompt rules aimed at two
specific misreads: a line with no price belongs to the item above it, and never change a price to
make the items add up. After deployment, both misreads were still there on the live receipt.

Nothing in the repository could tell the difference between a rule that worked and a rule that was
politely ignored. `npm run receipts:score` can.

## Running it

```sh
export OLLAMA_URL=http://host:11434   # required, there is no default
npm run receipts:score                 # clean renders
npm run receipts:score -- --photo      # the same receipts as a phone sees them
npm run receipts:score -- --only us-diner-gratuity --keep /tmp/shots
OLLAMA_MODEL=gemma4:26b-mlx npm run receipts:score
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

## Baseline, before deskewing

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

## After deskewing

`forModel` now measures the text angle ([`deskew.ts`](../../apps/server/src/deskew.ts)) and turns the
page level before the model sees it. The prompt is unchanged. Measured 2026-12-21 against the same
model and fixtures, three runs of each tier before and three after. Within each group the three runs
gave the same readings.

| | Clean before | Clean after | Photo before | Photo after |
|---|---|---|---|---|
| extracted at all | 4/4 | 4/4 | 3/4 | **4/4** |
| currency | 4/4 | 4/4 | 3/3 | 4/4 |
| date | 4/4 | 4/4 | 3/3 | 4/4 |
| total | 4/4 | 4/4 | 2/3 | **4/4** |
| items exact | 22/25 | 22/25 | 4/21 | **16/25** |

The denominators differ because a receipt that fails to extract is not counted.

In the photo tier every printed price now sits with its own item. The nine remaining misses are all
labels on `us-diner-gratuity`: eight lost the leading quantity (`Kids Waffle` for `1 Kids Waffle`)
and one gained the modifier above it. **Losing the quantity is new**: before, the labels kept it and
had the wrong prices. `us-zero-and-modifiers`, which used to fail outright, now reads fully but also
lists the price-less `Extra bread` as an item at 0.00, exactly as the clean tier always has.

The photo tier has one angle, so three others were tried once each by changing the angle in a
scratch copy of the harness. Items exact went from 12/25 to 25/25 at -8°, from 21/25 to 22/25 at 2°
and from 12/25 to 22/25 at 10°. The -8° run also lists three more price-less modifiers at 0.00.

### How it decides, and when it does nothing

- It keeps only letter-sized marks, so paper edges and table grain do not steer it, and picks the
  angle at which those marks fall into the sharpest lines.
- It leaves the page alone when there is too little print, when no angle clearly beats the others,
  when the tilt is under 0.3°, and when it is over 15°. A wrong turn is worse than none.
- Each page of a receipt is measured separately, one page at a time. Stored photos are not changed.
- The measurement runs on a copy of at most 1.5 megapixels. Pages over 30 megapixels are not decoded
  (uploads have the same limit), and a page whose turned canvas would pass 60 megapixels is not turned.
- It needs about as much memory as sending the page unturned. See [memory](#memory).

It corrects rotation only. A page photographed at an angle to the paper (perspective), a curled
receipt, or one lying sideways is not straightened. All of this was measured on synthetic receipts;
no real photo has been scored.

## Other currencies

B24 added 18 fixtures, two for each currency beyond EUR and USD, and two requests to the prompt: copy the letters
printed next to a sign, and list a cash rounding line as an item. Measured 2026-12-22 against `gemma4:26b-mlx`, one
run of each tier with the final prompt.

| | Clean | Photo |
|---|---|---|
| extracted, currency, date, total | 22/22 each | 22/22 each |
| items exact, the four older fixtures | 22/25 | 23/25 |
| items exact, the 18 new ones | 44/44 | 44/44 |

`no-ferry` counts as right when the reader reports that `kr` alone does not say which country. Every item missed is
a label with the right amount. One clean run also listed an included VAT line (`PTU 5%`) as an item. That breaks the
total, so the review stops it. A trip rate decided the bare `$` and `kr` receipts, not the model.

**A sentence that was tried and removed.** "Return an empty string if none is printed" made
`us-zero-and-modifiers` worse in the photo tier: 3/4 in four runs of four, and once two prices moved to other items.
Without it that fixture read 4/4 in five runs of five, as with the old prompt, and 3/4 in the full run above.
A receipt without any printed currency has not been measured.

## Credits

D16 added 14 fixtures: seven receipts partly paid with a reward, gift card or voucher, and seven that print something
like one. The scorer adds up the 22 older receipts on their own, because a new prompt must lose nothing on them, and
counts over all 36:

- **found**: the credit has the right amount. A receipt that could not be read counts as not found.
- **invented**: a credit the paper does not have. A card payment read as one is invented.
- **hidden**: a credit was missed and the totals match without it, so the review asks nothing.
- **total too low**, on receipts without a credit.

The scorer and the fixtures were committed before the reader was changed. The old reader is measured from a second
worktree at that commit, so both read the same pictures.

Eight more receipts are **hold-outs** (`holdOut` in the fixtures): four with a credit and four without, in other
languages and wording. They were written before the reader was changed for the second attempt, and run only with the
finished one. The plain scoring run includes them, so use `--only` while working on the reader.

Measured 2026-12-25 against `gemma4:26b-mlx`, two runs of each tier. Where the two runs differ, both are given.

| | Old, clean | First attempt, clean | Now, clean | Old, photo | First attempt, photo | Now, photo |
|---|---|---|---|---|---|---|
| the 22 older ones read | 22/22 | 22/22 | 22/22 | 22/22 | **21 and 20 of 22** | 22/22 |
| their currency, date and total, where read | all | all | all | all | all | all |
| their items exact | 61/69 | 61/69 | 64/69 | 69/69 | 66/66 and 64/64 | 68/69 |
| tax listed as an item on them | 0 | **1 and 2** | 0 | 0 | **1** | 0 |
| credits found, the 14 | 0/8 | 8/8 | 8/8 | 0/8 | 8/8 | 8/8 |
| credits found, the hold-outs | 0/4 | not run | 4/4 | 0/4 | not run | 4/4 |
| credits invented | 0 | **4** | 0 | 0 | **2** | 0 |
| credits hidden, the 14 and the hold-outs | 8 and 4 | 0 | 0 | 8 and 4 | 0 | 0 |
| total too low | 0 | 0 | 0 | 0 | 0 | 0 |

On the hold-outs, currency, date, total and items were all right in all four runs. `npm run smoke:ai` passed.

**The first attempt failed.** It read card payments, cash and a voucher for the next purchase as credits, listed included
tax as items, and did not read `cz-pub` (both photo runs) and `dk-hotel` (one). The recorded answer for `cz-pub` had
every line right and then only blanks, over 21,000 characters, until the request timed out after five minutes. The format
required a list of credits after the items, and there were none to list. `dk-hotel` was not recorded failing.

**What changed.**

- `credits` is no longer required, so the answer can end after the items.
- Rules on the server (`receipt-lines.ts`) leave out a credit whose label says only a way of paying or a total. They
  leave out a voucher for the next purchase, and a line that names only a tax, if the receipt adds up without it. A
  printed full total adds up without any credit, so one word the rules do not know keeps a line that looks like a payment, a total or a tax.
  A voucher for the next purchase stays only with a word for redeemed that the rule knows.
- The self-check may drop a credit that the second reading proves to be such a voucher or tax. It is also told to leave
  out included tax. The first question is unchanged.

**Tried and dropped.** Credits before the items also stopped the blanks, but coupons, savings and a deposit return became
credits. Two longer wordings of the first question cost more than they gave: one added VAT to the total of `se-rounding`,
the other misread the total of `no-credit-next-voucher`.

**One thing got worse.** In the photo tier `de-market-deposit` now reads `Sonnenecreme` for `Sonnencreme`, with the right
amount. It did in both runs and in three more, and the old reader in none of its five. In the clean tier both do. The gate
in the release plan counts totals, currencies, dates and amounts, and by that it passed. Counting labels, it did not.

**What this does not show.** The words the rules know were chosen by whoever wrote the hold-outs, so those test the rules
less strictly than the model. A payment under a name that is not in the list can still be read as a credit; the review
then asks about it. While this was worked on, one run with the final
question read the line `TOTAL` as a credit, which is why there is a rule for totals. Runs with the dropped variants also
misread a year and a total.

## Memory

The production container has 512 MB and one CPU, shared by everybody. These are the limits, and where they live:

- **One picture at a time.** Uploads and the worker share one queue (`heavy` in `deskew.ts`), one pixel thread
  and no cache of decoded pictures. Upload pages are made, written and dropped one by one.
- **No second copy of a large page.** Optimised JPEG coding held the whole page in memory. Above 8 megapixels
  it is off, which gives the same pixels in a file about 5 to 40% larger. A page resent across a version change
  is therefore compared by its pixels when its bytes differ.
- **Requests wait outside, unread, until there is room** (`rooms.ts`): 24 MB of receipts, photos, stay files and
  changes over 1 MB, 16 MB of it for one person, and separate room for smaller changes, for `/mcp` and for answers
  that carry a trip. Nobody waits for somebody else's backlog, and small uploads go ahead of a large one they do not
  delay. An upload is cut off when it stops for 30 seconds or takes over three minutes, which is when the app gives
  up too. Somebody with too many waiting requests is asked to try again (429). The app keeps queued work and does so.
- **Bodies fit their route.** Uploads and changes take up to 16 MB from a member of the trip, `/mcp` 1 MB, every
  other route 16 KB or less. The number of parts is limited as well, before the JSON is parsed (`body-shape.ts`):
  the largest expense the app can make passes, and an upload needs next to none.
- **A trip can grow to 24 MB**, hundreds of times a busy real one. After that it can still be read, corrected,
  reduced and archived, but not grow. 1 MB more is kept free so that expenses can still be voided, and a receipt
  that is already uploaded can still be read. The versions shown of one expense have the same limit, newest first.
- **The model request is streamed**, with its length stated, so on the wire it is the request it always was.
  All pages together weigh at most 16 MB. A page over its share is compressed harder, then made smaller.
- **Formats that decode all at once have a lower size limit.** WebP up to 12.5 megapixels, AVIF up to 5.9, and
  progressive or interlaced files depending on their colour depth. Ordinary JPEG and PNG keep the 30 megapixels
  they had. The answer to a larger one says to save it as a smaller JPEG.
- **Only the picture is decoded** (`picture-container.ts`). Anything but the four formats is refused by its first
  bytes. Texts in a PNG are left out, and a file with far more beside the picture than a camera adds is refused.
- **Stored files are sent piece by piece**, not read whole.

There is no limit on the long side. A 455x65000 page is stored and sent at full size, because it no longer costs
more than any other page and shrinking it is what would make it unreadable.

Peak of a fresh server process in MB, uploads and worker together, measured 2026-12-22. The model was a local
stand-in that always caused the second question. Idle is about 111.

| | Before | After |
|---|---|---|
| one page from the web app (1500x2000) | 219 | 160 |
| eight such pages | 331 | 226 |
| one 455x65000 page | 709 | 195 |
| eight 455x65000 pages | 924 | 213 |
| eight pages of 30 megapixels of noise | over 2700 | 242 |
| six members, eight ordinary pages each | 400 | 260 |
| six members, one 455x65000 page each | 1016 | 256 |
| the worker on eight long pages during six uploads | 1070 | 281 |
| the worst found: noise in the worker, six members uploading 8 costly pages each | about 3000 | 409 |

**This table was measured on macOS**, on the first version of these limits. The heap was set to what we expect
Node to choose in a 512 MB container (`--max-old-space-size=256 --max-semi-space-size=8`), and the macOS
allocator's cache of freed blocks was off (`MallocLargeCache=0`). With neither set, macOS reports more after the
change as well: 349 for eight 455x65000 pages, 967 for the eight noise pages. The two "noise" figures in the
Before column were measured without the heap setting, because with it the server ran out of heap.

CI measures the image itself on Linux, with the memory and CPU of production
([script](../../scripts/container/receipt-memory.mjs)), and fails above 448 MB. Linux needs more than macOS: at
02a8a0b it was 302 MB for one ordinary receipt, 344 for one long one and 430 for the worker busy during six uploads.
Since then the image tells glibc to keep fewer pools of freed memory and to return large blocks at once, and a fourth
case has the most costly pages that are accepted. On macOS that case took 388 MB (416 at 02a8a0b), and the busy one 330
(327). On Linux, with these changes, the four
cases took 181, 212, 284 and 383 MB (511a939).

The worker is slower, because it uses one thread. With the default settings on a Mac with ten cores, and without
the model: 0.8 s instead of 0.6 s for one ordinary page, 3.2 s instead of 1.9 s for eight, 21 s instead of 5 s for
eight 455x65000 pages. On the one CPU of the container there were no other cores to lose.

Pages of up to 8 megapixels are stored and sent byte for byte as before, and larger ones with identical pixels,
unless the receipt is over the 16 MB limit. `tests/receipt-memory.test.ts` and `tests/limits.test.ts` hold all of this in place. The vision
model itself was not run again.

## What to do with it

1. **Deskewing is done.** See above. Compare a further change with the "after" columns.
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
