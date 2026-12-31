import {
  Component,
  DestroyRef,
  ElementRef,
  afterRenderEffect,
  computed,
  inject,
  input,
  output,
  signal,
  viewChild,
  viewChildren,
} from '@angular/core';
import { centerCrop, clock, cropAxis, dragPosition, formats, type Format } from '../formats';
import { presetLabel, type VideoPreset } from '../workspace/workspace.models';

const shapes: Record<VideoPreset, Format> = {
  LANDSCAPE: formats[0],
  SQUARE: formats[1],
  VERTICAL: formats[2],
};

// One chosen video with a movable crop box per format. Works on the local file; nothing is
// uploaded. A single hidden player draws the same frame for every format.
@Component({
  selector: 'vo-crop-preview',
  templateUrl: './crop-preview.html',
  styleUrl: './crop-preview.css',
})
export class CropPreview {
  readonly url = input.required<string>();
  readonly name = input.required<string>();
  readonly presets = input.required<VideoPreset[]>();
  readonly positions = input.required<Partial<Record<VideoPreset, number>>>();
  readonly moved = output<{ preset: VideoPreset; position: number }>();
  readonly unreadable = output<void>();

  private readonly video = viewChild.required<ElementRef<HTMLVideoElement>>('video');
  private readonly canvases = viewChildren<ElementRef<HTMLCanvasElement>>('frame');
  readonly size = signal<{ width: number; height: number } | null>(null);
  readonly failed = signal(false);
  readonly duration = signal(0);
  readonly time = signal(0);
  readonly drawn = signal(0); // Goes up when a new frame is ready to draw.
  readonly dragging = signal<VideoPreset | ''>('');
  readonly clock = clock;
  private seekTo?: number;
  private drag?: { at: number; from: number; room: number };

  readonly aspect = computed(() => {
    const size = this.size();
    return size ? size.width / size.height : 1;
  });
  readonly canvasHeight = computed(() => Math.round(480 / this.aspect()));
  readonly crops = computed(() => {
    const size = this.size();
    if (!size) return [];
    return this.presets().map((preset) => {
      const position = this.positions()[preset] ?? 50;
      const box = centerCrop(size.width, size.height, shapes[preset], position);
      const axis = cropAxis(box);
      const [start, end] = axis === 'y' ? ['top', 'bottom'] : ['left', 'right'];
      return {
        preset,
        label: presetLabel(preset),
        position,
        box,
        axis,
        start,
        end,
        text: position === 50 ? 'Center' : `${position}% from the ${start}`,
      };
    });
  });

  constructor() {
    // Draw after every new frame, and when a format is added.
    afterRenderEffect(() => {
      this.drawn();
      const video = this.video().nativeElement;
      if (video.readyState < 2) return;
      for (const { nativeElement: canvas } of this.canvases())
        canvas.getContext('2d')?.drawImage(video, 0, 0, canvas.width, canvas.height);
    });
    // Let go of the file, so its object URL can be released.
    inject(DestroyRef).onDestroy(() => {
      const video = this.video().nativeElement;
      video.removeAttribute('src');
      video.load();
    });
  }

  loaded() {
    const video = this.video().nativeElement;
    if (!video.videoWidth || !video.videoHeight) return this.fail();
    this.size.set({ width: video.videoWidth, height: video.videoHeight });
    if (Number.isFinite(video.duration)) this.duration.set(video.duration);
    // The very first frame is often black.
    this.seek(Math.min(1, this.duration() / 10));
  }

  fail() {
    this.failed.set(true);
    this.unreadable.emit();
  }

  // While one seek is running, only the latest request is kept, so dragging stays smooth.
  seek(time: number) {
    this.time.set(time);
    const video = this.video().nativeElement;
    if (video.seeking) this.seekTo = time;
    else video.currentTime = time;
  }

  seeked() {
    this.drawn.update((n) => n + 1);
    if (this.seekTo === undefined) return;
    this.video().nativeElement.currentTime = this.seekTo;
    this.seekTo = undefined;
  }

  grab(event: PointerEvent, crop: ReturnType<typeof this.crops>[number]) {
    if (!crop.axis || event.button !== 0) return;
    const box = event.currentTarget as HTMLElement;
    const frame = box.parentElement!;
    box.setPointerCapture(event.pointerId);
    this.dragging.set(crop.preset);
    this.drag =
      crop.axis === 'x'
        ? {
            at: event.clientX,
            from: crop.position,
            room: frame.clientWidth * (1 - crop.box.width),
          }
        : {
            at: event.clientY,
            from: crop.position,
            room: frame.clientHeight * (1 - crop.box.height),
          };
  }

  pull(event: PointerEvent, crop: ReturnType<typeof this.crops>[number]) {
    if (!this.drag || this.dragging() !== crop.preset) return;
    const { at, from, room } = this.drag;
    const distance = (crop.axis === 'x' ? event.clientX : event.clientY) - at;
    this.move(crop.preset, dragPosition(from, distance, room));
  }

  release() {
    this.drag = undefined;
    this.dragging.set('');
  }

  // Sliders go up with the up arrow, but here a higher number is further down.
  key(event: KeyboardEvent, crop: ReturnType<typeof this.crops>[number]) {
    const step = { ArrowUp: -1, ArrowDown: 1, PageUp: -10, PageDown: 10 }[event.key];
    if (crop.axis !== 'y' || !step) return;
    event.preventDefault();
    // From the slider itself: quick presses can arrive before the page is drawn again.
    const slider = event.target as HTMLInputElement;
    slider.valueAsNumber += step;
    this.move(crop.preset, slider.valueAsNumber);
  }

  move(preset: VideoPreset, position: number) {
    this.moved.emit({ preset, position });
  }
}
