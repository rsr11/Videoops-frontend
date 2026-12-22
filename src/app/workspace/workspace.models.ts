// Mirrors the Spring workspace API (videoops-api: WorkspaceController, UsageController).
// No imports, so `node --test` can load this file directly.

export type JobStatus = 'PENDING' | 'PROCESSING' | 'COMPLETED' | 'FAILED';
export type VideoPreset = 'VERTICAL' | 'SQUARE' | 'LANDSCAPE';

// OwnedJobQueryService.CloudJobResponse
export interface Job {
  jobId: string;
  preset: VideoPreset;
  status: JobStatus;
  dispatchStatus: string | null;
  processingAttempts: number;
  createdAt: string;
  updatedAt: string;
  sourceSizeBytes: number | null;
  outputSizeBytes: number | null;
  outputReady: boolean;
  // Cleaned-up name of the uploaded file; null for older jobs (backend V15+).
  sourceFileName?: string | null;
}

// OwnedJobQueryService.JobPage (no total count; use hasNext)
export interface JobPage {
  items: Job[];
  page: number;
  size: number;
  hasNext: boolean;
}

// QuotaService.Usage
export interface Usage {
  utcDay: string;
  jobsToday: number;
  jobsThisMonth: number;
  activeJobs: number;
  uploadsToday: number;
  reservedUploadBytesToday: number;
  dailyJobLimit: number;
  monthlyJobLimit: number;
  activeJobLimit: number;
  dailyUploadLimit: number;
  dailyUploadByteLimit: number;
}

// OwnedStorageService.DownloadResponse (pre-signed, short-lived S3 URL)
export interface DownloadLink {
  jobId: string;
  fileName: string;
  downloadUrl: string;
  expiresAt: string;
  sizeBytes: number;
}

const presets: Record<VideoPreset, string> = {
  VERTICAL: 'Vertical 9:16',
  SQUARE: 'Square 1:1',
  LANDSCAPE: 'Landscape 16:9',
};
const statuses: Record<JobStatus, string> = {
  PENDING: 'Queued',
  PROCESSING: 'Processing',
  COMPLETED: 'Ready',
  FAILED: 'Failed',
};

export const presetLabel = (preset: string) => presets[preset as VideoPreset] ?? preset;
export const statusLabel = (status: string) => statuses[status as JobStatus] ?? status;

// Main label for a job: the uploaded file's name, or the format for older jobs.
export const jobTitle = (job: { sourceFileName?: string | null; preset: string }) =>
  job.sourceFileName?.trim() || presetLabel(job.preset);

// The API accepts names up to 1024 characters (it keeps 200). Longer names are left out
// rather than cut, so the request can't fail with 400 because of the name.
export const uploadFileName = (name: string) =>
  name.length >= 1 && name.length <= 1024 ? name : undefined;

// Only finished jobs can be deleted; queued/processing jobs are still using their files.
export const isDeletable = (job: { status: string }) =>
  job.status === 'COMPLETED' || job.status === 'FAILED';

export const isActive = (job: { status: string }) =>
  job.status === 'PENDING' || job.status === 'PROCESSING';

const dates = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
export function formatDate(value: string) {
  const parsed = new Date(value);
  return isNaN(parsed.getTime()) ? '' : dates.format(parsed);
}

export function formatBytes(bytes: number | null | undefined) {
  if (bytes == null || !(bytes >= 0)) return '—';
  if (bytes < 1024) return bytes + '\u00a0B';
  const units = ['KB', 'MB', 'GB'];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return (value < 10 ? value.toFixed(1) : Math.round(value)) + '\u00a0' + units[unit];
}

export function isJobPage(data: unknown): data is JobPage {
  const page = data as JobPage;
  return (
    Array.isArray(page?.items) &&
    typeof page.hasNext === 'boolean' &&
    page.items.every((job) => typeof job?.jobId === 'string' && typeof job.status === 'string')
  );
}

export function isUsage(data: unknown): data is Usage {
  const usage = data as Usage;
  return ['jobsToday', 'dailyJobLimit', 'jobsThisMonth', 'monthlyJobLimit'].every(
    (key) => typeof usage?.[key as keyof Usage] === 'number',
  );
}

export function isDownloadLink(data: unknown): data is DownloadLink {
  const link = data as DownloadLink;
  return typeof link?.downloadUrl === 'string' && /^https:\/\//.test(link.downloadUrl);
}

// OwnedStorageService.MAX_BYTES
export const MAX_UPLOAD_BYTES = 100 * 1024 * 1024;

// OwnedStorageService.UploadResponse: a 5-minute pre-signed S3 PUT.
export interface UploadTicket {
  objectKey: string;
  uploadUrl: string;
  expiresAt: string;
  requiredHeaders: Record<string, string[]>;
}

// job.VideoJob, returned by POST /jobs. Note: `id`, not `jobId`.
export interface CreatedJob {
  id: string;
  preset: VideoPreset;
  status: JobStatus;
  createdAt: string;
  updatedAt: string;
  error: string | null;
}

// Same rule as the landing preview, plus the backend's size limit. '' means OK.
export function checkVideo(file: { name: string; size: number }) {
  if (!file.size || !/\.mp4$/i.test(file.name)) return 'Choose a non-empty MP4 file.';
  if (file.size > MAX_UPLOAD_BYTES) return 'Videos can be up to 100 MB.';
  return '';
}

// Headers for the S3 PUT. The browser sets Host and Content-Length itself
// (from the file), and refuses to let scripts set them.
export function uploadHeaders(required: Record<string, string[]>): [string, string][] {
  return Object.entries(required)
    .filter(([name]) => !['host', 'content-length'].includes(name.toLowerCase()))
    .map(([name, values]) => [name, values.join(',')]);
}

export function isUploadTicket(data: unknown): data is UploadTicket {
  const ticket = data as UploadTicket;
  return (
    typeof ticket?.objectKey === 'string' &&
    typeof ticket.uploadUrl === 'string' &&
    /^https:\/\//.test(ticket.uploadUrl) &&
    typeof ticket.requiredHeaders === 'object' &&
    ticket.requiredHeaders !== null &&
    Object.values(ticket.requiredHeaders).every(
      (values) => Array.isArray(values) && values.every((v) => typeof v === 'string'),
    )
  );
}

export function isCreatedJob(data: unknown): data is CreatedJob {
  const job = data as CreatedJob;
  return typeof job?.id === 'string' && typeof job.status === 'string';
}
