import { describe, expect, test } from "vitest";
import {
  formatUsDate,
  formatUsDayNumber,
  getBusinessDate,
  parseUsDayNumber,
} from "./dates";

describe("business dates", () => {
  test("uses the Wisconsin calendar date before the UTC day changes", () => {
    expect(
      formatUsDate(getBusinessDate(new Date("2026-09-05T00:30:00.000Z")))
    ).toBe("09/04/2026");
  });

  test("uses the Wisconsin calendar date across daylight saving time", () => {
    expect(
      formatUsDate(getBusinessDate(new Date("2026-01-15T05:30:00.000Z")))
    ).toBe("01/14/2026");
    expect(
      formatUsDate(getBusinessDate(new Date("2026-07-15T04:30:00.000Z")))
    ).toBe("07/14/2026");
  });
});

describe("calendar day numbers", () => {
  test("count whole days across daylight saving changes and round-trip", () => {
    const day = (value: string) => parseUsDayNumber(value) ?? Number.NaN;
    expect(day("03/09/2026") - day("03/08/2026")).toBe(1);
    expect(day("11/02/2026") - day("11/01/2026")).toBe(1);
    expect(day("12/07/2026") - day("11/30/2026")).toBe(7);
    expect(formatUsDayNumber(day("2/9/2027"))).toBe("02/09/2027");
  });

  test("reject dates that do not exist", () => {
    expect(parseUsDayNumber("02/29/2026")).toBeNull();
    expect(parseUsDayNumber("13/01/2026")).toBeNull();
    expect(parseUsDayNumber("2026-12-07")).toBeNull();
  });
});
