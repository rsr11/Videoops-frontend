import {
  effect,
  inject,
  Component,
  ElementRef,
  computed,
  signal,
  viewChild,
  OnDestroy,
  AfterViewInit,
} from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Session } from './auth/session';
import { GoogleButton } from './auth/google-button';
import { Demo } from './demo';
import { Icon } from './icons';
import { centerCrop, formats, type Format } from './formats';

type Panel = 'Sign in' | 'Preview your video' | 'Privacy' | 'Terms' | 'Contact';

@Component({
  selector: 'vo-landing',
  imports: [Demo, Icon, GoogleButton, RouterLink],
  templateUrl: './app.html',
  host: { '(window:keydown.escape)': 'menu.set(false)' },
})
export class App implements AfterViewInit, OnDestroy {
  readonly session = inject(Session);
  readonly dialogActive = signal(false);
  private readonly router = inject(Router);
  // Set when the dashboard guard sent a signed-out visitor here (/?next=dashboard).
  private readonly next = inject(ActivatedRoute).snapshot.queryParamMap.get('next') === 'dashboard';
  constructor() {
    effect(() => {
      if (!this.session.user()) return;
      this.dialogActive.set(false);
      if (this.next) void this.router.navigateByUrl('/dashboard');
    });
  }
  ngAfterViewInit() {
    if (this.next && !this.session.user()) this.open('Sign in');
  }
  start() {
    this.open(this.session.user() || !this.session.onlineBuild ? 'Preview your video' : 'Sign in');
  }
  async logout() {
    if (this.session.busy()) return;
    this.dialogActive.set(false);
    await this.session.logout();
    if (!this.session.pendingLogout() && this.panel() === 'Sign in')
      this.dialog().nativeElement.close();
  }

  readonly demo = viewChild.required(Demo);
  readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  readonly menu = signal(false);
  readonly panel = signal<Panel>('Preview your video');
  readonly formats = formats;
  readonly studioFormat = signal<Format>(formats[1]);
  readonly studioCrop = computed(() => centerCrop(16, 9, this.studioFormat()));
  readonly selected = signal<Format>(formats[2]);
  readonly localUrl = signal('');
  readonly fileName = signal('');
  readonly videoAspect = signal(0);
  readonly localCrop = computed(() => centerCrop(this.videoAspect() || 1, 1, this.selected()));
  readonly issue = signal('');
  readonly steps = [
    { icon: 'upload', title: 'Upload your video', text: 'Choose an MP4 from your device.' },
    { icon: 'crop', title: 'Choose a format', text: 'Check the crop before you export.' },
    { icon: 'download', title: 'Download your MP4', text: 'Save your video when it’s ready.' },
  ] as const;
  readonly features = [
    ['Three aspect ratios', 'Choose 9:16, 1:1 or 16:9.'],
    ['Center crop', 'See which edges will be trimmed.'],
    ['Export status', 'Check when your file is ready.'],
  ];
  readonly cases = [
    ['Creators', 'Turn a podcast clip into a Reel.'],
    ['Online stores', 'Frame a product demo for your feed.'],
    ['Agencies', 'Adapt a client video for a new channel.'],
  ];
  readonly questions = [
    [
      'How does the crop work?',
      'VideoOps keeps the center of the frame and trims the edges to fit the format you choose.',
    ],
    [
      'Which formats can I choose?',
      'Landscape (1280 × 720), square (720 × 720) and vertical (720 × 1280). The output is an MP4.',
    ],
    [
      'Can I export multiple formats at once?',
      'Choose one format per export. You can start another export for a different aspect ratio.',
    ],
    [
      'Where do I download my video?',
      'When processing finishes, use the download action on the completed job. This preview only shows the crop and doesn’t submit a job.',
    ],
  ];
  readonly footerLinks = ['Privacy', 'Terms', 'Contact'] as const;

  open(panel: Panel = 'Preview your video', format = this.demo().selected()) {
    this.demo().pause();
    this.menu.set(false);
    this.selected.set(format);
    this.panel.set(panel);
    this.dialogActive.set(
      panel === 'Sign in' && !this.session.user() && !this.session.pendingLogout(),
    );
    const dialog = this.dialog().nativeElement;
    if (!dialog.open) dialog.showModal();
    dialog.scrollTop = 0;
  }
  load(file?: File) {
    if (!file) return;
    this.clear();
    if (!file.size || !/\.mp4$/i.test(file.name)) {
      this.issue.set('Choose a non-empty MP4 file.');
      return;
    }
    this.fileName.set(file.name);
    this.localUrl.set(URL.createObjectURL(file));
  }
  metadata(v: HTMLVideoElement) {
    if (!v.videoWidth || !v.videoHeight) return this.unreadable();
    this.videoAspect.set(v.videoWidth / v.videoHeight);
  }
  unreadable() {
    this.clear();
    this.issue.set('Your browser couldn’t play this file. Try an H.264 MP4.');
  }
  clear() {
    const src = this.localUrl();
    this.localUrl.set('');
    this.videoAspect.set(0);
    this.issue.set('');
    this.fileName.set('');
    if (src) URL.revokeObjectURL(src);
  }
  ngOnDestroy() {
    this.clear();
  }
}
