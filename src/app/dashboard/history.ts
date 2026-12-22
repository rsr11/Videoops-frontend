import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { JobList } from './job-list';
import { autoRefresh } from '../workspace/auto-refresh';
import { WorkspaceApi, WorkspaceError } from '../workspace/workspace-api';
import { isActive, type Job, type JobStatus } from '../workspace/workspace.models';

const PAGE_SIZE = 20;
const tabs: { label: string; status?: JobStatus; empty: string }[] = [
  { label: 'All', empty: 'No jobs yet.' },
  { label: 'Queued', status: 'PENDING', empty: 'Nothing queued.' },
  { label: 'Processing', status: 'PROCESSING', empty: 'Nothing processing.' },
  { label: 'Ready', status: 'COMPLETED', empty: 'No ready videos yet.' },
  { label: 'Failed', status: 'FAILED', empty: 'No failed jobs.' },
];

// Full job history: status tabs and pages. Filter and page live in the URL
// (?status=COMPLETED&page=2), so Back/Forward and bookmarks work.
@Component({
  selector: 'vo-history',
  imports: [RouterLink, JobList],
  templateUrl: './history.html',
  styleUrl: './history.css',
})
export class JobHistory {
  private readonly api = inject(WorkspaceApi);
  private readonly query = toSignal(inject(ActivatedRoute).queryParamMap);

  readonly tabs = tabs;
  readonly status = computed(() => {
    const value = this.query()?.get('status');
    return tabs.find((t) => t.status && t.status === value)?.status;
  });
  // URL pages start at 1; the API's start at 0 (max 1000).
  readonly page = computed(() => {
    const n = Number(this.query()?.get('page') ?? 1);
    return Number.isInteger(n) && n >= 1 && n <= 1001 ? n : 1;
  });
  readonly empty = computed(() => tabs.find((t) => t.status === this.status())!.empty);

  readonly jobs = signal<Job[] | null>(null);
  readonly hasNext = signal(false);
  readonly loading = signal(false);
  readonly problem = signal('');
  private request = 0;

  constructor() {
    effect(() => {
      const status = this.status();
      const page = this.page();
      untracked(() => void this.load(status, page));
    });
    autoRefresh(
      () => !!this.jobs()?.some(isActive),
      () => this.load(this.status(), this.page(), true),
    );
  }

  async load(status: JobStatus | undefined, page: number, quiet = false) {
    const id = ++this.request;
    if (!quiet) this.loading.set(true);
    try {
      const result = await this.api.jobs(page - 1, PAGE_SIZE, status);
      if (id !== this.request) return; // A newer tab/page was chosen meanwhile.
      this.jobs.set(result.items);
      this.hasNext.set(result.hasNext);
      this.problem.set('');
    } catch (error) {
      if (id !== this.request) return;
      const code = error instanceof WorkspaceError ? error.status : 0;
      if (!quiet) this.jobs.set(null);
      this.problem.set(
        code === 401
          ? ''
          : code === 429
            ? 'Too many requests. Wait a minute, then try again.'
            : 'Could not load your jobs. Check that the API is running, then try again.',
      );
    } finally {
      if (id === this.request) this.loading.set(false);
    }
  }

  // A job was deleted: drop it now, then reload this page so it fills up again.
  removed(jobId: string) {
    this.jobs.update((list) => list?.filter((job) => job.jobId !== jobId) ?? null);
    void this.load(this.status(), this.page(), true);
  }

  retry() {
    void this.load(this.status(), this.page());
  }

  // Query params for a tab or page link. Page 1 and "All" are left out of the URL.
  params(status: JobStatus | undefined, page = 1) {
    return { status: status ?? null, page: page > 1 ? page : null };
  }
}
