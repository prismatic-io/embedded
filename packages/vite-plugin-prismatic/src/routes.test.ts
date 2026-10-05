import { describe, expect, it } from "vitest";
import { createRoute, DEFAULT_ROUTE_PREFIX } from "./routes.js";

describe("createRoute", () => {
  it("defaults to the _pio prefix", () => {
    expect(DEFAULT_ROUTE_PREFIX).toBe("_pio");
    expect(createRoute()("api/authenticate")).toBe("/_pio/api/authenticate");
  });

  it("uses a custom prefix", () => {
    expect(createRoute("dev")("api/authenticate")).toBe(
      "/dev/api/authenticate",
    );
    expect(createRoute("dev/prismatic")("api/authenticate")).toBe(
      "/dev/prismatic/api/authenticate",
    );
  });

  it.each([
    ["_pio", "api/authenticate"],
    ["/_pio", "/api/authenticate"],
    ["_pio/", "api/authenticate/"],
    ["//_pio//", "//api/authenticate//"],
  ])("normalizes slashes on %j + %j", (prefix, path) => {
    expect(createRoute(prefix)(path)).toBe("/_pio/api/authenticate");
  });

  it("mounts at the root with an empty prefix", () => {
    expect(createRoute("")("api/authenticate")).toBe("/api/authenticate");
    expect(createRoute("/")("/api/authenticate")).toBe("/api/authenticate");
  });

  it("returns the prefix itself for an empty path", () => {
    expect(createRoute("_pio")("")).toBe("/_pio");
    expect(createRoute("")("")).toBe("/");
  });
});
