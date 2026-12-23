# Validated

[![checks](https://github.com/lyhjeremy/validated/actions/workflows/ci.yml/badge.svg)](https://github.com/lyhjeremy/validated/actions/workflows/ci.yml)

[![Three screens: the map, parking options for The Grove, and the saved parking spot](figures/demo.jpg)](https://lyhjeremy.com/validated/)

Finds free and cheap visitor parking in Los Angeles County, says what would change the price, saves where you parked, and reminds you when to walk back. A beta covering 12 places is at [lyhjeremy.com/validated](https://lyhjeremy.com/validated/). [Read the write-up](https://lyhjeremy.com/validated/overview/).

## How it works

```mermaid
flowchart LR
  pages[Public parking pages] -->|Monday and Wednesday| job[Weekly job]
  job -->|two matching reads| data[(Rules with sources)]
  data --> app[Phone app]
  app --> engine[Price engine in code]
  app -->|a typed or spoken sentence, an address, a reminder time| worker[Cloudflare Worker]
  worker --> ai[Workers AI: words to fields]
```

The AI reads sentences and web pages. It never calculates a price or states a rule from memory: prices come from tested code over rules that each carry a source and a date.

## A worked example

A movie at Westfield Century City, two and a half hours, arriving at 1 PM. With AMC validation the garage is free if you leave by 4 PM, $14 less than the best option without it. The card says Low confidence because no official page states the validation, and it lists the reports it relies on.

## Limits

- Coverage is eight areas so far. A list of about 4,000 places is waiting for research.
- Many rules come from guides and visitor reports, so they show as low confidence. Posted signs and the garage's own prices always win.
- Street meters show the city's rate and time limit only. Check the sign for hours, sweeping and permits.
- On 50 new sentences hashed before the first run, the model in use (Llama 3.3 70B) read 40 fully right and Llama 3.1 8B read 34. Both made no serious error on 46; the 70B model's four were sentences about a parked car read as searches. [Results](tests/frozen-results.txt).

## Running it

```sh
npm ci
npm run check          # types, lint, tests, data
npm run test:stress    # every place, length of stay and time of day
npm run test:e2e       # browser tests on iPhone, Android, Firefox and laptop setups
npm run dev            # the app; typed requests also need: cd worker && ../scripts/cf.sh dev
```

How prices are calculated is in `docs/RULES_ENGINE.md`, and the research trial in `docs/TRIAL.md`. Parking data is in `data/areas/`. Places still to research are in `data/places.yaml`, built from OpenStreetMap (© OpenStreetMap contributors, ODbL). Meter data is from the City of Los Angeles.

MIT license for the code. Map data is under the ODbL; fonts are under the OFL.

Design and copy follow [these standards](https://github.com/lyhjeremy/lyhjeremy/blob/main/DESIGN_STANDARDS.md). The app has its own theme.
