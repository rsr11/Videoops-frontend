import { Component, computed, effect, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { Icon } from '../icons';
import { Session } from '../auth/session';
import { WorkspaceApi, WorkspaceError } from '../workspace/workspace-api';
import {
  formatBytes,
  presetLabel,
  statusLabel,
  type Job,
  type Usage,
} from '../workspace/workspace.models';

function problem(error: unknown) {
  const status = error instanceof WorkspaceError ? error.status : 0;
  if (status === 401) return ''; // Session ended; the redirect below handles it.
  if (status === 429) return 'Too many requests. Wait a minute, then refresh.';
  return 'Could not load your workspace. Check that the API is running, then refresh.';
}

@Component({
  selector: 'vo-dashboard',
  imports: [RouterLink, Icon],
  templateUrl: './dashboard.html',
  styleUrl: './dashboard.css',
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

  date(value: string) {
    const parsed = new Date(value);
    return isNaN(parsed.getTime()) ? '' : this.dates.format(parsed);
  }

  logout() {
    void this.session.logout();
  }
}
