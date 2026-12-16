// A scroll position is continuous. A vertical page index is discrete and zero-based.
export function fraction(value: number, end: number) {
  return end > 0 ? Math.max(0, Math.min(1, value / end)) : 0;
}

export function pageAt(ratio: number, pages: number) {
  return Math.round(fraction(ratio, 1) * Math.max(0, pages - 1));
}

export function scrollProgress(y: number, content: number, viewport: number) {
  if (!content || !viewport) return 0;
  return content <= viewport ? 1 : fraction(y, content - viewport);
}

// In a Japanese right-to-left spread a rightward swipe advances one page.
export function pageSwipe(dx: number, dy: number) {
  return Math.abs(dx) >= 40 && Math.abs(dx) > 1.5 * Math.abs(dy) ? Math.sign(dx) : 0;
}
