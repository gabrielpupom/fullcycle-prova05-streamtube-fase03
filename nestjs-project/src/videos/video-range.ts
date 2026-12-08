/** Returns a normalized single range, null to ignore the field, or false for 416. */
export function videoRange(
  header: string | undefined,
  size: number,
): string | null | false {
  const match = /^bytes=(\d*)-(\d*)$/i.exec(header?.trim() ?? '');
  if (!match || (!match[1] && !match[2])) return null;

  if (match[1]) {
    const start = Number(match[1]);
    const end = match[2] ? Number(match[2]) : size - 1;
    if (match[2] && start > end) return null;
    if (start >= size) return false;
    return `bytes=${start}-${Math.min(end, size - 1)}`;
  }

  const suffix = Number(match[2]);
  if (!suffix) return false;
  return `bytes=${Math.max(size - suffix, 0)}-${size - 1}`;
}
