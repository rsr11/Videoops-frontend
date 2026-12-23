import { Component, computed, inject, input, output, signal, viewChild } from '@angular/core';
import { Icon } from '../icons';
import { ConfirmDialog } from './confirm-dialog';
import { WorkspaceApi, WorkspaceError } from '../workspace/workspace-api';
import {
  failureText,
  formatBytes,
  formatDate,
  isDeletable,
  jobTitle,
  keptUntil,
  presetLabel,
  statusLabel,
  type Job,
} from '../workspace/workspace.models';

// Job rows with download buttons. Used by the overview and the history page.
@Component({
  selector: 'vo-job-list',
  imports: [Icon, ConfirmDialog],
  templateUrl: './job-list.html',
  styleUrl: './job-list.css',
})
export class JobList {
  private readonly api = inject(WorkspaceApi);
  readonly jobs = input.required<Job[]>();
  // History rows also show last update, output size and attempts.
  readonly detailed = input(false);
  readonly empty = input('No jobs yet.');
  // Emits the id of a job that is gone, so the page can drop it and reload.
  readonly deleted = output<string>();

  readonly downloading = signal('');
  readonly deleting = signal('');
  readonly problem = signal('');
  private readonly confirm = viewChild.required(ConfirmDialog);
  private readonly target = signal<Job | null>(null);
  readonly confirmMessage = computed(
    () =>
      `“${this.target() ? jobTitle(this.target()!) : ''}” and its converted video will be deleted. ` +
      'The original upload is removed too once no other format uses it. This can’t be undone.',
  );
  readonly isDeletable = isDeletable;

  readonly presetLabel = presetLabel;
  readonly statusLabel = statusLabel;
  readonly formatBytes = formatBytes;
  readonly formatDate = formatDate;
  readonly jobTitle = jobTitle;
  readonly failureText = failureText;
  readonly keptUntil = keptUntil;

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

  async remove(job: Job) {
    if (this.deleting()) return;
    this.problem.set('');
    this.target.set(job);
    if (!(await this.confirm().ask())) return;
    this.deleting.set(job.jobId);
    try {
      await this.api.deleteJob(job.jobId);
      this.deleted.emit(job.jobId);
    } catch (error) {
      const status = error instanceof WorkspaceError ? error.status : 0;
      // 404: already gone (e.g. deleted in another tab) — same result as a delete.
      if (status === 404) this.deleted.emit(job.jobId);
      else if (status === 409)
        this.problem.set('This job is still processing. Try again once it’s done.');
      else if (status === 429)
        this.problem.set('Too many requests. Wait a minute, then try again.');
      else if (status !== 401) this.problem.set('Couldn’t delete right now. Please try again.');
    } finally {
      this.deleting.set('');
    }
  }
}
