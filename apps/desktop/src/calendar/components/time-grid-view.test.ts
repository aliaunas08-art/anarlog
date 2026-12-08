import { describe, expect, it } from "vitest";

import { daysViewStart } from "./calendar-view";
import { layoutTimedEvents } from "./time-grid-view";

describe("layoutTimedEvents", () => {
  it("gives non-overlapping events the full width", () => {
    const blocks = layoutTimedEvents([
      { eventId: "a", start: 540, end: 600 },
      { eventId: "b", start: 600, end: 660 },
    ]);
    expect(blocks.map((b) => [b.eventId, b.column, b.columns])).toEqual([
      ["a", 0, 1],
      ["b", 0, 1],
    ]);
  });

  it("places overlapping events side by side", () => {
    const blocks = layoutTimedEvents([
      { eventId: "a", start: 540, end: 660 },
      { eventId: "b", start: 570, end: 600 },
      { eventId: "c", start: 600, end: 630 },
    ]);
    const byId = Object.fromEntries(blocks.map((b) => [b.eventId, b]));
    expect(byId.a).toMatchObject({ column: 0, columns: 2 });
    expect(byId.b).toMatchObject({ column: 1, columns: 2 });
    // c starts when b ends, so it reuses b's column.
    expect(byId.c).toMatchObject({ column: 1, columns: 2 });
  });
});

describe("daysViewStart", () => {
  const wed = new Date(2026, 11, 9, 15, 30);

  it("starts a week view on the configured week start", () => {
    expect(daysViewStart(wed, 7, 0)).toEqual(new Date(2026, 11, 6));
    expect(daysViewStart(wed, 7, 1)).toEqual(new Date(2026, 11, 7));
  });

  it("starts other day counts on the anchor day", () => {
    expect(daysViewStart(wed, 1, 0)).toEqual(new Date(2026, 11, 9));
    expect(daysViewStart(wed, 3, 0)).toEqual(new Date(2026, 11, 9));
  });
});
