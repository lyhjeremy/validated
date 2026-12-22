# Rules engine

Everything here is pure TypeScript in `shared/engine/`. No network, no AI, no clock access: pass the time in. Money is whole cents. Time is whole minutes. Dates use `America/Los_Angeles`.

## Data

Each area has a folder:

```
data/areas/century-city/
  area.yaml           name, city, center, bounds
  destinations.yaml   places people ask for, with aliases
  facilities.yaml     garages, lots and street blocks
  rules.yaml          rates, validations, limits
  evidence.yaml       sources behind each rule
```

A new city is a new set of folders. The engine must not contain a place name.

### Facility

```ts
type Facility = {
  id: string;
  areaId: string;
  name: string;
  kind: "garage" | "lot" | "street";
  entrances: { name: string; lat: number; lng: number; address: string }[];
  access: "public" | "customers_only" | "permit_only" | "unknown";
  customerOf?: string[];              // destination ids
};
```

### Rate

Segments are in order and describe the **total** owed, not an hourly rate.

```ts
type RateSegment =
  | { kind: "flat"; throughMinutes: number; totalCents: number }
  | { kind: "increment"; everyMinutes: number; addCents: number; throughMinutes: number };

type Rate = {
  id: string;
  facilityId: string;
  days: ("mon"|"tue"|"wed"|"thu"|"fri"|"sat"|"sun")[];
  startTime?: string;                 // "18:00", entry time
  endTime?: string;
  segments: RateSegment[];
  dailyMaxCents?: number;
  evidenceIds: string[];
};
```

### Validation

```ts
type Validation = {
  id: string;
  facilityId: string;
  merchantId: string;                 // destination id
  requirement: { kind: "ticket" | "purchase" | "none" | "other"; minSpendCents?: number; note?: string };
  coveredMinutes: number;
  coveredTotalCents: number;          // often 0
  overstay: "void" | "excess_difference" | "excess_restart" | "unknown";
  stackable: false;
  evidenceIds: string[];
};
```

| Overstay | Meaning | Cost after the covered time |
| --- | --- | --- |
| `void` | Validation is lost | `base(m)` |
| `excess_difference` | Pay the rate difference | `coveredTotal + base(m) - base(covered)` |
| `excess_restart` | The extra time is priced as a new stay | `coveredTotal + base(m - covered)` |
| `unknown` | Not established | No price is given after the covered time |

### Limit

```ts
type Limit = {
  id: string;
  facilityId: string;
  kind: "time_limit" | "no_parking" | "sweeping" | "permit" | "tow_away";
  days: string[];
  weeksOfMonth?: number[];
  startTime?: string;
  endTime?: string;
  maxMinutes?: number;
  evidenceIds: string[];
};
```

### Evidence

```ts
type Evidence = {
  id: string;
  sourceType: "official" | "press" | "directory" | "forum" | "owner";  // owner: gray-area lots only
  title: string;
  url?: string;
  observedOn: string;                 // date the fact was true, not the date we read it
  checkedOn: string;
  supports: boolean;                  // false when it contradicts the rule
  summary: string;                    // our own words
};
```

When an official page is read again and still states the rule, `observedOn` becomes that day. For a review or article, it stays the date it was written.

If the observation date is unknown, use the oldest plausible date and say so in the summary.

## Garage time

The driver gives the time at the destination. The garage charges for:

```
garageMinutes = stayMinutes + 2 × walkMinutes + 5
```

Every price, limit and ranking uses `garageMinutes`. The 5 minutes for getting out lives in the config file with the ranking numbers. The Parked screen counts from the real entry time and keeps its more cautious 10 minutes.

Example: 180 minutes at Century City with a 3-minute walk is 191 minutes in the garage. A 180-minute validation is lost and the price is $16.

## Price

`base(m)` for `m` minutes in the garage:

1. Start at a total of 0 and a previous boundary of 0.
2. For each segment in order:
   - **flat:** the total becomes `totalCents`. Stop if `m <= throughMinutes`.
   - **increment:** add `ceil((min(m, throughMinutes) - previousBoundary) / everyMinutes) * addCents`. Stop if `m <= throughMinutes`.
   - Set the previous boundary to `throughMinutes`.
3. Apply `dailyMaxCents`, if set.
4. If `m` exceeds the last segment, return `unknown`. Do not extrapolate.

A validated stay costs `coveredTotalCents` while `m <= coveredMinutes`. Being exactly on the boundary counts as covered. After that, use the overstay table.

Return a range and an explanation:

