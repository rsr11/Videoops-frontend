export const formats = [
  { label: 'Landscape', ratio: '16:9', width: 1280, height: 720 },
  { label: 'Square', ratio: '1:1', width: 720, height: 720 },
  { label: 'Vertical', ratio: '9:16', width: 720, height: 1280 },
] as const;

export type Format = (typeof formats)[number];

// Normalized source rectangle for scale-to-fill followed by a centered crop.
export function centerCrop(w: number, h: number, format: Format) {
  if (!(w > 0 && h > 0)) throw new RangeError('Source dimensions must be positive');
  const relative = format.width / format.height / (w / h);
  const width = Math.min(1, relative);
  const height = Math.min(1, 1 / relative);
  return { x: (1 - width) / 2, y: (1 - height) / 2, width, height };
}

export function clock(value: number) {
  const seconds = Math.max(0, Math.floor(value));
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
}
