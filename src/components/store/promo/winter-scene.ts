import { sparkler } from "./sparkler";
type Context = CanvasRenderingContext2D;
export type Effect = "lights" | "spark" | "snow" | "field";

function garland(day: boolean) {
  const bulb = document.createElement("canvas");
  bulb.width = bulb.height = 48;
  const ctx = bulb.getContext("2d");
  if (!ctx) return;
  const glow = ctx.createRadialGradient(24, 24, 0, 24, 24, 24);
  glow.addColorStop(0, "#fff8cf");
  glow.addColorStop(0.13, day ? "#ffcd62" : "#ffe3a0");
  glow.addColorStop(0.24, day ? "#d8861fca" : "#f8ae47a3");
  glow.addColorStop(0.55, "#ffb33f30");
  glow.addColorStop(1, "#ffb33f00");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 48, 48);
  return (c: Context, t: number, w: number) => {
    const step = w / 4;
    c.beginPath();
    c.moveTo(0, 12);
    for (let i = 0; i < 4; i++)
      c.quadraticCurveTo((i + 0.5) * step, 34, (i + 1) * step, 12);
    c.lineWidth = 1;
    c.strokeStyle = "#b18a4277";
    c.stroke();
    const count = w <= 760 ? 32 : 64;
    for (let i = 0; i < count; i++) {
      const u = ((i + 0.45) * 4) / count;
      const f = u % 1,
        x = u * step,
        y = 12 + 44 * f * (1 - f);
      const wave = Math.sin(t * (1.75 + (i % 5) * 0.19) + i * 2.4);
      c.globalAlpha = 0.54 + 0.46 * wave;
      c.drawImage(bulb, x - 12, y - 12, 24, 24);
    }
    c.globalAlpha = 1;
  };
}

function snowfall(field: boolean) {
  const crystal = new Path2D();
  for (let i = 0; i < 6; i++) {
    const dx = Math.cos((i * Math.PI) / 3),
      dy = Math.sin((i * Math.PI) / 3);
    crystal.moveTo(0, 0);
    crystal.lineTo(dx, dy);
    crystal.moveTo(0.8 * dx - 0.24 * dy, 0.8 * dy + 0.24 * dx);
    crystal.lineTo(0.53 * dx, 0.53 * dy);
    crystal.lineTo(0.8 * dx + 0.24 * dy, 0.8 * dy - 0.24 * dx);
  }
  const flakes = Array.from({ length: field ? 88 : 36 }, () => ({
    x: Math.random(),
    y: Math.random(),
    v: 0.65 + Math.random() * 0.72,
    size: 0.48 + Math.random() ** 3 * 1.72,
    opacity: 0.4 + 0.58 * Math.random(),
    phase: Math.random() * Math.PI * 2,
    sway: 4 + Math.random() * 10,
  }));
  return (c: Context, t: number, w: number, h: number) => {
    const count = field
      ? Math.min(
          88,
          Math.max(16, Math.round((w * h) / (w > 1000 ? 17500 : 22000))),
        )
      : 36;
    for (let i = 0; i < count; i++) {
      const f = flakes[i]!;
      const v = (f.y + t * (field ? 0.024 + 0.017 * f.v : f.v * 0.078)) % 1;
      const x =
        f.x * w +
        f.sway * Math.sin(f.phase + t * (field ? 0.49 : 0.85) + v * 3);
      const y = (field ? v : v * 0.51 + v * v * 0.49) * h;
      if (!field && y < 45 && x < 115) continue;
      const alpha =
        f.opacity *
        (field
          ? Math.min(1, v * 10, (1 - v) * 10) * 0.36
          : Math.min(1, y / 12, x / 15, (w - x) / 15) * (1 - v) ** 1.37 * 0.83);
      if (alpha < 0.035) continue;
      const r = field
        ? (3 + f.size * 2.2) * (w < 700 ? 0.8 : 1)
        : Math.min(1.12, Math.max(0.83, w / 288)) * (4.5 + f.size * 1.9);
      c.save();
      c.translate(x, y);
      c.rotate(t * 0.22 + f.phase);
      c.scale(r, r);
      c.globalAlpha = alpha;
      c.strokeStyle = field ? "#689fc7" : "#fff9e8";
      c.lineCap = "round";
      c.lineWidth = (0.65 + 0.13 * f.size) / r;
      c.stroke(crystal);
      c.restore();
    }
  };
}

export function scene(canvas: HTMLCanvasElement, effect: Effect) {
  const c = canvas.getContext("2d");
  if (!c) return;
  const paint =
    effect === "spark"
      ? sparkler(!!canvas.closest("section"))
      : effect === "lights"
        ? garland(!!canvas.closest("main"))
        : snowfall(effect === "field");
  if (!paint) return;
  return (time: number) => {
    const w = canvas.clientWidth,
      h = canvas.clientHeight;
    if (!w || !h) return;
    const ratio = Math.min(effect === "field" ? 1.25 : 2, devicePixelRatio);
    if (
      canvas.width !== Math.round(w * ratio) ||
      canvas.height !== Math.round(h * ratio)
    ) {
      canvas.width = Math.round(w * ratio);
      canvas.height = Math.round(h * ratio);
      c.setTransform(ratio, 0, 0, ratio, 0, 0);
    }
    c.clearRect(0, 0, w, h);
    paint(c, time, w, h);
  };
}
