import { describe, expect, it } from "vitest";
import { automaticTurnLimit } from "./server-memory";

const MIB = 1024 * 1024;
const GIB = 1024 * MIB;

describe("automatic turn limit", () => {
  it("keeps the total-memory tier when the machine is small", () => {
    expect(automaticTurnLimit({ total: 4 * GIB, available: 3 * GIB })).toBe(2);
  });

  it("uses the middle tier for a machine up to 10 GiB", () => {
    expect(automaticTurnLimit({ total: 8 * GIB, available: 6 * GIB })).toBe(6);
  });

  it("reserves 1 GiB for each running turn", () => {
    expect(automaticTurnLimit({ total: 15 * GIB, available: 11 * GIB })).toBe(11);
  });

  it("lowers the limit when available memory drops", () => {
    expect(automaticTurnLimit({ total: 15 * GIB, available: 3 * GIB })).toBe(3);
  });

  it("keeps at least one turn under critical pressure", () => {
    expect(automaticTurnLimit({ total: 15 * GIB, available: 512 * MIB })).toBe(1);
  });

  it("never exceeds the tier of the total memory", () => {
    expect(automaticTurnLimit({ total: 15 * GIB, available: 64 * GIB })).toBe(16);
  });

  it("falls back to the small tier before the first memory sample", () => {
    expect(automaticTurnLimit(null)).toBe(2);
  });
});
