/**
 * A film length for people. Whole minutes read "120 phút"; a fraction of a minute is turned into seconds, so
 * 5.34 reads "5 phút 20 giây" (not "5.34 phút", which nobody says aloud). Empty text when there is no length.
 */
export function formatDurationMinutes(minutes: number | string | null | undefined): string {
  const parts = durationParts(minutes);
  if (!parts) return '';
  const { wholeMinutes, seconds } = parts;

  if (seconds === 0) return `${wholeMinutes} phút`;
  if (wholeMinutes === 0) return `${seconds} giây`;
  return `${wholeMinutes} phút ${seconds} giây`;
}

/**
 * A film length in a small space (the picture of a film on the booking page): minutes and seconds as "5:20", the same
 * rounding as formatDurationMinutes (5.34 → "5:20", 120 → "120:00"). Empty text when there is no length.
 */
export function formatDurationClock(minutes: number | string | null | undefined): string {
  const parts = durationParts(minutes);
  if (!parts) return '';
  return `${parts.wholeMinutes}:${String(parts.seconds).padStart(2, '0')}`;
}

/** Whole minutes and the seconds left over, rounded to the second; null when there is no length */
function durationParts(minutes: number | string | null | undefined): { wholeMinutes: number; seconds: number } | null {
  const value = Number(minutes);
  if (!Number.isFinite(value) || value <= 0) return null;
  const totalSeconds = Math.round(value * 60);
  return { wholeMinutes: Math.floor(totalSeconds / 60), seconds: totalSeconds % 60 };
}
