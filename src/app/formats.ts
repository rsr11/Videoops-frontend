export const formats = [
  { label: 'Landscape', ratio: '16:9', width: 1280, height: 720 },
  { label: 'Square', ratio: '1:1', width: 720, height: 720 },
  { label: 'Vertical', ratio: '9:16', width: 720, height: 1280 },
] as const;

export type Format = (typeof formats)[number];

// Normalized source rectangle for scale-to-fill followed by a crop. position is the API's
// cropPosition: 0 = left/top, 50 = center, 100 = right/bottom (like CSS object-position).
export function centerCrop(w: number, h: number, format: Format, position = 50) {
  if (!(w > 0 && h > 0)) throw new RangeError('Source dimensions must be positive');
  const relative = format.width / format.height / (w / h);
  const width = Math.min(1, relative);
  const height = Math.min(1, 1 / relative);
  const at = clampPosition(position) / 100;
  return { x: (1 - width) * at, y: (1 - height) * at, width, height };
}

// The API takes whole numbers from 0 to 100.
export const clampPosition = (position: number) => Math.min(100, Math.max(0, Math.round(position)));

// The direction a crop can move in; '' when (almost) nothing is cropped.
export function cropAxis(box: { width: number; height: number }) {
  if (box.width < 0.995) return 'x';
  return box.height < 0.995 ? 'y' : '';
}

// New position after dragging the box by some pixels. room: how far it can travel in total.
export const dragPosition = (from: number, distance: number, room: number) =>
  room > 0 ? clampPosition(from + (distance / room) * 100) : from;

export function clock(value: number) {
  const seconds = Math.max(0, Math.floor(value));
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
}
