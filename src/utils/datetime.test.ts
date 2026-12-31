import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  DATE_FORMATS,
  DATETIME_FORMATS,
  TIME_FORMATS,
  defaultDateTimeFormat,
  formatDateTime,
  formatForInput,
  parseDateTimeInput,
} from "./datetime";

const fixed = new Date(2026, 11, 31, 14, 5, 9);

describe("formatDateTime date presets", () => {
  it("formats manual date presets", () => {
    assert.equal(formatDateTime(fixed, "date", "iso"), "2026-12-31");
    assert.equal(formatDateTime(fixed, "date", "de"), "31.12.2026");
    assert.equal(formatDateTime(fixed, "date", "gb"), "31/12/2026");
    assert.equal(formatDateTime(fixed, "date", "us"), "12/31/2026");
  });

  it("formats locale date presets", () => {
    assert.equal(formatDateTime(fixed, "date", "locale-short", "de-DE"), "31.12.2026");
    assert.match(formatDateTime(fixed, "date", "locale-long", "de-DE"), /31\. Dezember 2026/);
  });
});

describe("formatDateTime datetime presets", () => {
  it("formats manual datetime presets", () => {
    assert.equal(formatDateTime(fixed, "datetime", "iso-local"), "2026-12-31 14:05:09");
    assert.equal(formatDateTime(fixed, "datetime", "de"), "31.12.2026 14:05");
    assert.equal(formatDateTime(fixed, "datetime", "de-seconds"), "31.12.2026 14:05:09");
    assert.equal(formatDateTime(fixed, "datetime", "gb"), "31/12/2026 14:05");
  });

  it("formats locale datetime preset", () => {
    assert.match(formatDateTime(fixed, "datetime", "locale", "de-DE"), /31\.12\.2026/);
    assert.match(formatDateTime(fixed, "datetime", "locale", "de-DE"), /14:05/);
  });
});

describe("formatDateTime time presets", () => {
  it("formats all time presets", () => {
    assert.equal(formatDateTime(fixed, "time", "h24"), "14:05:09");
    assert.equal(formatDateTime(fixed, "time", "h24-short"), "14:05");
    assert.equal(formatDateTime(fixed, "time", "h12"), "02:05:09 PM");
    assert.equal(formatDateTime(fixed, "time", "h12-short"), "02:05 PM");
  });

  it("formats midnight/noon in 12-hour mode", () => {
    assert.equal(formatDateTime(new Date(2026, 0, 1, 0, 2, 3), "time", "h12-short"), "12:02 AM");
    assert.equal(formatDateTime(new Date(2026, 0, 1, 12, 2, 3), "time", "h12-short"), "12:02 PM");
  });
});

describe("preset lists and defaults", () => {
  it("lists every preset and defaults per kind", () => {
    assert.deepEqual(
      DATE_FORMATS.map((f) => f.id),
      ["iso", "de", "gb", "us", "locale-short", "locale-long"],
    );
    assert.deepEqual(
      DATETIME_FORMATS.map((f) => f.id),
      ["iso-local", "de", "de-seconds", "locale", "gb"],
    );
    assert.deepEqual(
      TIME_FORMATS.map((f) => f.id),
      ["h24", "h24-short", "h12", "h12-short"],
    );
    assert.equal(defaultDateTimeFormat("date"), "de");
    assert.equal(defaultDateTimeFormat("datetime"), "de");
    assert.equal(defaultDateTimeFormat("time"), "h24");
  });
});

describe("parseDateTimeInput / formatForInput roundtrip", () => {
  it("roundtrips date", () => {
    assert.equal(formatForInput(fixed, "date"), "2026-12-31");
    assert.deepEqual(parseDateTimeInput("2026-12-31", "date"), new Date(2026, 11, 31));
    assert.deepEqual(parseDateTimeInput(formatForInput(fixed, "date"), "date"), new Date(2026, 11, 31));
    assert.equal(parseDateTimeInput("31.12.2026", "date"), undefined);
    assert.equal(parseDateTimeInput("2026-02-30", "date"), undefined);
    assert.equal(parseDateTimeInput("", "date"), undefined);
  });

  it("roundtrips time", () => {
    assert.equal(formatForInput(fixed, "time"), "14:05:09");
    const parsed = parseDateTimeInput("14:05:09", "time");
    assert.ok(parsed);
    assert.equal(formatForInput(parsed, "time"), "14:05:09");
    const parsedShort = parseDateTimeInput("14:05", "time");
    assert.ok(parsedShort);
    assert.equal(formatForInput(parsedShort, "time"), "14:05:00");
    assert.deepEqual(parseDateTimeInput(formatForInput(fixed, "time"), "time"), parsed);
    assert.equal(parseDateTimeInput("24:00", "time"), undefined);
  });

  describe("time zones", () => {
    const instant = new Date("2027-01-01T00:10:54Z");

    it("formats time in the given zone", () => {
      assert.equal(formatDateTime(instant, "time", "h24", "de-DE", "Europe/Berlin"), "01:10:54");
      assert.equal(formatDateTime(instant, "time", "h24", "de-DE", "Asia/Shanghai"), "08:10:54");
      assert.equal(formatDateTime(instant, "time", "h24", "de-DE", "UTC"), "00:10:54");
    });

    it("formats datetime in the given zone", () => {
      assert.equal(formatDateTime(instant, "datetime", "de", "de-DE", "Europe/Berlin"), "01.01.2027 01:10");
    });

    it("parses and formats input in the given zone", () => {
      const parsed = parseDateTimeInput("2027-01-01T14:05", "datetime", "Europe/Berlin");
      assert.ok(parsed);
      assert.equal(formatForInput(parsed, "datetime", "Europe/Berlin"), "2027-01-01T14:05:00");
    });
  });

  it("roundtrips datetime", () => {
    assert.equal(formatForInput(fixed, "datetime"), "2026-12-31T14:05:09");
    assert.deepEqual(parseDateTimeInput("2026-12-31T14:05:09", "datetime"), fixed);
    assert.deepEqual(parseDateTimeInput("2026-12-31T14:05", "datetime"), new Date(2026, 11, 31, 14, 5, 0));
    assert.deepEqual(parseDateTimeInput(formatForInput(fixed, "datetime"), "datetime"), fixed);
    assert.equal(parseDateTimeInput("2026-12-31", "datetime"), undefined);
  });
});
