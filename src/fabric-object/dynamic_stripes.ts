import * as fabric from "fabric";

const TEMPLATE_RE = /\{[^}]+\}/;

export function isDynamicText(text: string | undefined): boolean {
  return typeof text === "string" && TEMPLATE_RE.test(text);
}

export function isDynamicObject(obj: { text?: unknown; dateTimeLive?: unknown }): boolean {
  return obj.dateTimeLive === true || isDynamicText(typeof obj.text === "string" ? obj.text : undefined);
}

export function drawDynamicStripes(ctx: CanvasRenderingContext2D, obj: fabric.FabricObject): void {
  if ((obj.canvas as any)?.dynamicStripes === false) {
    return;
  }

  if (!isDynamicObject(obj as { text?: unknown; dateTimeLive?: unknown })) {
    return;
  }

  const dim = (obj as any)._getNonTransformedDimensions() as { x: number; y: number } | undefined;

  if (!dim || dim.x <= 0 || dim.y <= 0) {
    return;
  }

  ctx.save();

  ctx.beginPath();
  ctx.rect(-dim.x / 2, -dim.y / 2, dim.x, dim.y);
  ctx.clip();
  ctx.fillStyle = "rgba(128, 128, 128, 0.12)";
  ctx.fillRect(-dim.x / 2, -dim.y / 2, dim.x, dim.y);

  ctx.translate(-dim.x / 2, -dim.y / 2);
  ctx.beginPath();
  ctx.rect(0, 0, dim.x, dim.y);
  ctx.clip();

  ctx.fillStyle = "rgba(128, 128, 128, 0.22)";
  const stripeWidth = 6;
  const step = 12; // stripe width 6 + gap 6

  for (let x = -dim.y; x < dim.x + dim.y; x += step) {
    ctx.beginPath();
    ctx.moveTo(x, dim.y);
    ctx.lineTo(x + stripeWidth, dim.y);
    ctx.lineTo(x + stripeWidth + dim.y, 0);
    ctx.lineTo(x + dim.y, 0);
    ctx.closePath();
    ctx.fill();
  }

  ctx.restore();
}
