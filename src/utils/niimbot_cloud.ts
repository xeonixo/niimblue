import * as fabric from "fabric";
import { z } from "zod";
import { OBJECT_DEFAULTS_TEXT, OBJECT_DEFAULTS_VECTOR } from "$/defaults";
import { TextboxExt } from "$/fabric-object/textbox-ext";
import { QRCode } from "$/fabric-object/qrcode";
import { Barcode } from "$/fabric-object/barcode";
import { DataMatrix } from "$/fabric-object/datamatrix";
import { LabelType, type PrintDirection } from "@mmote/niimbluelib";
import { get } from "svelte/store";
import { FileUtils } from "$/utils/file_utils";
import { tr } from "$/utils/i18n";
import { Toasts } from "$/utils/toasts";
import type { ExportedLabelTemplate, LabelProps } from "$/types";

const API_BASE = "https://print.niimbot.com/api";
const TIMEOUT_MS = 10000;

const NiimbotElementSchema = z.looseObject({
  type: z.string(),
  x: z.number(),
  y: z.number(),
  width: z.number(),
  height: z.number(),
  rotate: z.number().default(0),
  value: z.string().optional(),
  fontFamily: z.string().optional(),
  fontCode: z.string().optional(),
  fontSize: z.number().optional(),
  textAlignHorizonral: z.number().optional(),
  imageUrl: z.string().optional(),
  imageData: z.string().optional(),
  lineWidth: z.number().optional(),
  lineType: z.number().optional(),
  dateFormat: z.string().optional(),
  timeFormat: z.string().optional(),
  codeType: z.number().optional(),
  graphType: z.number().optional(),
  cornerRadius: z.number().optional(),
  textHeight: z.number().optional(),
  textPosition: z.number().optional(),
  row: z.number().optional(),
  column: z.number().optional(),
  rowHeight: z.array(z.number()).optional(),
  columnWidth: z.array(z.number()).optional(),
  cells: z
    .array(
      z.looseObject({
        value: z.string().optional(),
        fontFamily: z.string().optional(),
        fontSize: z.number().optional(),
        textAlignHorizonral: z.number().optional(),
        textAlignVertical: z.number().optional(),
      }),
    )
    .optional(),
});

export const NiimbotCloudTemplateSchema = z.looseObject({
  id: z.number(),
  name: z.string(),
  width: z.number().positive(),
  height: z.number().positive(),
  rotate: z.number().default(0),
  canvasRotate: z.number().default(0),
  paperType: z.number().optional(),
  barcode: z.string().optional(),
  isCable: z.boolean().optional(),
  cableDirection: z.number().optional(),
  cableLength: z.number().optional(),
  previewImage: z.string().optional(),
  thumbnail: z.string().optional(),
  hasVipRes: z.boolean().optional(),
  elements: z.array(NiimbotElementSchema).default([]),
});

export type NiimbotCloudTemplate = z.infer<typeof NiimbotCloudTemplateSchema>;

const LoginResponseSchema = z.object({
  data: z.object({
    accessToken: z.string(),
  }),
});

const MyListResponseSchema = z.object({
  data: z.object({
    total: z.number(),
    list: z.array(NiimbotCloudTemplateSchema),
  }),
});

const IndustryPageResponseSchema = z.object({
  data: z.object({
    total: z.number(),
    list: z.array(NiimbotCloudTemplateSchema),
  }),
});

let cachedToken: string | undefined;

// NIIMBOT font library: code -> download URL (oss-print serves no CORS
// headers, so fonts are fetched as ArrayBuffer and registered as data URLs).
const FONT_LIBRARY_URL = "https://oss-print.niimbot.com/public_resources/static_resources/font.json";
const FontLibrarySchema = z.array(
  z.looseObject({ code: z.string(), path: z.string() }),
);

let fontLibraryPromise: Promise<Map<string, string>> | undefined;
const loadedFontCodes = new Set<string>();

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(binary);
}

// Fonts bundled in public/fonts/niimbot/ (the ones used by the user's own
// cloud templates); all other codes fall back to the remote font library.
const BUNDLED_FONTS: Record<string, string> = {
  ZT188: "ZT188.ttf",
  ZT352: "ZT352.ttf",
  ZT355: "ZT355.ttf",
  ZT450: "ZT450.ttf",
  ZT693: "ZT693.ttf",
  ZT708: "ZT708.otf",
  ZT714: "ZT714.otf",
  ZT730: "ZT730.otf",
};

