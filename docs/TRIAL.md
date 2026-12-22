# 100-place research trial (December 22, 2026)

| Measure | Result |
| --- | --- |
| Places with a publishable answer | 39 of 100 |
| Quotes found on the cited page | 125 of 133 (8 not found) |
| Hand check of 20 rules against their quotes | 17 faithful, 1 says more than its quote, 1 rests on a 2014 article, 1 more is faithful but from an events-only lot. 3 of the 20 are not really parking rules |
| Time per place | 32 seconds |
| Tokens per place | about 23,000 |
| Failures | none |

By kind: beaches, stadiums and marketplaces did well (14 of 18). Supermarkets, hardware stores and department stores found nothing (0 of 18).

The hand check compared each summary with its quote. It did not reopen every page to confirm the rule applies to that place.

## Full run

4,064 places: about 36 hours of running and 93 million tokens. The trial did not reach the plan's limit; how often a full run would is unknown.

## Before the full run

1. The runner returns rules as sentences. The price engine needs prices and time limits as numbers, so the runner has to return them in that form and pass the same checks as hand-read data.
2. Keep only rules about price, validation or time limits.
3. Reject sources more than a year old unless a newer page agrees.
4. Run supermarkets, hardware stores and department stores (about 1,400 places) last.

## Second test: rules as numbers

The runner now returns prices, validations and time limits as numbers. Code drops a rule whose quote does not contain every number in it, or whose quote is not on the page. Tested on 20 places that had answered in the first trial:

| Measure | Result |
| --- | --- |
| Rules returned | 27 |
| Rules passing every check | 24 (17 prices, 6 free parking, 1 validation) |
| Places with at least one usable rule | 11 of 20 |
| Places with a price or time limit | 7 of 20 |
| Time per place | 38 seconds |

Scaled to the county, a price or time limit would be found for roughly one place in seven. These 20 are a small sample.
