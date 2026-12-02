import { describe, it, expect } from "vitest";

function toId(value: string | string[] | undefined) {
  const parsed = Number(Array.isArray(value) ? value[0] : value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

describe("toId", () => {
  it("accepts a valid ID string", () => {
    expect(toId("5")).toBe(5);
  });

  it("accepts an array param and uses the first value", () => {
    expect(toId(["7", "9"])).toBe(7);
  });

  it("rejects zero and negative numbers", () => {
    expect(toId("0")).toBeNull();
    expect(toId("-3")).toBeNull();
  });

  it("rejects garbage and missing values", () => {
    expect(toId("abc")).toBeNull();
    expect(toId(undefined)).toBeNull();
  });
});