async function registerFontFace(code: string, resp: Response): Promise<boolean> {
  const mime = resp.headers.get("content-type") ?? "font/ttf";
  const face = new FontFace(code, `url(data:${mime};base64,${arrayBufferToBase64(await resp.arrayBuffer())})`);
  await face.load();
  document.fonts.add(face);
  loadedFontCodes.add(code);
  return true;
}

async function loadNiimbotFont(code: string): Promise<boolean> {
  if (loadedFontCodes.has(code)) {
    return true;
  }
  if (typeof document === "undefined" || typeof FontFace === "undefined") {
    return false;
  }

  try {
    const bundled = BUNDLED_FONTS[code];
    if (bundled) {
      const resp = await fetch(`${import.meta.env.BASE_URL}fonts/niimbot/${bundled}`, {
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (resp.ok) {
        return registerFontFace(code, resp);
      }
    }

    fontLibraryPromise ??= fetch(FONT_LIBRARY_URL, { signal: AbortSignal.timeout(TIMEOUT_MS) })
      .then((resp) => resp.json())
      .then((body) => new Map(FontLibrarySchema.parse(body).map((f) => [f.code, f.path])));
    const url = (await fontLibraryPromise).get(code);
    if (!url) {
      return false;
    }
    const resp = await fetch(url, { signal: AbortSignal.timeout(30000) });
    if (!resp.ok) {
      return false;
    }
    return registerFontFace(code, resp);
  } catch {
    return false;
  }
}

async function loadTemplateFonts(template: NiimbotCloudTemplate): Promise<void> {
  const codes = new Set<string>();
  for (const element of template.elements) {
    const code = element.fontFamily ?? element.fontCode;
    if (code) {
      codes.add(code);
    }
    for (const cell of element.cells ?? []) {
      if (cell.fontFamily) {
        codes.add(cell.fontFamily);
      }
    }
  }
  await Promise.all([...codes].map(loadNiimbotFont));
}

function fontFamilyFor(code: string | undefined): string | undefined {
  return code && loadedFontCodes.has(code) ? code : undefined;
}

function userAgent(): string {
  return `OS/Android AppVersionName/6.7.4 DeviceId/niimblue referer/CP001Mobile`;
}

async function postJson<T>(path: string, body: unknown, token?: string): Promise<T> {
  const resp = await fetch(`${API_BASE}${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "niimbot-user-agent": userAgent(),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });

  if (!resp.ok) {
    throw new Error(`print.niimbot.com ${path} returned HTTP ${resp.status}`);
  }

  return (await resp.json()) as T;
}

export async function niimbotCloudLogin(account: string, password: string): Promise<string> {
  const body = await postJson<unknown>("/oauth/password", { account, password });
  const parsed = await LoginResponseSchema.parseAsync(body);
  cachedToken = parsed.data.accessToken;
  return cachedToken;
}

export async function niimbotIndustryTemplates(width: number, height: number, page = 1, limit = 20): Promise<NiimbotCloudTemplate[]> {
  const body = await postJson<unknown>("/industryTemplate/page", { languageCode: "en", width, height, page, limit });
  const parsed = await IndustryPageResponseSchema.parseAsync(body);
  return parsed.data.list;
}

export async function niimbotCloudMyTemplates(token?: string): Promise<NiimbotCloudTemplate[]> {
  const authToken = token ?? cachedToken;

  if (!authToken) {
    throw new Error("Not logged in to NIIMBOT cloud");
  }

  const result: NiimbotCloudTemplate[] = [];
  let page = 1;
  const limit = 100;

  for (;;) {
    const body = await postJson<unknown>("/template/myList", { limit, page }, authToken);
    const parsed = await MyListResponseSchema.parseAsync(body);
    result.push(...parsed.data.list);

    if (result.length >= parsed.data.total || parsed.data.list.length === 0) {
      return result;
    }

    page++;
  }
}

function formatNiimbotDate(timestamp: number, format: string): string {
  const d = new Date(timestamp);
  const pad = (n: number) => String(n).padStart(2, "0");

  return format
    .replace(/yyyy/g, String(d.getFullYear()))
    .replace(/MM/g, pad(d.getMonth() + 1))
    .replace(/dd/g, pad(d.getDate()))
    .replace(/HH/g, pad(d.getHours()))
    .replace(/mm/g, pad(d.getMinutes()))
    .replace(/ss/g, pad(d.getSeconds()));
}

function toLabelProps(template: NiimbotCloudTemplate, dpmm: number): LabelProps {
  let printDirection: PrintDirection = template.rotate % 180 === 90 ? "left" : "top";
  let width = template.width;
  let height = template.height;

  if (template.canvasRotate % 180 === 90) {
    printDirection = printDirection === "top" ? "left" : "top";
    width = template.height;
    height = template.width;
  }

  const props: LabelProps = {
    width,
    height,
    unit: "mm",
    dpmm,
    printDirection,
    title: template.name,
    shape: "rounded_rect",
    inputAreas: [],
  };

  if (template.paperType !== undefined && (Object.values(LabelType) as number[]).includes(template.paperType)) {
    props.labelType = template.paperType as LabelType;
  }

  if (template.barcode) {
    props.barcode = template.barcode;
  }

  return props;
}

function elementBox(element: z.infer<typeof NiimbotElementSchema>, dpmm: number, template: NiimbotCloudTemplate) {
  let { x, y, width, height } = element;
  let angle = element.rotate;

  // canvasRotate templates store element coordinates in the unrotated
  // (width x height) space; the label itself is printed rotated.
  if (template.canvasRotate % 180 === 90) {
    const newX = template.height - y - height;
    const newY = x;
    x = newX;
    y = newY;
    width = element.height;
    height = element.width;
    angle += 90;
  }

  return {
    left: x * dpmm,
    top: y * dpmm,
    width: Math.max(width * dpmm, 1),
    height: Math.max(height * dpmm, 1),
    angle,
  };
}

function makeLine(left: number, top: number, width: number, height: number, strokeWidth: number, angle = 0): fabric.Polyline {
  // Polyline points are relative to the object's left/top.
  return new fabric.Polyline(
    [
      { x: 0, y: 0 },
      { x: width, y: height },
    ],
    { ...OBJECT_DEFAULTS_VECTOR, left, top, strokeWidth, angle },
  );
}

/** Fetch a remote image as a data URL: keeps the canvas untainted and saved labels work offline. */
async function fetchImage(url: string, boxWidth: number, boxHeight: number): Promise<string> {
  const resp = await fetch(url, { signal: AbortSignal.timeout(30000) });
  if (!resp.ok) {
    throw new Error(`Image request returned HTTP ${resp.status}`);
  }

  const blob = await resp.blob();
  if (!blob.type.startsWith("image/")) {
    throw new Error(`Not an image: ${blob.type}`);
  }

  const dataUrl = await FileUtils.blobToDataUrl(blob);
  const image = await fabric.util.loadImage(dataUrl);
  // originals can be huge, twice the printed size is plenty; per axis, scaleX/scaleY restore the box
  const width = Math.min(image.naturalWidth, Math.ceil(boxWidth * 2));
  const height = Math.min(image.naturalHeight, Math.ceil(boxHeight * 2));

  if (width === image.naturalWidth && height === image.naturalHeight) {
    return dataUrl;
  }

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d")!;
  context.imageSmoothingQuality = "high";
  context.drawImage(image, 0, 0, width, height);
  return canvas.toDataURL("image/png");
}

/** Returns false if the element's image could not be loaded. */
async function addElement(canvas: fabric.Canvas, template: NiimbotCloudTemplate, element: z.infer<typeof NiimbotElementSchema>, dpmm: number) {
  const box = elementBox(element, dpmm, template);

  switch (element.type) {
    case "text":
    case "date":
    case "serial": {
      let text = element.value ?? "";

      if (element.type === "date" && text) {
        const ts = Number(text);
        if (!Number.isNaN(ts)) {
          text = formatNiimbotDate(ts, element.dateFormat ?? element.timeFormat ?? "yyyy-MM-dd");
        }
      }

      const fontFamily = fontFamilyFor(element.fontFamily ?? element.fontCode);
      const obj = new TextboxExt(text, {
        ...OBJECT_DEFAULTS_TEXT,
        ...(fontFamily ? { fontFamily } : {}),
        left: box.left,
        top: box.top,
        width: box.width,
        angle: box.angle,
        originX: "left",
        originY: "top",
        textAlign: element.textAlignHorizonral === 2 ? "right" : element.textAlignHorizonral === 1 ? "center" : "left",
        fontSize: element.fontSize ? element.fontSize * dpmm : undefined,
      });
      canvas.add(obj);
      break;
    }
    case "qrcode": {
      const obj = new QRCode({
        text: element.value ?? "",
        left: box.left,
        top: box.top,
        width: box.width,
        height: box.height,
        angle: box.angle,
        originX: "left",
        originY: "top",
      });
      canvas.add(obj);
      break;
    }
    case "line": {
      canvas.add(makeLine(box.left, box.top, box.width, box.height, (element.lineWidth ?? 0.2) * dpmm, box.angle));
      break;
    }
    case "barcode": {
      const obj = new Barcode({
        text: element.value ?? "",
        encoding: "CODE128",
        printText: (element.textHeight ?? 0) > 0,
        fontSize: element.fontSize ? element.fontSize * dpmm : 12,
        fontFamily: OBJECT_DEFAULTS_TEXT.fontFamily,
        left: box.left,
        top: box.top,
        width: box.width,
        height: box.height,
        angle: box.angle,
        originX: "left",
        originY: "top",
      });
      canvas.add(obj);
      break;
    }
    case "datamatrix":
    case "dataMatrix": {
      const obj = new DataMatrix({
        text: element.value ?? "",
        rectangular: false,
        encoding: "utf-8",
        eci: false,
        gs1: false,
        left: box.left,
        top: box.top,
        width: box.width,
        height: box.height,
        angle: box.angle,
        originX: "left",
        originY: "top",
      });
      canvas.add(obj);
      break;
    }
    case "graph": {
      // graphType: 1 = circular, 2 = ellipse, 3 = rectangle, 4 = rounded rectangle, 5 = line
      const strokeWidth = (element.lineWidth ?? 0.2) * dpmm;

      if (element.graphType === 1) {
        canvas.add(
          new fabric.Circle({
            ...OBJECT_DEFAULTS_VECTOR,
            left: box.left,
            top: box.top,
            radius: Math.min(box.width, box.height) / 2,
            strokeWidth,
            angle: box.angle,
            originX: "left",
            originY: "top",
          }),
        );
      } else if (element.graphType === 2) {
        canvas.add(
          new fabric.Ellipse({
            ...OBJECT_DEFAULTS_VECTOR,
            left: box.left,
            top: box.top,
            rx: box.width / 2,
            ry: box.height / 2,
            strokeWidth,
            angle: box.angle,
            originX: "left",
            originY: "top",
          }),
        );
      } else if (element.graphType === 5) {
        canvas.add(makeLine(box.left, box.top, box.width, box.height, strokeWidth, box.angle));
      } else {
        // 3 = rectangle, 4 = rounded rectangle (default: rectangle)
        const radius = element.graphType === 4 ? Math.min(box.width, box.height) / 6 : (element.cornerRadius ?? 0) * dpmm;
        canvas.add(
          new fabric.Rect({
            ...OBJECT_DEFAULTS_VECTOR,
            left: box.left,
            top: box.top,
            width: box.width,
            height: box.height,
            rx: radius,
            ry: radius,
            strokeWidth,
            angle: box.angle,
            originX: "left",
            originY: "top",
          }),
        );
      }
      break;
    }
    case "rectangle": {
      canvas.add(
        new fabric.Rect({
          ...OBJECT_DEFAULTS_VECTOR,
          left: box.left,
          top: box.top,
          width: box.width,
          height: box.height,
          strokeWidth: (element.lineWidth ?? 0.2) * dpmm,
          angle: box.angle,
          originX: "left",
          originY: "top",
        }),
      );
      break;
    }
    case "circle": {
      canvas.add(
        new fabric.Circle({
          ...OBJECT_DEFAULTS_VECTOR,
          left: box.left,
          top: box.top,
          radius: Math.min(box.width, box.height) / 2,
          strokeWidth: (element.lineWidth ?? 0.2) * dpmm,
          angle: box.angle,
          originX: "left",
          originY: "top",
        }),
      );
      break;
    }
    case "ellipse": {
      canvas.add(
        new fabric.Ellipse({
          ...OBJECT_DEFAULTS_VECTOR,
          left: box.left,
          top: box.top,
          rx: box.width / 2,
          ry: box.height / 2,
          strokeWidth: (element.lineWidth ?? 0.2) * dpmm,
          angle: box.angle,
          originX: "left",
          originY: "top",
        }),
      );
      break;
    }
    case "table": {
      const rows = element.row ?? 0;
      const cols = element.column ?? 0;
      const rowHeights = element.rowHeight ?? [];
      const colWidths = element.columnWidth ?? [];
      const strokeWidth = (element.lineWidth ?? 0.2) * dpmm;

      // grid lines
      let yOffset = 0;
      for (let r = 0; r < rows; r++) {
        canvas.add(makeLine(box.left, box.top + yOffset * dpmm, box.width, 0, strokeWidth));
        yOffset += rowHeights[r] ?? 0;
      }
      canvas.add(makeLine(box.left, box.top + box.height, box.width, 0, strokeWidth));

      let xOffset = 0;
      for (let c = 0; c < cols; c++) {
        canvas.add(makeLine(box.left + xOffset * dpmm, box.top, 0, box.height, strokeWidth));
        xOffset += colWidths[c] ?? 0;
      }
      canvas.add(makeLine(box.left + box.width, box.top, 0, box.height, strokeWidth));

      // cell texts
      let cellIndex = 0;
      yOffset = 0;
      for (let r = 0; r < rows; r++) {
        const rowH = rowHeights[r] ?? 0;
        let xCell = 0;
        for (let c = 0; c < cols; c++) {
          const cell = element.cells?.[cellIndex++];
          const colW = colWidths[c] ?? 0;

          if (cell?.value) {
            const obj = new TextboxExt(cell.value, {
              ...OBJECT_DEFAULTS_TEXT,
              left: box.left + xCell * dpmm,
              top: box.top + yOffset * dpmm,
              width: colW * dpmm,
              originX: "left",
              originY: "top",
              textAlign: cell.textAlignHorizonral === 2 ? "right" : cell.textAlignHorizonral === 1 ? "center" : "left",
              ...(fontFamilyFor(cell.fontFamily) ? { fontFamily: fontFamilyFor(cell.fontFamily) } : {}),
              fontSize: cell.fontSize ? cell.fontSize * dpmm : undefined,
            });
            canvas.add(obj);
          }

          xCell += colW;
        }
        yOffset += rowH;
      }
      break;
    }
    case "image": {
      const url = element.imageUrl || (element.imageData ? `data:image/png;base64,${element.imageData}` : undefined);

      if (!url) {
        break;
      }

      try {
        const src = url.startsWith("data:") ? url : await fetchImage(url, box.width, box.height);
        const img = await fabric.FabricImage.fromURL(src);
        img.set({
          left: box.left,
          top: box.top,
          angle: box.angle,
          originX: "left",
          originY: "top",
          scaleX: box.width / (img.width ?? box.width),
          scaleY: box.height / (img.height ?? box.height),
        });
        canvas.add(img);
      } catch (e) {
        console.warn("Failed to load cloud template image", url, e);
        return false;
      }
      break;
    }
    default:
      console.warn("Unsupported NIIMBOT cloud element type", element.type);
  }
}

export async function niimbotTemplateToExported(template: NiimbotCloudTemplate, dpmm: number): Promise<ExportedLabelTemplate> {
  await loadTemplateFonts(template);
  const label = toLabelProps(template, dpmm);
  const pxSize = {
    width: Math.max(Math.floor(label.width * dpmm), 1),
    height: Math.max(Math.floor(label.height * dpmm), 1),
  };
  const canvas = new fabric.Canvas(undefined, { width: pxSize.width, height: pxSize.height });

  let failedImages = 0;
  for (const element of template.elements) {
    if ((await addElement(canvas, template, element, dpmm)) === false) {
      failedImages++;
    }
  }

  if (failedImages > 0) {
    Toasts.error(get(tr)("cloud_templates.images_failed").replace("{count}", String(failedImages)));
  }

  const exported: ExportedLabelTemplate = {
    canvas: canvas.toJSON(),
    label,
    tags: [],
    title: template.name,
    timestamp: Date.now(),
  };

  canvas.dispose();
  return exported;
}
