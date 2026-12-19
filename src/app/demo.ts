import {
  HostListener,
  Component,
  ElementRef,
  OnDestroy,
  computed,
  signal,
  viewChild,
} from '@angular/core';
import { clock, formats, centerCrop, type Format } from './formats';
import { Icon } from './icons';

@Component({
  selector: 'vo-demo',
  imports: [Icon],
  templateUrl: './demo.html',
  styleUrl: './demo.css',
})
export class Demo implements OnDestroy {
  readonly narrow = signal(window.innerWidth <= 730);
  @HostListener('window:resize')
  resize() {
    this.narrow.set(window.innerWidth <= 730);
    this.paint();
  }

  readonly video = viewChild.required<ElementRef<HTMLVideoElement>>('video');
  readonly square = viewChild.required<ElementRef<HTMLCanvasElement>>('square');
  readonly portrait = viewChild.required<ElementRef<HTMLCanvasElement>>('portrait');
  readonly selected = signal<Format>(formats[2]);
  readonly crop = computed(() => centerCrop(16, 9, this.selected()));
  readonly duration = signal(12);
  readonly time = signal(0);
  readonly playing = signal(false);
  readonly muted = signal(true);
  readonly error = signal(false);
  readonly ready = signal(false);
  readonly formats = formats;
  readonly clock = clock;
  private frameId?: number;

  // All outputs share the same decoder, playback position and audio track.
  paint() {
    const v = this.video().nativeElement;
    if (v.readyState < 2) return;
    if (this.square().nativeElement.offsetWidth > 0) {
      const targets = [this.square().nativeElement, this.portrait().nativeElement];
      targets.forEach((canvas, index) => {
        const box = centerCrop(v.videoWidth, v.videoHeight, formats[index + 1]);
        canvas
          .getContext('2d')
          ?.drawImage(
            v,
            box.x * v.videoWidth,
            box.y * v.videoHeight,
            box.width * v.videoWidth,
            box.height * v.videoHeight,
            0,
            0,
            canvas.width,
            canvas.height,
          );
      });
      this.ready.set(true);
    }
  }

  animate() {
    this.stop();
    this.playing.set(true);
    const v = this.video().nativeElement;
    if (typeof v.requestVideoFrameCallback !== 'function') return;
    const frame = () => {
      if (v.paused) return;
      this.paint();
      this.frameId = v.requestVideoFrameCallback(frame);
    };
    this.frameId = v.requestVideoFrameCallback(frame);
  }

  stop() {
    this.playing.set(false);
    if (this.frameId !== undefined) {
      this.video().nativeElement.cancelVideoFrameCallback(this.frameId);
      this.frameId = undefined;
    }
  }
  sync() {
    const v = this.video().nativeElement;
    this.time.set(v.currentTime);
    if (typeof v.requestVideoFrameCallback !== 'function' || v.paused) this.paint();
  }
  async toggle() {
    const v = this.video().nativeElement;
    if (!v.paused) {
      v.pause();
      return;
    }
    this.error.set(false);
    try {
      await v.play();
    } catch {
      this.error.set(true);
    }
  }
  seek(value: number) {
    const v = this.video().nativeElement;
    if (!v.readyState) return;
    v.currentTime = value;
    this.time.set(value);
  }
  pause() {
    this.video().nativeElement.pause();
  }
  ngOnDestroy() {
    this.stop();
  }
}
