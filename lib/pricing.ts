// Pricing per 1,000,000 tokens (USD). Cache write = 1.25x input (5m TTL) or
// 2x input (1h TTL); cache read = 0.1x input unless the model has its own
// multiplier. These are the public list prices
// (https://platform.claude.com/docs/en/about-claude/pricing) — your actual
// Claude Code subscription is a flat fee, so treat these costs as the
// API-equivalent value of your usage, useful for spotting where tokens go.

export interface Rates {
  input: number; // $ / 1M input tokens
  output: number; // $ / 1M output tokens
  cacheWrite5m: number; // $ / 1M tokens written to 5-minute cache
  cacheWrite1h: number; // $ / 1M tokens written to 1-hour cache
  cacheRead: number; // $ / 1M tokens read from cache
}

function rates(input: number, output: number, cacheReadMultiplier = 0.1): Rates {
  return {
    input,
    output,
    cacheWrite5m: input * 1.25,
    cacheWrite1h: input * 2,
    cacheRead: input * cacheReadMultiplier,
  };
}

// `long` applies to a request whose whole prompt (input + cache writes + cache
// reads) is over LONG_PROMPT_TOKENS.
interface Price {
  base: Rates;
  long?: Rates;
}
const LONG_PROMPT_TOKENS = 100_000;

const flat = (input: number, output: number, cacheReadMultiplier?: number): Price => ({
  base: rates(input, output, cacheReadMultiplier),
});
const HAIKU_5_5: Price = { base: rates(0.1, 0.5), long: rates(0.5, 2.5) };

// The first prefix that matches wins, so a longer prefix goes above a shorter
// one. The bare family rows catch models newer than this table and carry the
// newest known price: when a model ships, add its row and update its family's.
const TABLE: Array<[string, Price]> = [
  ["claude-fable-5-2", flat(8, 40, 0.025)],
  ["claude-fable-5-1", flat(10, 50, 0.025)],
  ["claude-fable-5", flat(10, 50)],
  ["claude-fable", flat(8, 40, 0.025)],
  ["claude-mythos-5-2", flat(8, 40, 0.025)],
  ["claude-mythos-5-1", flat(10, 50, 0.025)],
  ["claude-mythos-5", flat(10, 50)],
  ["claude-opus-5-6", flat(4, 20, 0.05)],
  ["claude-opus-5-5", flat(4, 20, 0.05)],
  ["claude-opus-5", flat(5, 25)],
  ["claude-opus-4-8", flat(5, 25)],
  ["claude-opus-4-7", flat(5, 25)],
  ["claude-opus-4-6", flat(5, 25)],
  ["claude-opus-4-5", flat(5, 25)],
  ["claude-opus-4", flat(15, 75)],
  ["claude-opus", flat(4, 20, 0.05)],
  ["claude-sonnet-5-6", flat(2, 10, 0.05)],
  ["claude-sonnet-5-5", flat(2, 10, 0.05)],
  ["claude-sonnet-5", flat(2, 10)],
  ["claude-sonnet-4", flat(3, 15)],
  ["claude-3-7-sonnet", flat(3, 15)],
  ["claude-sonnet", flat(2, 10, 0.05)],
  ["claude-haiku-5-5", HAIKU_5_5],
  ["claude-haiku-4-5", flat(1, 5)],
  ["claude-3-5-haiku", flat(0.8, 4)],
  ["claude-3-haiku", flat(0.25, 1.25)],
  ["claude-haiku", HAIKU_5_5],
];

const ZERO: Price = flat(0, 0);

// Memoised per model id: this runs for every record in the aggregation loop.
const priceMemo = new Map<string, Price>();
function priceFor(model: string): Price {
  let p = priceMemo.get(model);
  if (!p) {
    const m = model.toLowerCase();
    p = TABLE.find(([prefix]) => m.startsWith(prefix))?.[1] ?? ZERO;
    priceMemo.set(model, p);
  }
  return p;
}

// `promptTokens` is the request's whole prompt: input + cache writes + cache reads.
export function ratesFor(model: string | undefined | null, promptTokens = 0): Rates {
  const { base, long } = model ? priceFor(model) : ZERO;
  return long && promptTokens > LONG_PROMPT_TOKENS ? long : base;
}

export interface Usage {
  input_tokens?: number;
  output_tokens?: number;
  cache_creation_input_tokens?: number;
  cache_read_input_tokens?: number;
  cache_creation?: {
    ephemeral_5m_input_tokens?: number;
    ephemeral_1h_input_tokens?: number;
  };
}

// Cost in USD for a single assistant message's usage block.
export function costOf(model: string | undefined, usage: Usage): number {
  const input = usage.input_tokens ?? 0;
  const output = usage.output_tokens ?? 0;
  const cacheRead = usage.cache_read_input_tokens ?? 0;
  const cacheCreate = usage.cache_creation_input_tokens ?? 0;
  const r = ratesFor(model, input + cacheCreate + cacheRead);

  // Split cache writes by TTL when the breakdown is present; otherwise price as 5m.
  const ttl5m = usage.cache_creation?.ephemeral_5m_input_tokens;
  const ttl1h = usage.cache_creation?.ephemeral_1h_input_tokens;
  let cacheWriteCost: number;
  if (ttl5m !== undefined || ttl1h !== undefined) {
    cacheWriteCost =
      ((ttl5m ?? 0) * r.cacheWrite5m + (ttl1h ?? 0) * r.cacheWrite1h) / 1e6;
  } else {
    cacheWriteCost = (cacheCreate * r.cacheWrite5m) / 1e6;
  }

  return (
    (input * r.input + output * r.output + cacheRead * r.cacheRead) / 1e6 +
    cacheWriteCost
  );
}
