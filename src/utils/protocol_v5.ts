import type { PrinterInfo, PrinterModelMeta, PrintTaskName } from "@mmote/niimbluelib";

/**
 * Niimbot protocol version 5, as negotiated by the B21 Pro.
 *
 * The wire protocol itself lives in `@mmote/niimbluelib`; this module only
 * adds the V5-specific decisions niimblue needs on top of it:
 *
 * - Version detection: `PrinterStatusData` (0xA5 -> 0xB5) carries
 *   `n = data[11] * 100 + data[12]`; `n >= 302` is protocol 5
 *   (300-301 is v4, 204-299 is v3). See `PacketParser.parsePrinterStatusDataResponse`.
 * - Print task: protocol 5 uses the 9-byte `PrintStart` (0x01) +
 *   13-byte `SetPageSize` (0x13) sequence with no `PageStart`, one-way
 *   `PrintStatus` (0xA3) after `PrintStart` and one-way `Heartbeat`
 *   (0xDC, Advanced1) after `PrintEnd`. In niimbluelib that task is
 *   `D110M_V4` -- a task name, not a protocol version. `findPrintTask`
 *   already maps `B21_PRO` (v4 and v5) and any unmapped model with
 *   protocol >= 4 to it; `resolveV5PrintTask` is the explicit fallback
 *   for when the detected task is missing.
 * - Capabilities: `GetPrinterCapabilities` (0xAF -> 0xBF, TLV) is
 *   fetched by the client for protocol >= 4. On a V5 B21 Pro (FW 3.06
 *   capture) it reports, among others: DPI 300 (0x04), density 1-5
 *   (0x07), printhead width 576 (0x0A), max print height 2400 (0x0B).
 *   Prefer these reported values over the offline model table: tables
 *   disagree (576 vs 591 dots) and the heartbeat type-3 reply is
 *   firmware-dependent (0xDE on FW 3.06, 0xDF elsewhere).
 *
 * Sources: niimbluelib main @ v0.50.1 (4334e54), hass-niimbot
 * docs/printing.md ("V5 / 9-byte generation"), AndBondStyle/niimprint
 * B21 Pro FW 3.06 capture.
 */

export const B21_PRO_MODEL_ID = 785; // 0x0311
export const PROTOCOL_VERSION_V5 = 5;

/** The niimbluelib print task implementing the V5 wire sequence. */
export const V5_PRINT_TASK: PrintTaskName = "D110M_V4";

export const isProtocolV5 = (printerInfo?: PrinterInfo): boolean =>
  printerInfo?.protocolVersion !== undefined && printerInfo.protocolVersion >= PROTOCOL_VERSION_V5;

export const isB21Pro = (printerInfo?: PrinterInfo, printerMeta?: PrinterModelMeta): boolean =>
  printerInfo?.modelId === B21_PRO_MODEL_ID || printerMeta?.model === "B21_PRO";

export const isV5WireTask = (printTaskName?: PrintTaskName): boolean => printTaskName === V5_PRINT_TASK;

/** Print task to use for a protocol-5 printer, or undefined for older protocols. */
export const resolveV5PrintTask = (printerInfo?: PrinterInfo): PrintTaskName | undefined =>
  isProtocolV5(printerInfo) ? V5_PRINT_TASK : undefined;

/**
 * Printhead width in dots, preferring the V5 capabilities report
 * (TLV 0x0A) over the heartbeat value. Do not hardcode 576 or 591:
 * FW 3.06 reports 576, other tables list 591.
 */
export const resolvePrintheadWidth = (printerInfo?: PrinterInfo): number | undefined =>
  printerInfo?.capabilities?.printheadWidth ?? printerInfo?.printheadWidth;

export const resolveMaxPrintHeight = (printerInfo?: PrinterInfo): number | undefined =>
  printerInfo?.capabilities?.maxPrintHeight;

export interface DensityRange {
  min?: number;
  max?: number;
}

/**
 * Density range preferring the V5 capabilities report (TLV 0x07,
 * `{max, min}`) over the offline model table.
 */
export const resolveDensityRange = (printerInfo?: PrinterInfo, printerMeta?: PrinterModelMeta): DensityRange => {
  const cap = printerInfo?.capabilities?.densityRange;
  if (cap !== undefined) {
    return { min: cap.min, max: cap.max };
  }
  return { min: printerMeta?.densityMin, max: printerMeta?.densityMax };
};

/** Clamp a density value into the resolved range (falls back to 1..5 if unknown). */
export const clampDensity = (density: number, printerInfo?: PrinterInfo, printerMeta?: PrinterModelMeta): number => {
  const { min = 1, max = 5 } = resolveDensityRange(printerInfo, printerMeta);
  return Math.min(max, Math.max(min, Math.round(density)));
};
