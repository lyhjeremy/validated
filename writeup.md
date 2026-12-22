# Validated: what parking will cost in Los Angeles, and when to leave

Status on December 22, 2026: a beta covering 12 places is at [lyhjeremy.com/validated](https://lyhjeremy.com/validated/). The illustrated version of this write-up is at [lyhjeremy.com/validated/overview](https://lyhjeremy.com/validated/overview/).

## The problem

Los Angeles garage prices turn on who validates a ticket, for how long, and what happens a minute past it. At Westfield Century City, a movie of two and a half hours is free with AMC validation and $14 without it.

## How it works

The app opens as a map with one search bar that takes typing or speech. It lists parking options with price, address and walk time. After parking it saves the phone's position, the spot number and a photo, and can send a notification 15 minutes before it is time to walk back. Somewhere without checked prices shows the public lots around it from OpenStreetMap, marked as unchecked.

A typed or spoken request goes to a Cloudflare Worker, where Llama 3.3 70B turns it into fields and Whisper turns speech into text. Tested code then calculates prices from rules that each carry a source and a date. The model never calculates a price or states a rule from memory.

For research, Claude returns each rule with a sentence copied from a public page. Code fetches the page and checks that the sentence is there and contains every price and time in the rule. A weekly job needs two matching reads on different days before it publishes a change.

## Results

| Measure | Result |
| --- | --- |
| Coverage | 12 places in eight areas |
| Sentence reading, first run on 46 committed sentences | 41 fully right |
| Same sentences after fixes | 45 fully right |
| Research trial | 39 of 100 places had a publishable answer |
| Quotes found on the cited page in that trial | 125 of 133 |
| Second test, rules as numbers | price or time limit at 7 of 20 places |
| Browser tests | 162 pass on iPhone, Android, Firefox and laptop setups |
| Local server, 2,000 requests, 200 at once | no server errors, median 140 ms |

![Price by length of stay with and without validation](figures/validation.svg)

![Publishable answers by kind of place](figures/trial.svg)

## Limits

Many rules come from guides and visitor reports and show as low confidence. Posted signs and the garage's own prices always win. The sentence reader has not been scored on new sentences and has no measured baseline. Nothing has been tried on a real iPhone or Android phone, including push notifications. Unchecked lots may be closed or private. The weekly job has not yet run.

## Sources

Each rule's sources are in [data/areas](data/areas). Meter data is from the City of Los Angeles. Map data, unchecked lots and address search © OpenStreetMap contributors (ODbL), with tiles built by [Protomaps](https://protomaps.com/).
