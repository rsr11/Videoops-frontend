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
  // Why a FAILED job failed; the text is safe to show. null otherwise (backend V17+).
  failureCode?: string | null;
  failureReason?: string | null;
  // When a finished job is deleted automatically; null while it's queued or processing (V18+).
  expiresAt?: string | null;
  // Which part of the frame was kept: 0 left/top, 50 center, 100 right/bottom. Newer APIs only.
  cropPosition?: number | null;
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
  // Backend V18+. Optional, so the page also works with an older API.
  plan?: string;
  maxVideoSeconds?: number;
  maxUploadBytes?: number;
  retentionDays?: number;
  paused?: boolean;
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

// 120 -> "2 min", 90 -> "1 min 30 sec".
export function formatDuration(seconds: number) {
  const total = Math.round(seconds);
  const minutes = Math.floor(total / 60);
  const rest = total % 60;
  return [minutes ? minutes + '\u00a0min' : '', rest || !minutes ? rest + '\u00a0sec' : '']
    .filter(Boolean)
    .join(' ');
}

const plans: Record<string, string> = { FREE: 'Free', PRO: 'Pro', AGENCY: 'Agency' };
export const planLabel = (plan: string) => plans[plan] ?? plan;

// Why a job failed, in words for the user. '' for jobs that haven't failed.
export const failureText = (job: { status: string; failureReason?: string | null }) =>
  job.status === 'FAILED' ? job.failureReason?.trim() || 'This video couldn’t be converted.' : '';

// How long a finished video stays available. '' when the API doesn't say.
export function keptUntil(job: { expiresAt?: string | null }, now = Date.now()) {
  const text = job.expiresAt ? formatDate(job.expiresAt) : '';
  if (!text) return '';
  return Date.parse(job.expiresAt!) <= now ? 'Being deleted soon' : 'Kept until ' + text;
}

// Error codes from the API (ApiException, QuotaRateFilter). '' for an unknown code.
const limits: Record<string, string> = {
  DAILY_JOBS: 'You’ve used all your conversions for today. They reset at midnight UTC.',
  MONTHLY_JOBS: 'You’ve used all your conversions for this month. They reset on the 1st.',
  ACTIVE_JOBS: 'Your queue is full. Wait for a conversion to finish, then start more.',
  DAILY_UPLOADS: 'This would go over today’s upload limit. It resets at midnight UTC.',
  SITE_BUSY: 'VideoOps has reached its conversion limit for today. Please try again tomorrow.',
  UPLOAD_TOO_LARGE: 'This file is larger than your plan allows.',
  PAUSED:
    'New uploads and conversions are paused for now. You can still download and delete your videos.',
  RATE_LIMIT_EXCEEDED: 'Too many requests. Wait a minute, then try again.',
};
export const limitText = (code: string) => limits[code] ?? '';

export const conversions = (count: number) =>
  count === 1 ? '1 conversion' : `${count} conversions`;

// What a batch would use: one job per video and format, one upload per video.
export interface Batch {
  jobs: number;
  uploads: number;
  bytes: number;
}

// How many more jobs can start right now, whichever limit comes first.
export const jobsLeft = (usage: Usage) =>
  Math.max(
    0,
    Math.min(
      usage.dailyJobLimit - usage.jobsToday,
      usage.monthlyJobLimit - usage.jobsThisMonth,
      usage.activeJobLimit - usage.activeJobs,
    ),
  );

// Why this batch can't start, in words; '' when it can. Checked before uploading, so nobody
// sends videos only to be refused afterwards. Without a batch: whether anything could start.
export function batchIssue(usage: Usage, batch: Batch = { jobs: 1, uploads: 1, bytes: 0 }) {
  if (usage.paused) return limitText('PAUSED');
  const jobLimits: [string, number, string][] = [
    ['DAILY_JOBS', usage.dailyJobLimit - usage.jobsToday, 'left today'],
    ['MONTHLY_JOBS', usage.monthlyJobLimit - usage.jobsThisMonth, 'left this month'],
    ['ACTIVE_JOBS', usage.activeJobLimit - usage.activeJobs, 'free in your queue right now'],
  ];
  for (const [code, left, where] of jobLimits) {
    if (left <= 0) return limitText(code);
    if (batch.jobs > left)
      return `This makes ${conversions(batch.jobs)}, but you have ${left} ${where}. Remove a video or a format.`;
  }
  if (!batch.uploads) return '';
  const uploads = usage.dailyUploadLimit - usage.uploadsToday;
  const bytes = usage.dailyUploadByteLimit - usage.reservedUploadBytesToday;
  if (uploads <= 0 || bytes <= 0) return limitText('DAILY_UPLOADS');
  if (batch.uploads > uploads)
    return `You chose ${batch.uploads} videos, but you can upload ${uploads} more today.`;
  if (batch.bytes > bytes)
    return `That’s ${formatBytes(batch.bytes)} to upload, but you have ${formatBytes(bytes)} left today.`;
  return '';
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

// Same rule as the landing preview, plus the plan's size limit. '' means OK.
export function checkVideo(file: { name: string; size: number }, maxBytes = MAX_UPLOAD_BYTES) {
  if (!file.size || !/\.mp4$/i.test(file.name)) return 'Choose a non-empty MP4 file.';
  if (file.size > maxBytes)
    return `Videos can be up to ${formatBytes(maxBytes).replace('\u00a0', ' ')}.`;
  return '';
}

// '' when a video of this length is allowed. Allows half a second extra, like the server.
export function checkLength(seconds: number | null, maxSeconds?: number) {
  if (!seconds || !maxSeconds || seconds <= maxSeconds + 0.5) return '';
  return `This video is ${formatDuration(seconds)} long. Your plan allows up to ${formatDuration(maxSeconds)}.`;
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
