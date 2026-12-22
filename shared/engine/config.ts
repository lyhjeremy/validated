// Every number that is a judgment lives here, not in the code that uses it.
export const CONFIG = {
  exitMinutes: 5,
  parkedExitMinutes: 10,
  walk: { detour: 1.3, metersPerMinute: 80 },
  rank: {
    centsPerWalkMinute: 50,
    confidencePenalty: { high: 0, medium: 200, low: 600 },
    riskFactor: { low: 2, medium: 1, high: 0.5 },
    tightExitPenalty: 300, tightExitMinutes: 15,
    // An ordinary step such as $2 per 20 minutes is not a trap; a jump this big is.
    trapJumpCents: 500,
  },
  nearMiss: { withinMinutes: 45, minJumpCents: 300 },
  confidence: {
    weight: { official: 0.9, press: 0.5, directory: 0.45, forum: 0.4, owner: 0.4 },
    halfLifeDays: { official: 180, press: 120, directory: 90, forum: 90, owner: 90 },
    unofficialCap: 0.79, high: 0.8, medium: 0.5, hideAfterDays: 180,
  },
} as const;
