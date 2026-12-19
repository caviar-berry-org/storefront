export const fullTurn = 2 * Math.PI;

export function cookieSlice(
  rx: number,
  ry: number,
  depth: number,
  start: number,
  angle: number,
) {
  const point = (a: number, drop = 0) =>
    [rx * Math.cos(a), ry * Math.sin(a) + drop].join(" ");
  const arc = (a: number, reverse = false) =>
    `A ${rx} ${ry} 0 0 ${reverse ? 0 : 1} ${point(a, reverse ? depth : 0)}`;
  const end = start + angle;
  const whole = angle >= fullTurn;
  const top = [
    whole ? "M" : "M 0 0 L",
    point(start),
    arc(start + angle / 2),
    arc(end),
    "Z",
  ].join(" ");
  const cut = (a: number) => `M 0 0 L ${point(a)} v ${depth} L 0 ${depth} Z`;
  const cuts = whole
    ? []
    : [
        ...(Math.cos(start) < 0 ? [cut(start)] : []),
        ...(Math.cos(end) > 0 ? [cut(end)] : []),
      ];
  // Only the near half of the ellipse exposes a curved wall.
  const walls: string[] = [];
  for (
    let turn = Math.floor(start / fullTurn) * fullTurn;
    turn < end;
    turn += fullTurn
  ) {
    const from = Math.max(start, turn);
    const to = Math.min(end, turn + Math.PI);
    if (to - from > 1e-9)
      walls.push(`M ${point(from)} ${arc(to)} v ${depth} ${arc(from, true)} Z`);
  }
  return { top, cuts, walls };
}
