import { Injectable, inject } from '@angular/core';
import { errorCode } from '../api-error';
import { Session } from '../auth/session';
import {
  isCreatedJob,
  isDownloadLink,
  isJobPage,
  isUploadTicket,
  isUsage,
  uploadHeaders,
  type CreatedJob,
  type DownloadLink,
  type JobPage,
  type JobStatus,
  type UploadTicket,
  type Usage,
  type VideoPreset,
} from './workspace.models';

// code is the API's own error code (see limitText in workspace.models.ts), or ''.
export class WorkspaceError extends Error {
  constructor(
    readonly status: number,
    readonly code = '',
  ) {
    super('Workspace request failed');
  }
}

// The S3 PUT failed. status 0 = blocked (e.g. bucket CORS) or the network dropped.
export class StorageError extends Error {
  constructor(readonly status: number) {
    super('Upload to storage failed');
  }
}

@Injectable({ providedIn: 'root' })
export class WorkspaceApi {
  private readonly session = inject(Session);

  usage(): Promise<Usage> {
    return this.request('GET', 'usage', undefined, isUsage);
  }
  // Newest first. status filters by one JobStatus; omit it for all jobs.
  jobs(page = 0, size = 10, status?: JobStatus): Promise<JobPage> {
    const filter = status ? `&status=${status}` : '';
    return this.request('GET', `jobs?page=${page}&size=${size}${filter}`, undefined, isJobPage);
  }
  downloadLink(jobId: string): Promise<DownloadLink> {
    return this.request(
      'GET',
      `jobs/${encodeURIComponent(jobId)}/download-url`,
      undefined,
      isDownloadLink,
    );
  }
  // Deletes a finished (Ready/Failed) job and its files. 204 also when already deleted.
  // 404 = not found (e.g. deleted in another tab), 409 = still running, 503 = storage failed.
  async deleteJob(jobId: string): Promise<void> {
    await this.request(
      'DELETE',
      `jobs/${encodeURIComponent(jobId)}`,
      undefined,
      (data): data is null => data === null,
    );
  }
  // Reserves upload quota and returns a 5-minute pre-signed S3 URL. fileName is optional;
  // the server cleans it and uses it for job lists and download names.
  createUpload(sizeBytes: number, fileName?: string): Promise<UploadTicket> {
    return this.request('POST', 'uploads', { sizeBytes, fileName }, isUploadTicket);
  }
  // cropPosition: 0 = left/top, 50 = center, 100 = right/bottom. An older API ignores it.
  createJob(objectKey: string, preset: VideoPreset, cropPosition = 50): Promise<CreatedJob> {
    return this.request('POST', 'jobs', { objectKey, preset, cropPosition }, isCreatedJob);
  }

  // Sends the file straight to S3. XMLHttpRequest, because fetch can't report upload progress.
  upload(
    ticket: UploadTicket,
    file: File,
    progress: (fraction: number) => void,
    signal: AbortSignal,
  ): Promise<void> {
    return new Promise((resolve, reject) => {
      if (signal.aborted) return reject(new DOMException('Upload cancelled', 'AbortError'));
      const xhr = new XMLHttpRequest();
      xhr.open('PUT', ticket.uploadUrl);
      for (const [name, value] of uploadHeaders(ticket.requiredHeaders)) {
        xhr.setRequestHeader(name, value);
      }
      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable) progress(event.loaded / event.total);
      };
      xhr.onload = () =>
        xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new StorageError(xhr.status));
      xhr.onerror = () => reject(new StorageError(0));
      xhr.onabort = () => reject(new DOMException('Upload cancelled', 'AbortError'));
      signal.addEventListener('abort', () => xhr.abort(), { once: true });
      xhr.send(file);
    });
  }

  private async request<T>(
    method: 'GET' | 'POST' | 'DELETE',
    path: string,
    body: object | undefined,
    valid: (data: unknown) => data is T,
  ): Promise<T> {
    let response = await this.send(method, path, body);
    if (response.status === 401) {
      // The access token can expire while the tab sleeps. Refresh once, then retry.
      // Safe for POSTs too: Spring rejects an expired token before doing anything.
      await this.session.restore();
      response = await this.send(method, path, body);
    }
    if (!response.ok) throw new WorkspaceError(response.status, await errorCode(response));
    const data: unknown = response.status === 204 ? null : await response.json();
    if (!valid(data)) throw new WorkspaceError(502);
    return data;
  }

  private send(method: 'GET' | 'POST' | 'DELETE', path: string, body?: object): Promise<Response> {
    const authorization = this.session.authorization();
    // Signed out: fail without contacting the API (and without a refresh attempt).
    if (!authorization) throw new WorkspaceError(401);
    const headers: Record<string, string> = { Authorization: authorization };
    if (body) headers['Content-Type'] = 'application/json';
    return fetch('/api/v1/workspace/' + path, {
      method,
      headers,
      body: body && JSON.stringify(body),
      credentials: 'omit',
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.timeout(15000),
    });
  }
}
