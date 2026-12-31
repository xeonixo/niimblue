import {
  LabelType,
  PrintDirection,
  ResolutionClass,
  type CombinedRfidInfo,
  type PrinterInfo,
  type PrinterModelMeta,
} from "@mmote/niimbluelib";
import { z } from "zod";
import { InputAreaSchema, LabelUnit, StandardDpi, type LabelProps } from "$/types";

// Kept local (mirrors DPI_DPMM in $/defaults) to avoid a cycle:
// stores/app -> label_props_utils -> defaults -> fabric-object/pdf -> file_utils -> stores/app
const DPI_DPMM: Record<StandardDpi, number> = {
  203: 8,
  300: 11.81,
};

const CLOUD_LABEL_ENDPOINTS = [
  "https://print.niimbot.com/api/template/getCloudTemplateByOneCode",
  "https://rfid.niim.blue/barcodeInfo",
];

const CLOUD_LABEL_TIMEOUT_MS = 5000;

const NiimbotCloudResponse = z.object({
  data: z
    .object({
      name: z.string().optional(),
      width: z.number().positive(),
      height: z.number().positive(),
      rotate: z.number().nonnegative(),
      cableDirection: z.number(),
      cableLength: z.number(),
      isCable: z.boolean(),
      canvasRotate: z.number().nonnegative().default(0),
      paperType: z.number().nonnegative(),
      inputAreas: z.array(InputAreaSchema).default([]),
      labelNames: z.array(
        z.object({
          name: z.string(),
          languageCode: z.string(),
        }),
      ),
    })
    .optional(),
});

export class LabelPropsUtils {
  static getDpi(printerInfo?: PrinterInfo, printerMeta?: PrinterModelMeta): StandardDpi {
    if (printerInfo?.resolutionClass !== undefined) {
      return printerInfo.resolutionClass === ResolutionClass.DPI300 ? 300 : 203;
    }

    if (printerInfo?.capabilities?.printheadDpi !== undefined) {
      return printerInfo.capabilities.printheadDpi === 300 ? 300 : 203;
    }

    return printerMeta?.dpi === 300 ? 300 : 203;
  }

  /**
   * Label settings derived from the connected printer (and, when available,
   * the RFID paper currently loaded): DPI, print direction, paper size and
   * paper type. Fields the printer cannot report are omitted.
   */
  static autoFromPrinter(
    printerInfo?: PrinterInfo,
    printerMeta?: PrinterModelMeta,
    rfidInfo?: CombinedRfidInfo,
  ): Partial<LabelProps> {
    const result: Partial<LabelProps> = {
      dpmm: DPI_DPMM[this.getDpi(printerInfo, printerMeta)],
    };

    if (printerMeta?.printDirection !== undefined) {
      result.printDirection = printerMeta.printDirection;
    }

    const paper = rfidInfo?.paperInfo;

    if (paper?.valid !== false && paper?.paperWidth !== undefined && paper?.paperHeight !== undefined) {
      result.width = paper.paperWidth;
      result.height = paper.paperHeight;
      result.unit = "mm";

      const labelType = rfidInfo?.labelRfidInfo?.consumablesType ?? paper.paperType;

      if (labelType !== undefined && labelType !== LabelType.Invalid) {
        result.labelType = labelType;
      }
    }

    return result;
  }

  static unitToPx(value: number, unit: LabelUnit, dpmm: number): number {
    return Math.floor(value * (unit === "mm" ? dpmm : 1));
  }

  static sizeToPx(labelProps: LabelProps): { width: number; height: number } {
    const width = this.unitToPx(labelProps.width, labelProps.unit, labelProps.dpmm);
    const height = this.unitToPx(labelProps.height, labelProps.unit, labelProps.dpmm);

    return { width: Math.max(width, 1), height: Math.max(height, 1) };
  }

  static tailLengthToPx(labelProps: LabelProps): number {
    return this.unitToPx(labelProps.tailLength ?? 0, labelProps.unit, labelProps.dpmm);
  }

  static async createFromCloud(barcode: string, dpmm: number) {
    let lastError: Error = new Error(`No info for barcode ${barcode}`);

    for (const endpoint of CLOUD_LABEL_ENDPOINTS) {
      try {
        return await this.fetchCloudPreset(endpoint, barcode, dpmm);
      } catch (err) {
        lastError = err instanceof Error ? err : new Error(String(err));
      }
    }

    throw lastError;
  }

  private static async fetchCloudPreset(endpoint: string, barcode: string, dpmm: number): Promise<LabelProps> {
    const resp = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "niimbot-user-agent": "AppVersionName/999.0.0",
      },
      body: JSON.stringify({ oneCode: barcode }),
      signal: AbortSignal.timeout(CLOUD_LABEL_TIMEOUT_MS),
    });

    if (!resp.ok) {
      throw new Error(`Server ${endpoint} returned HTTP ${resp.status}`);
    }

    const body = await resp.json();
    const parsed = await NiimbotCloudResponse.parseAsync(body);

    if (parsed.data === undefined) {
      throw new Error(`No info for barcode ${barcode} on ${endpoint}`);
    }

    const title = parsed.data.labelNames.find((o) => o.languageCode === "en")?.name || parsed.data.name || "";
    let printDirection: PrintDirection = parsed.data.rotate % 180 == 90 ? "left" : "top";
    const canvasRotate = parsed.data.canvasRotate % 180 == 90;
    let width = parsed.data.width;
    let height = parsed.data.height;

    if (canvasRotate) {
      printDirection = printDirection === "top" ? "left" : "top";
      width = parsed.data.height;
      height = parsed.data.width;
    }

    const preset: LabelProps = {
      barcode,
      labelType: parsed.data.paperType,
      width,
      height,
      unit: "mm",
      dpmm,
      inputAreas: parsed.data.inputAreas,
      printDirection,
      title,
      shape: "rounded_rect",
    };

    if (parsed.data.isCable) {
      // what else exist?
      if (parsed.data.cableDirection === 1 && preset.printDirection === "left") {
        preset.width += parsed.data.cableLength;
        preset.tailLength = parsed.data.cableLength;
        preset.split = "vertical";
        preset.splitParts = 2;
        preset.tailPos = "right";
      }
    }

    return preset;
  }
}