```ts
type Price = {
  minCents: number;
  maxCents: number | "unknown";    // unknown means do not show a price
  steps: string[];                    // for "Why this pick"
  leaveBy?: string;                   // ISO time
  trap?: string;
  requiredSpendCents?: number;
};
```

A required purchase is shown separately. It is not added to the parking price. If the driver was not already going to that shop, include it in ranking.

`minCents` and `maxCents` differ only inside the engine. The card shows one price.

### Test cases

Test schedule: 0 through 60 minutes; 300 through 90; then 100 for each 30 minutes through 300; 3000 through 1440.

| Minutes | Rule | Expected cents |
| --- | --- | --- |
| 60 | Base | 0 |
| 61 | Base | 300 |
| 90 | Base | 300 |
| 91 | Base | 400 |
| 180 | Base | 600 |
| 200 | Base | 700 |
| 240 | Base | 800 |
| 300 | Base | 1000 |
| 301 | Base | 3000 |
| 180 | 180 covered, `void` | 0 |
| 181 | 180 covered, `void` | 700 |
| 200 | 180 covered, `void` | 700 |
| 240 | 180 covered, `excess_difference` | 200 |
| 240 | 180 covered, `excess_restart` | 0 |
| 180 | 180 covered, `unknown` | 0 |
| 181 | 180 covered, `unknown` | unknown |
| 1441 | Base | unknown |

Also test: midnight crossing, daylight saving changes, entry-time rates, zero and negative stays (reject), and gaps between segments (reject at validation).

## Street parking

A block is legal only if every minute the car is there is allowed. Check each limit against the whole interval, not just arrival. `leaveBy` is the earliest moment a limit begins or a time limit ends. If the block's data is incomplete, mark it `unknown` and never make it the main pick.

## Walking time

Straight-line distance × 1.3, at 80 meters a minute, rounded up. A measured `walkMinutes` in the data overrides it.

## Ranking

An option is one facility plus one way to pay: no validation, or one specific validation. Options at the same facility are ranked against each other.

First remove options that:

- need a ticket, or a purchase with no published minimum, from a place the driver is not visiting
- need any purchase, when the driver has turned that off
- exceed the maximum walk
- are illegal for any part of the stay
- need a permit, or are closed
- have no published price for the whole stay (these may appear as shorter-stay options)
- are gray-area lots, which go in their own section under `SPEC.md` and are not ranked

Then score each, lowest first:

```
score = maxCents
      + extra purchase needed, in cents
      + walkMinutes × 50
      + confidence penalty   (High 0, Medium 200, Low 600)
      + tight-exit penalty   (300 if planned exit is within 15 min of a trap)
```

Double the confidence penalty at low risk; halve it at high risk. Ties go to higher confidence, then shorter walk. If the winner needs an unplanned purchase, the first backup is the best option that needs none. Keep these numbers in one config file.

Each result includes one plain reason, generated from the largest difference in score: "$7 cheaper, but a 4-minute longer walk."

## Confidence

Starting weight by source:

| Source | Weight | Half-life |
| --- | --- | --- |
| Official page | 0.90 | 180 days |
| Press or guide | 0.50 | 120 days |
| Parking directory | 0.45 | 90 days |
| Forum or review | 0.40 | 90 days |

1. Weight each item: `w = start × 0.5 ^ (age in days / half-life)`. Age counts from `observedOn`.
2. Combine supporting items: `1 - product of (1 - w)`.
3. Count copies of the same original as one item.
4. Combine contradicting items the same way. Score = `support × (1 - against)`.
5. Without an official page, cap the score at 0.79.
6. When sources disagree, score each candidate value separately. Publish the highest, always labeled Low unless it is official.

| Score | Label |
| --- | --- |
| 0.80 and over | High |
| 0.50 to 0.79 | Medium |
| Under 0.50 | Low: published only as the winner of a disagreement, as a rule that has aged, or as a labeled gray-area lot |

### Aging

A rule that met the publishing rule stays published as it ages:

1. When its score falls below 0.50, show it as Low with its last confirmed date.
2. Hide it once its newest supporting `observedOn` is more than 180 days old.
3. A permitted source that confirms it resets the clock.

This does not rescue a rule that never qualified. Gray-area lots are exempt from step 2. Without this rule, two agreeing visitor reports would disappear after about 40 days.

### Label on the answer

An answer takes the lowest label among the rules it used, after the disagreement and aging rules above. Show the label and date, never the number. These weights are a starting judgment; adjust them if needed and record why. The publishing rule in `RESEARCH.md` applies as well; a rule must pass both.
