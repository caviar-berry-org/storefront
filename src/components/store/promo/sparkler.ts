type Context = CanvasRenderingContext2D;
export function sparkler(night: boolean) {
  let seed = 250126;
  const rand = () =>
    (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
  const sparks = Array.from({ length: 72 }, (_, i) => ({
    angle: rand() * Math.PI * 2,
    reach: 9 + Math.pow(rand(), 1.3) * 27,
    span: 0.48 + rand() * 0.67,
    phase: rand(),
    length: 1 + rand() * 6,
    thick: 0.38 + rand() * 0.7,
    star: i % 7 === 0,
  }));
  function dot(
    c: Context,
    x: number,
    y: number,
    r: number,
    col: string | CanvasGradient,
  ) {
    c.fillStyle = col;
    c.beginPath();
    c.arc(x, y, r, 0, Math.PI * 2);
    c.fill();
  }
  function line(
    c: Context,
    x: number,
    y: number,
    x2: number,
    y2: number,
    width: number,
    color: string,
  ) {
    c.strokeStyle = color;
    c.lineWidth = width;
    c.beginPath();
    c.moveTo(x, y);
    c.lineTo(x2, y2);
    c.stroke();
  }
  function sparkle(c: Context, t: number, night: boolean) {
    c.lineCap = "round";
    const x = 39,
      y = 37;
    const wire = night ? "#ab8b5a" : "#826038";
    line(c, x, y, 81, 73, 1.12, wire);
    line(c, x, y, 62, 56.6, 2.9, night ? "#977046" : "#725136");
    line(c, x - 1, y - 1, 54, 50, 1.2, "#ffcd7b");
    for (let j = 0; j < 16; j++)
      dot(c, x + 1.42 * j, y + 1.21 * j, 0.8, j % 3 ? "#c38842" : "#f1d58d");
    const aura = c.createRadialGradient(x, y, 0, x, y, 34);
    aura.addColorStop(0, night ? "#fff4b7" : "#ffeebe");
    aura.addColorStop(0.17, night ? "#ffa42677" : "#e7911744");
    aura.addColorStop(0.52, "#ffb43220");
    aura.addColorStop(1, "#ffd34e00");
    dot(c, x, y, 34, aura);
    for (const a of sparks) {
      const k = (t / a.span + a.phase) % 1,
        angle = a.angle + Math.floor(t / a.span + a.phase) * 2.39;
      const dx = Math.cos(angle),
        dy = Math.sin(angle);
      const r = 1 + a.reach * (1 - (1 - k) ** 1.7),
        px = x + r * dx,
        py = y + r * dy + k * k * 5;
      const ray = Math.min(r, a.length * (1 - k) + 0.4);
      c.globalAlpha = Math.min(1, k * 12) * (1 - k * k) * 0.98;
      line(
        c,
        px,
        py,
        px - ray * dx,
        py - ray * dy - k,
        a.thick,
        night ? "#ffba51" : "#ae6313",
      );
      dot(c, px, py, a.thick * 0.89, night ? "#fffbd6" : "#d99026");
      if (a.star && k > 0.25) {
        const arm = 2.8 * Math.sin(((k - 0.25) / 0.75) * Math.PI);
        line(
          c,
          px - arm,
          py,
          px + arm,
          py,
          0.68,
          night ? "#ffe9af" : "#b07628",
        );
        line(
          c,
          px,
          py - arm,
          px,
          py + arm,
          0.68,
          night ? "#fffad1" : "#e19522",
        );
      }
    }
    c.globalAlpha = 1;
    const pulse = 1 + 0.08 * Math.sin(t * 5) + 0.05 * Math.sin(t * 8);
    dot(c, x, y, 5 * pulse, "#ffba4d88");
    dot(c, x, y, 3.1 * pulse, "#ffdf83");
    dot(c, x, y, 1.95 * pulse, "#fffef1");
  }

  return (c: Context, t: number, w: number, h: number) => {
    c.save();
    c.scale(w / 94, h / 78);
    sparkle(c, t, night);
    c.restore();
  };
}
