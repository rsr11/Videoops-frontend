import { Injectable, inject } from '@angular/core';
import { Session } from '../auth/session';
import {
  isDownloadLink,
  isJobPage,
  isUsage,
  type DownloadLink,
  type JobPage,
  type Usage,
} from './workspace.models';

export class WorkspaceError extends Error {
  constructor(readonly status: number) {
    super('Workspace request failed');
  }
}

@Injectable({ providedIn: 'root' })
export class WorkspaceApi {
  private readonly session = inject(Session);

  usage(): Promise<Usage> {
    return this.get('usage', isUsage);
  }
  jobs(page = 0, size = 10): Promise<JobPage> {
    return this.get(`jobs?page=${page}&size=${size}`, isJobPage);
  }
  downloadLink(jobId: string): Promise<DownloadLink> {
    return this.get(`jobs/${encodeURIComponent(jobId)}/download-url`, isDownloadLink);
  }

  private async get<T>(path: string, valid: (data: unknown) => data is T): Promise<T> {
    let response = await this.send(path);
    if (response.status === 401) {
      // The access token can expire while the tab sleeps. Refresh once, then retry.
      await this.session.restore();
      response = await this.send(path);
    }
    if (!response.ok) throw new WorkspaceError(response.status);
    const data: unknown = await response.json();
    if (!valid(data)) throw new WorkspaceError(502);
    return data;
  }

  private send(path: string): Promise<Response> {
    const authorization = this.session.authorization();
    // Signed out: fail without contacting the API (and without a refresh attempt).
    if (!authorization) throw new WorkspaceError(401);
    return fetch('/api/v1/workspace/' + path, {
      headers: { Authorization: authorization },
      credentials: 'omit',
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.timeout(15000),
    });
  }
}
