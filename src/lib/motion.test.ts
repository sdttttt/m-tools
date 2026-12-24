import { describe, expect, it } from "vitest";
import { routeOrder, slideEnterClass } from "./motion";

const IDS = ["mp4gif", "imgconv", "transcode"];

describe("routeOrder", () => {
  it("sorts the grid first, tools in registration order, meta pages last", () => {
    expect(routeOrder("/", IDS)).toBe(0);
    expect(routeOrder("/mp4gif", IDS)).toBe(1);
    expect(routeOrder("/imgconv", IDS)).toBe(2);
    expect(routeOrder("/transcode", IDS)).toBe(3);
    expect(routeOrder("/deps", IDS)).toBe(4);
  });

  it("sorts unknown paths with the trailing meta pages", () => {
    expect(routeOrder("/nope", IDS)).toBe(routeOrder("/deps", IDS));
  });
});

describe("slideEnterClass", () => {
  it("keeps the plain rise on first paint and self-transitions", () => {
    expect(slideEnterClass(null, 2)).toBe("enter-view");
    expect(slideEnterClass(2, 2)).toBe("enter-view");
  });

  it("slides forward from the right and backward from the left", () => {
    expect(slideEnterClass(0, 3)).toBe("swap-fwd");
    expect(slideEnterClass(3, 0)).toBe("swap-back");
    expect(slideEnterClass(4, 1)).toBe("swap-back");
  });
});
