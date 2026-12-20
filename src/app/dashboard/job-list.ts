import { Component, inject, input, signal } from '@angular/core';
import { Icon } from '../icons';
import { WorkspaceApi, WorkspaceError } from '../workspace/workspace-api';
import {
  formatBytes,
  formatDate,
  presetLabel,
  statusLabel,
  type Job,
} from '../workspace/workspace.models';

// Job rows with download buttons. Used by the overview and the history page.
@Component({
  selector: 'vo-job-list',
  imports: [Icon],
  templateUrl: './job-list.html',
  styleUrl: './job-list.css',
})
export class JobList {
  private readonly api = inject(WorkspaceApi);
  readonly jobs = input.required<Job[]>();
  // History rows also show last update, output size and attempts.
  readonly detailed = input(false);
  readonly empty = input('No jobs yet.');

  readonly downloading = signal('');
  readonly problem = signal('');

  readonly presetLabel = presetLabel;
  readonly statusLabel = statusLabel;
  readonly formatBytes = formatBytes;
  readonly formatDate = formatDate;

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
}
