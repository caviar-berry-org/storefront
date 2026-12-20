export function shiftDate(day: string, offset: number) {
  return new Date(Date.parse(day) + 86400000 * offset)
    .toISOString()
    .slice(0, 10);
}
export function dayDistance(first: string, last: string) {
  return (Date.parse(last) - Date.parse(first)) / 86400000;
}
