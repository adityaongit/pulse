import { describe, expect, it } from "vitest";
import { safeInternalPath } from "./internal-redirect";

describe("safeInternalPath", () => {
  it("keeps internal paths and their query and fragment", () => {
    expect(safeInternalPath("/sleep?range=30#chart")).toBe("/sleep?range=30#chart");
  });

  it.each(["https://evil.example", "//evil.example", "/\\evil.example", "javascript:alert(1)", "/login", "/api/auth/callback/oidc", "", "bad\npath"])(
    "rejects unsafe redirect %s",
    (input) => expect(safeInternalPath(input, "/login")).toBe("/login"),
  );
});
