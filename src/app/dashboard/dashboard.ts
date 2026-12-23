import {
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { Icon } from '../icons';
import { JobList } from './job-list';
import { autoRefresh } from '../workspace/auto-refresh';
import { videoSeconds } from '../workspace/video-length';
import { StorageError, WorkspaceApi, WorkspaceError } from '../workspace/workspace-api';
import {
  MAX_UPLOAD_BYTES,
  blockedBy,
  checkLength,
  checkVideo,
  formatBytes,
  formatDuration,
  isActive,
  limitText,
  presetLabel,
  uploadFileName,
  type Job,
  type Usage,
  type VideoPreset,
} from '../workspace/workspace.models';

function problem(error: unknown) {
  const status = error instanceof WorkspaceError ? error.status : 0;
  if (status === 401) return ''; // Session ended; the layout redirects.
  if (status === 429) return 'Too many requests. Wait a minute, then refresh.';
  return 'Could not load your workspace. Check that the API is running, then refresh.';
}

type Phase = 'idle' | 'requesting' | 'uploading' | 'starting';

function uploadProblem(error: unknown, phase: Phase) {
  if (error instanceof DOMException && error.name === 'AbortError')
    return 'Upload cancelled. It still counts toward today’s uploads.';
  if (error instanceof StorageError) {
    if (error.status === 0)
      return 'The upload was blocked or interrupted. Check your connection and try again.';
    return 'Storage refused the upload (the link may have expired). Please try again.';
  }
  const { status, code } = error instanceof WorkspaceError ? error : { status: 0, code: '' };
  if (status === 401) return ''; // Session ended; the redirect handles it.
  if (limitText(code)) return limitText(code);
  // An API without error codes (before V18):
  if (status === 429)
    return phase === 'starting'
      ? 'You’ve reached a job limit (daily, monthly or active). Check Usage, then try later.'
      : 'You’ve reached today’s upload limit. Check Usage, then try tomorrow.';
  if (status === 400) return 'This video can’t be uploaded. MP4 files up to 100 MB only.';
  if (status === 409) return 'The upload didn’t arrive complete. Please try again.';
  return 'Something went wrong. Please try again.';
}

@Component({
  selector: 'vo-dashboard',
  imports: [RouterLink, Icon, JobList],
  templateUrl: './dashboard.html',
  styleUrl: './dashboard.css',
  host: { '(window:beforeunload)': 'leaving($event)' },
})
export class Dashboard {
  private readonly api = inject(WorkspaceApi);
  private readonly injector = inject(Injector);
  private readonly composer = viewChild<ElementRef<HTMLElement>>('composer');

  readonly usage = signal<Usage | null>(null);
  readonly jobs = signal<Job[] | null>(null);
  readonly loading = signal(false);
  readonly problem = signal('');
  private inFlight = false;

  // New export: pick an MP4, choose a format, upload straight to S3, start the job.
  readonly presets: VideoPreset[] = ['VERTICAL', 'SQUARE', 'LANDSCAPE'];
  readonly composing = signal(false);
  readonly file = signal<File | null>(null);
  readonly preset = signal<VideoPreset>('VERTICAL');
  readonly phase = signal<Phase>('idle');
  readonly progress = signal(0);
  readonly percent = computed(() => Math.round(this.progress() * 100));
  readonly uploadIssue = signal('');
  readonly notice = signal('');
  private uploadAbort?: AbortController;
  private picked = 0;

  readonly paused = computed(() => (this.usage()?.paused ? limitText('PAUSED') : ''));
  // The limit that stops a new export right now, in words; '' when there is none.
  readonly blocked = computed(() => {
    const usage = this.usage();
    return usage ? limitText(blockedBy(usage, this.file()?.size)) : '';
  });
  readonly videoRule = computed(() => {
    const usage = this.usage();
    const size = formatBytes(usage?.maxUploadBytes ?? MAX_UPLOAD_BYTES);
    return usage?.maxVideoSeconds
      ? `Up to ${formatDuration(usage.maxVideoSeconds)} and ${size}`
      : `Up to ${size}`;
  });

  readonly presetLabel = presetLabel;
  readonly formatBytes = formatBytes;

  readonly meters = computed(() => {
    const u = this.usage();
    if (!u) return [];
    return [
      { label: 'Jobs today', used: u.jobsToday, limit: u.dailyJobLimit },
      { label: 'Jobs this month', used: u.jobsThisMonth, limit: u.monthlyJobLimit },
      { label: 'Active jobs', used: u.activeJobs, limit: u.activeJobLimit },
      { label: 'Uploads today', used: u.uploadsToday, limit: u.dailyUploadLimit },
      {
        label: 'Upload data today',
        used: u.reservedUploadBytesToday,
        limit: u.dailyUploadByteLimit,
        bytes: true,
      },
    ].map((m) => ({ ...m, percent: m.limit > 0 ? Math.min(100, (m.used / m.limit) * 100) : 0 }));
  });

  constructor() {
    // Leaving the dashboard (e.g. session ended) stops an upload in progress.
    inject(DestroyRef).onDestroy(() => this.uploadAbort?.abort());
    // While a job is queued or processing, refresh quietly so it turns Ready on its own.
    autoRefresh(
      () => !!this.jobs()?.some(isActive),
      () => this.load(true),
    );
    void this.load();
  }

  // quiet: background refresh — no "Refreshing…" state on the button.
  async load(quiet = false) {
    if (this.inFlight) return;
    this.inFlight = true;
    if (!quiet) this.loading.set(true);
    const [usage, jobs] = await Promise.allSettled([this.api.usage(), this.api.jobs()]);
    if (usage.status === 'fulfilled') this.usage.set(usage.value);
    if (jobs.status === 'fulfilled') this.jobs.set(jobs.value.items);
    const failed = [usage, jobs].find((r) => r.status === 'rejected');
    this.problem.set(failed ? problem(failed.reason) : '');
    this.loading.set(false);
    this.inFlight = false;
  }

  // A job was deleted: drop it now, then reload so the list fills up again.
  removed(jobId: string) {
    this.jobs.update((list) => list?.filter((job) => job.jobId !== jobId) ?? null);
    void this.load(true);
  }

  compose() {
    this.notice.set('');
    this.uploadIssue.set('');
    this.composing.set(true);
    // On phones the button floats, so the form can open above the visible part of the page.
    afterNextRender(() => this.composer()?.nativeElement.scrollIntoView({ block: 'nearest' }), {
      injector: this.injector,
    });
  }

  async choose(file?: File) {
    if (!file) return;
    const pick = ++this.picked;
    this.file.set(null);
    let issue = checkVideo(file, this.usage()?.maxUploadBytes);
    this.uploadIssue.set(issue);
    if (issue) return;
    const seconds = await videoSeconds(file);
    if (pick !== this.picked) return; // Another file was chosen meanwhile.
    issue = checkLength(seconds, this.usage()?.maxVideoSeconds);
    this.uploadIssue.set(issue);
    this.file.set(issue ? null : file);
  }

  async start() {
    const file = this.file();
    if (!file || this.phase() !== 'idle') return;
    const preset = this.preset();
    const abort = (this.uploadAbort = new AbortController());
    this.uploadIssue.set('');
    this.notice.set('');
    try {
      this.phase.set('requesting');
      // Check the limits again first: another tab or device may have used them up.
      const usage = await this.api.usage().catch(() => null);
      if (usage) this.usage.set(usage);
      if (this.blocked()) return void this.load(true);
      const ticket = await this.api.createUpload(file.size, uploadFileName(file.name));
      this.progress.set(0);
      this.phase.set('uploading');
      await this.api.upload(ticket, file, (p) => this.progress.set(p), abort.signal);
      this.phase.set('starting');
      await this.api.createJob(ticket.objectKey, preset);
      this.file.set(null);
      this.composing.set(false);
      this.notice.set(`${presetLabel(preset)} job started. It shows as Ready when it’s done.`);
      void this.load();
    } catch (error) {
      this.uploadIssue.set(uploadProblem(error, this.phase()));
    } finally {
      this.phase.set('idle');
      this.uploadAbort = undefined;
    }
  }

  cancel() {
    this.uploadAbort?.abort();
  }

  // Closing or reloading the tab would cut the upload off; ask the browser to confirm.
  leaving(event: BeforeUnloadEvent) {
    if (this.phase() !== 'idle') event.preventDefault();
  }
}
