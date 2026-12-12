// Importing text that the export had protected from running as a formula.
import { describe, expect, it } from "vitest";
import { unguardCell } from "./spreadsheet";

describe("unguardCell", () => {
  it("takes the apostrophe off text the export protected", () => {
    expect(unguardCell("'=1+1")).toBe("=1+1");
    expect(unguardCell("'-sale")).toBe("-sale");
  });

  it("leaves every other apostrophe alone", () => {
    expect(unguardCell("'til Friday")).toBe("'til Friday");
    expect(unguardCell("Ravi's share")).toBe("Ravi's share");
  });
});
