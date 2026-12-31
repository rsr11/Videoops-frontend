import {
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { Icon } from '../icons';
import { CropPreview } from './crop-preview';
import { JobList } from './job-list';
import { autoRefresh } from '../workspace/auto-refresh';
import { UploadBatch, type BatchItem } from '../workspace/upload-batch';
import { WorkspaceApi, WorkspaceError } from '../workspace/workspace-api';
import {
  MAX_UPLOAD_BYTES,
  conversions,
  formatBytes,
  formatDuration,
  isActive,
  jobsLeft,
  limitText,
  presetLabel,
  type Job,
  type VideoPreset,
} from '../workspace/workspace.models';

function problem(error: unknown) {
  const status = error instanceof WorkspaceError ? error.status : 0;
  if (status === 401) return ''; // Session ended; the layout redirects.
  if (status === 429) return 'Too many requests. Wait a minute, then refresh.';
  return 'Could not load your workspace. Check your connection, then refresh.';
}

@Component({
  selector: 'vo-dashboard',
  imports: [RouterLink, Icon, CropPreview, JobList],
  templateUrl: './dashboard.html',
  styleUrl: './dashboard.css',
})
export class Dashboard {
  private readonly api = inject(WorkspaceApi);
  private readonly injector = inject(Injector);
  private readonly composer = viewChild<ElementRef<HTMLElement>>('composer');

  // New export: pick MP4s, choose formats, upload straight to S3, start the jobs.
  readonly batch = inject(UploadBatch);
  readonly usage = this.batch.usage;
  readonly jobs = signal<Job[] | null>(null);
  readonly loading = signal(false);
  readonly problem = signal('');
  private inFlight = false;
  private again = false;

  readonly presets: VideoPreset[] = ['VERTICAL', 'SQUARE', 'LANDSCAPE'];
  readonly percent = computed(() => Math.round(this.batch.progress() * 100));
  readonly paused = computed(() => (this.usage()?.paused ? limitText('PAUSED') : ''));
  readonly videoRule = computed(() => {
    const usage = this.usage();
    const size = formatBytes(usage?.maxUploadBytes ?? MAX_UPLOAD_BYTES);
    return usage?.maxVideoSeconds
      ? `Up to ${formatDuration(usage.maxVideoSeconds)} and ${size} each`
      : `Up to ${size} each`;
  });
  // "Creates 4 conversions. You can start up to 5 right now."
  readonly plan = computed(() => {
    const { jobs } = this.batch.todo();
    const usage = this.usage();
    if (!jobs) return '';
    const left = usage ? ` You can start up to ${jobsLeft(usage)} right now.` : '';
    return `Creates ${conversions(jobs)}.${left}`;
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
    // While a job is queued or processing, refresh quietly so it turns Ready on its own.
    autoRefresh(
      () => !!this.jobs()?.some(isActive),
      () => this.load(true),
    );
    // A batch started jobs: show them.
    let seen = this.batch.changed();
    effect(() => {
      const changed = this.batch.changed();
      if (changed !== seen) untracked(() => this.load(true));
      seen = changed;
    });
    void this.load();
  }

  // quiet: background refresh — no "Refreshing…" state on the button.
  async load(quiet = false): Promise<void> {
    if (this.inFlight) {
      this.again = true;
      return;
    }
    this.inFlight = true;
    if (!quiet) this.loading.set(true);
    const [usage, jobs] = await Promise.allSettled([this.api.usage(), this.api.jobs()]);
    if (usage.status === 'fulfilled') this.usage.set(usage.value);
    if (jobs.status === 'fulfilled') this.jobs.set(jobs.value.items);
    const failed = [usage, jobs].find((r) => r.status === 'rejected');
    this.problem.set(failed ? problem(failed.reason) : '');
    this.loading.set(false);
    this.inFlight = false;
    // Something changed while this was loading, so the answer may already be out of date.
    if (this.again) {
      this.again = false;
      await this.load(true);
    }
  }

  // A job was deleted: drop it now, then reload so the list fills up again.
  removed(jobId: string) {
    this.jobs.update((list) => list?.filter((job) => job.jobId !== jobId) ?? null);
    void this.load(true);
  }

  compose() {
    this.batch.notice.set('');
    this.batch.issue.set('');
    this.batch.open.set(true);
    // On phones the button floats, so the form can open above the visible part of the page.
    afterNextRender(() => this.composer()?.nativeElement.scrollIntoView({ block: 'nearest' }), {
      injector: this.injector,
    });
  }

  choose(picker: HTMLInputElement) {
    const files = [...(picker.files ?? [])];
    picker.value = ''; // So the same file can be chosen again after removing it.
    void this.batch.add(files);
  }

  // The line under a video's name in the list.
  itemText(item: BatchItem) {
    if (item.state === 'preparing') return 'Preparing upload…';
    if (item.state === 'uploading') return `Uploading… ${this.percent()}%`;
    if (item.state === 'starting') return 'Starting conversions…';
    if (item.state === 'done') return 'Started';
    const size = formatBytes(item.file.size);
    if (item.started.length)
      return `${size} · Already started: ${item.started.map(presetLabel).join(', ')}`;
    return item.objectKey ? `${size} · Uploaded` : size;
  }
}
