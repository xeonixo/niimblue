import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { isDynamicObject, isDynamicText } from "../fabric-object/dynamic_stripes";

describe("isDynamicText", () => {
  it("detects templates", () => {
    assert.equal(isDynamicText("{name}"), true);
    assert.equal(isDynamicText("{dt+1d|YYYY-MM-DD}"), true);
  });

  it("rejects plain, empty and undefined text", () => {
    assert.equal(isDynamicText("plain text"), false);
    assert.equal(isDynamicText(""), false);
    assert.equal(isDynamicText(undefined), false);
  });
});

describe("isDynamicObject", () => {
  it("is dynamic for live date/time objects", () => {
    assert.equal(isDynamicObject({ text: "plain text", dateTimeLive: true }), true);
  });

  it("is dynamic for template text", () => {
    assert.equal(isDynamicObject({ text: "{name}" }), true);
  });

  it("is not dynamic for static plain text", () => {
    assert.equal(isDynamicObject({ text: "plain text", dateTimeLive: false }), false);
    assert.equal(isDynamicObject({ text: "plain text" }), false);
    assert.equal(isDynamicObject({}), false);
  });
});
