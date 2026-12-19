import { Component, DestroyRef, computed, effect, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { Icon } from '../icons';
import { Session } from '../auth/session';
import { StorageError, WorkspaceApi, WorkspaceError } from '../workspace/workspace-api';
import {
  checkVideo,
  formatBytes,
  presetLabel,
  statusLabel,
  type Job,
  type Usage,
  type VideoPreset,
} from '../workspace/workspace.models';

function problem(error: unknown) {
  const status = error instanceof WorkspaceError ? error.status : 0;
  if (status === 401) return ''; // Session ended; the redirect below handles it.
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
  const status = error instanceof WorkspaceError ? error.status : 0;
  if (status === 401) return ''; // Session ended; the redirect handles it.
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
  imports: [RouterLink, Icon],
  templateUrl: './dashboard.html',
  styleUrl: './dashboard.css',
  host: { '(window:beforeunload)': 'leaving($event)' },
})
export class Dashboard {
  readonly session = inject(Session);
  private readonly api = inject(WorkspaceApi);
  private readonly router = inject(Router);

  readonly usage = signal<Usage | null>(null);
  readonly jobs = signal<Job[] | null>(null);
  readonly loading = signal(false);
  readonly problem = signal('');
  readonly downloading = signal('');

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

  readonly presetLabel = presetLabel;
  readonly statusLabel = statusLabel;
  readonly formatBytes = formatBytes;
  private readonly dates = new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  });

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
    // Leave when the session ends: sign-out here or in another tab, or expiry.
    effect(() => {
      if (!this.session.user()) void this.router.navigateByUrl('/');
    });
    // Leaving the dashboard (e.g. session ended) stops an upload in progress.
    inject(DestroyRef).onDestroy(() => this.uploadAbort?.abort());
    void this.load();
  }

  async load() {
    if (this.loading()) return;
    this.loading.set(true);
    this.problem.set('');
    const [usage, jobs] = await Promise.allSettled([this.api.usage(), this.api.jobs()]);
    if (usage.status === 'fulfilled') this.usage.set(usage.value);
    if (jobs.status === 'fulfilled') this.jobs.set(jobs.value.items);
    const failed = [usage, jobs].find((r) => r.status === 'rejected');
    if (failed) this.problem.set(problem(failed.reason));
    this.loading.set(false);
  }

  async download(job: Job) {
    if (this.downloading()) return;
    this.downloading.set(job.jobId);
    this.problem.set('');
    try {
      const link = await this.api.downloadLink(job.jobId);
      // S3 sends the file as an attachment, so the page stays where it is.
      location.assign(link.downloadUrl);
    } catch (error) {
      const status = error instanceof WorkspaceError ? error.status : 0;
      if (status === 409)
        this.problem.set('This video isn’t ready to download yet. Refresh to check again.');
      else if (status !== 401) this.problem.set('Could not get the download link. Try again.');
    } finally {
      this.downloading.set('');
    }
  }

  compose() {
    this.notice.set('');
    this.uploadIssue.set('');
    this.composing.set(true);
  }

  choose(file?: File) {
    if (!file) return;
    const issue = checkVideo(file);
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
      const ticket = await this.api.createUpload(file.size);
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

  date(value: string) {
    const parsed = new Date(value);
    return isNaN(parsed.getTime()) ? '' : this.dates.format(parsed);
  }

  logout() {
    void this.session.logout();
  }
}
