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
