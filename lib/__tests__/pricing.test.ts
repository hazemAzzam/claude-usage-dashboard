import { describe, expect, it } from "vitest";
import { costOf, ratesFor } from "../pricing";

const M = 1_000_000;

describe("ratesFor", () => {
  it.each([
    ["claude-opus-5-6", 4, 20, 0.2],
    ["claude-opus-5-5", 4, 20, 0.2],
    ["claude-opus-5", 5, 25, 0.5],
    ["claude-opus-4-8", 5, 25, 0.5],
    ["claude-opus-4-1", 15, 75, 1.5],
    ["claude-sonnet-5-6", 2, 10, 0.1],
    ["claude-sonnet-5", 2, 10, 0.2],
    ["claude-sonnet-4-6", 3, 15, 0.3],
    ["claude-fable-5-2", 8, 40, 0.2],
    ["claude-fable-5", 10, 50, 1],
    ["claude-haiku-4-5-20251001", 1, 5, 0.1],
  ])("%s uses its list price", (model, input, output, cacheRead) => {
    const r = ratesFor(model);
    expect(r.input).toBe(input);
    expect(r.output).toBe(output);
    expect(r.cacheRead).toBeCloseTo(cacheRead, 10);
  });

  it("prices a model newer than the table at its family's newest price", () => {
    expect(ratesFor("claude-opus-9")).toEqual(ratesFor("claude-opus-5-6"));
    expect(ratesFor("claude-sonnet-9")).toEqual(ratesFor("claude-sonnet-5-6"));
  });

  it("raises the Haiku 5.5 price only above 100k prompt tokens", () => {
    expect(ratesFor("claude-haiku-5-5", 100_000).input).toBe(0.1);
    expect(ratesFor("claude-haiku-5-5", 100_001).input).toBe(0.5);
    expect(ratesFor("claude-opus-5-6", M).input).toBe(4);
  });
});

describe("costOf", () => {
  it("counts cache reads and writes towards the prompt length", () => {
    const cost = costOf("claude-haiku-5-5", {
      input_tokens: 1_000,
      cache_creation_input_tokens: 9_000,
      cache_read_input_tokens: 100_000,
      output_tokens: 1_000,
    });
    expect(cost).toBeCloseTo((1_000 * 0.5 + 9_000 * 0.625 + 100_000 * 0.05 + 1_000 * 2.5) / M, 12);
  });
});
