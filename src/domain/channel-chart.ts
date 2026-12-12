import type { ChannelShare } from "./analytics-window.ts";
import { compactChartHeight, niceScale, plotBox, tickLabel } from "./chart.ts";

export type ChannelMetric = "orders" | "paid";

export function channelChartModel(
  rows: readonly ChannelShare[],
  containerWidth: number,
  metric: ChannelMetric = "orders",
) {
  const value = (row: ChannelShare) =>
    metric === "orders" ? row.count : row.total / 100;
  const peak = Math.max(0, ...rows.map(value));
  const scale = niceScale(Math.max(2, Math.ceil(peak)));
  const axisHeight = compactChartHeight - 18;
  const axis = plotBox(containerWidth, axisHeight, scale.values);
  const minPitch = Math.max(
    92,
    ...rows.map((row) => tickLabel(value(row)).length * 8 + 34),
  );
  const width = Math.max(
    containerWidth,
    axis.left + 16 + minPitch * rows.length,
  );
  const plot = {
    ...plotBox(width, axisHeight, scale.values),
    top: axis.top + 14,
  };
  const y = (amount: number) =>
    plot.bottom - (amount / scale.ceiling) * (plot.bottom - plot.top);
  const pitch = (plot.right - plot.left) / Math.max(1, rows.length);
  const barWidth = Math.min(92, pitch * 0.68);

  return {
    width,
    height: compactChartHeight,
    plot,
    pitch,
    ticks: scale.values.map((amount) => ({
      value: amount,
      label: tickLabel(amount),
      y: y(amount),
    })),
    columns: rows.map((row, index) => {
      const amount = value(row);
      const center = plot.left + (index + 0.5) * pitch;
      const barTop = y(amount);
      return {
        row,
        center,
        x: center - barWidth / 2,
        y: barTop,
        width: barWidth,
        height: plot.bottom - barTop,
        intensity: peak > 0 ? amount / peak : 0,
      };
    }),
    empty: peak === 0,
  };
}
