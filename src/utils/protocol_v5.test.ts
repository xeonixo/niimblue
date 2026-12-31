import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { PrinterInfo, PrinterModelMeta } from "@mmote/niimbluelib";
import {
  B21_PRO_MODEL_ID,
  clampDensity,
  isB21Pro,
  isProtocolV5,
  resolveDensityRange,
  resolveMaxPrintHeight,
  resolvePrintheadWidth,
  resolveV5PrintTask,
  V5_PRINT_TASK,
} from "./protocol_v5";

const info = (partial: Partial<PrinterInfo>): PrinterInfo =>
  ({ settings: { powerSound: false, connectionSound: false, autoShutdownTime: 1 }, ...partial }) as PrinterInfo;

const b21ProMeta = (partial: Partial<PrinterModelMeta> = {}): PrinterModelMeta =>
  ({
    model: "B21_PRO",
    id: [B21_PRO_MODEL_ID],
    dpi: 300,
    printDirection: "top",
    paperTypes: [],
    densityMin: 1,
    densityMax: 5,
    densityDefault: 3,
    ...partial,
  }) as PrinterModelMeta;

describe("protocol v5 detection", () => {
  it("detects v5 from protocolVersion >= 5", () => {
    assert.equal(isProtocolV5(info({ protocolVersion: 5 })), true);
    assert.equal(isProtocolV5(info({ protocolVersion: 4 })), false);
    assert.equal(isProtocolV5(info({})), false);
    assert.equal(isProtocolV5(undefined), false);
  });

  it("detects the B21 Pro by model id or model name", () => {
    assert.equal(isB21Pro(info({ modelId: 785 })), true);
    assert.equal(isB21Pro(undefined, b21ProMeta()), true);
    assert.equal(isB21Pro(info({ modelId: 768 })), false);
  });

  it("resolves the V5 wire task only for protocol >= 5", () => {
    assert.equal(resolveV5PrintTask(info({ protocolVersion: 5 })), V5_PRINT_TASK);
    assert.equal(resolveV5PrintTask(info({ protocolVersion: 4 })), undefined);
  });
});

describe("V5 capabilities take precedence over offline tables", () => {
  it("prefers capabilities printhead width (576 on FW 3.06) over heartbeat value", () => {
    const withCap = info({
      printheadWidth: 591,
      capabilities: { printheadWidth: 576, maxPrintHeight: 2400, densityRange: { max: 5, min: 1 } },
    });
    assert.equal(resolvePrintheadWidth(withCap), 576);
    assert.equal(resolveMaxPrintHeight(withCap), 2400);
    assert.deepEqual(resolveDensityRange(withCap, b21ProMeta({ densityMax: 15 })), { min: 1, max: 5 });
  });

  it("falls back to heartbeat width and model density range", () => {
    const noCap = info({ printheadWidth: 591 });
    assert.equal(resolvePrintheadWidth(noCap), 591);
    assert.equal(resolveMaxPrintHeight(noCap), undefined);
    assert.deepEqual(resolveDensityRange(noCap, b21ProMeta()), { min: 1, max: 5 });
  });

  it("clamps density into the resolved range", () => {
    assert.equal(clampDensity(99, info({}), b21ProMeta()), 5);
    assert.equal(clampDensity(0, info({}), b21ProMeta()), 1);
    assert.equal(clampDensity(3, info({}), b21ProMeta()), 3);
  });
});
