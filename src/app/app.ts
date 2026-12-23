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
import { SiteFooter } from './site-footer';
import { ThemeToggle } from './theme';

type Panel = 'Sign in' | 'Preview your video';

@Component({
  selector: 'vo-landing',
  imports: [Demo, Icon, GoogleButton, RouterLink, SiteFooter, ThemeToggle],
  templateUrl: './app.html',
  host: { '(window:keydown.escape)': 'menu.set(false)' },
})
export class App implements AfterViewInit, OnDestroy {
  readonly session = inject(Session);
  readonly dialogActive = signal(false);
  private readonly router = inject(Router);
  // Set when the dashboard guard sent a signed-out visitor here (/?next=dashboard).
  private readonly next = inject(ActivatedRoute).snapshot.queryParamMap.get('next') === 'dashboard';
  // Signing in from "Get started" / "Start converting" (or ?next=dashboard) goes on to the
  // dashboard. The header's "Sign in" keeps the account panel, as before.
  private toDashboard = this.next;
  constructor() {
    effect(() => {
      if (!this.session.user()) return;
      this.dialogActive.set(false);
      if (this.toDashboard) void this.router.navigateByUrl('/dashboard');
    });
  }
  ngAfterViewInit() {
    if (this.next && !this.session.user()) this.open('Sign in');
  }
  start() {
    if (this.session.user() || !this.session.onlineBuild) return this.open('Preview your video');
    this.open('Sign in');
    this.toDashboard = true;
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
      'Is VideoOps free?',
      'Yes, during the beta. Sign in with Google and convert videos for free, within the daily and monthly limits shown on your Account page.',
    ],
    [
      'What can I upload?',
      'MP4 videos up to 2 minutes and 100 MB each. You choose one format per export, and you can start another export for a different format.',
    ],
    [
      'Where do I download my video?',
      'In your dashboard. When a job shows Ready, use its Download button. Videos are kept for 7 days, so download yours before then. The preview on this page only shows the crop; it doesn’t upload anything.',
    ],
    [
      'Who can see my videos?',
      'Only you. Uploads and exports belong to your account, and download links stop working after 5 minutes.',
    ],
    [
      'How do I delete my videos or my account?',
      'Delete any finished job from your dashboard. This removes the converted video, and your original once no other format uses it. Anything you don’t delete is removed automatically after 7 days. To delete your account, email us from the Contact page.',
    ],
  ];
  open(panel: Panel = 'Preview your video', format = this.demo().selected()) {
    this.toDashboard = this.next;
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
