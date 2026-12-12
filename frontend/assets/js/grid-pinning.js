/** Pin a visible prefix while leaving space to scroll the remaining columns. */
export function gridPinning(order, widths, requested, viewportWidth, reserve = 100) {
  const limit = Math.min(order.length, Math.max(0, Math.trunc(Number(requested) || 0)));
  const offsets = Array(widths.length).fill(null);
  let count = 0, used = 0;
  for (const id of order.slice(0, limit)) {
    const width = Math.max(0, Number(widths[id]) || 0);
    // A previously widened first column can be larger than the whole phone.
    // Suspend its pin instead of covering every moving column; the requested
    // prefix remains saved and is restored when the viewport is wide enough.
    if (used + width > Math.max(0, viewportWidth - reserve)) break;
    offsets[id] = used;
    used += width;
    count++;
  }
  return { count, offsets };
}
