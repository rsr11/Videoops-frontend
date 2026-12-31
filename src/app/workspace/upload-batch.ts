import { Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import { Session } from '../auth/session';
import { clampPosition } from '../formats';
import { videoSeconds } from './video-length';
import { StorageError, WorkspaceApi, WorkspaceError } from './workspace-api';
import {
  batchIssue,
  checkLength,
  checkVideo,
  conversions,
  limitText,
  presetLabel,
  uploadFileName,
  type Usage,
  type VideoPreset,
} from './workspace.models';

export interface BatchItem {
  id: number;
  file: File;
  url: string; // Local object URL for the crop preview; released with the item.
  // Which part of the frame each format keeps; missing means the center (50).
  positions: Partial<Record<VideoPreset, number>>;
  cropOpen: boolean;
  state: 'waiting' | 'preparing' | 'uploading' | 'starting' | 'done';
  // Formats whose job already started, so trying again never starts them twice.
  started: VideoPreset[];
  // Set once the file is in S3, so trying again doesn't use up another upload.
  objectKey?: string;
}

// The API's answer to "start job" was lost, so the job may or may not exist.
class Unconfirmed extends Error {}

// Crop previews start open for this many videos; later ones open with a click.
const OPEN_PREVIEWS = 5;

const cancelled = () => new DOMException('Upload cancelled', 'AbortError');

function explain(error: unknown, starting: boolean) {
  if (error instanceof DOMException && error.name === 'AbortError')
    return 'Upload cancelled. Uploads that had begun still count toward today’s limit.';
  if (error instanceof Unconfirmed)
    return 'We couldn’t confirm that the last conversion started. Check Recent jobs before you try again.';
  if (error instanceof StorageError) {
    if (error.status === 0)
      return 'The upload was blocked or interrupted. Check your connection and try again.';
    return 'Storage refused the upload (the link may have expired). Please try again.';
  }
  const { status, code } = error instanceof WorkspaceError ? error : { status: 0, code: '' };
  if (status === 401) return ''; // Session ended; the redirect handles it.
  if (limitText(code)) return limitText(code);
  // An API without error codes (before V18):
  if (status === 429)
    return starting
      ? 'You’ve reached a job limit (daily, monthly or active). Check Usage, then try later.'
      : 'You’ve reached today’s upload limit. Check Usage, then try tomorrow.';
  if (status === 400) return 'This video can’t be uploaded. MP4 files up to 100 MB only.';
  if (status === 409) return 'The upload didn’t arrive complete. Please try again.';
  return 'Something went wrong. Please try again.';
}

// Videos × formats: one upload per video, then one job per format from that same upload.
// A root service, so a batch keeps going while the user visits Jobs or Account.
@Injectable({ providedIn: 'root' })
export class UploadBatch {
  private readonly api = inject(WorkspaceApi);
  private readonly session = inject(Session);

  readonly usage = signal<Usage | null>(null);
  readonly open = signal(false);
  readonly items = signal<BatchItem[]>([]);
  readonly presets = signal<VideoPreset[]>(['VERTICAL']);
  readonly checking = signal(false);
  readonly running = signal(false);
  readonly progress = signal(0);
  readonly issue = signal('');
  readonly notice = signal('');
  // Goes up when jobs have started, so the dashboard knows to reload.
  readonly changed = signal(0);
  private abort?: AbortController;
  private lastId = 0;

  // What pressing start would still do.
  readonly todo = computed(() => {
    const items = this.items().filter((item) => this.formatsLeft(item).length);
    const uploads = items.filter((item) => !item.objectKey);
    return {
      jobs: items.reduce((sum, item) => sum + this.formatsLeft(item).length, 0),
      uploads: uploads.length,
      bytes: uploads.reduce((sum, item) => sum + item.file.size, 0),
    };
  });
  // The limit that stops this batch, in words; '' when there is none.
  readonly blocked = computed(() => {
    const usage = this.usage();
    if (!usage) return '';
    return batchIssue(usage, this.items().length ? this.todo() : undefined);
  });

  constructor() {
    // Signed out, here or in another tab: stop, and forget the chosen files.
    effect(() => {
      if (!this.session.user()) untracked(() => this.reset());
    });
    // Closing or reloading the tab would cut the batch off; ask the browser to confirm.
    addEventListener('beforeunload', (event) => {
      if (this.running()) event.preventDefault();
    });
  }

  formatsLeft(item: BatchItem) {
    return this.presets().filter((preset) => !item.started.includes(preset));
  }

  async add(files: File[]) {
    if (!files.length || this.checking() || this.running()) return;
    this.checking.set(true);
    this.issue.set('');
    const problems: string[] = [];
    for (const file of files) {
      const same = ({ file: f }: BatchItem) =>
        f.name === file.name && f.size === file.size && f.lastModified === file.lastModified;
      if (this.items().some(same)) continue;
      const usage = this.usage();
      const problem =
        checkVideo(file, usage?.maxUploadBytes) ||
        checkLength(await videoSeconds(file), usage?.maxVideoSeconds);
      if (!this.checking()) return; // Signed out meanwhile.
      if (problem) problems.push(files.length > 1 ? `${file.name}: ${problem}` : problem);
      else
        this.items.update((items) => [
          ...items,
          {
            id: ++this.lastId,
            file,
            url: URL.createObjectURL(file),
            positions: {},
            cropOpen: items.length < OPEN_PREVIEWS,
            state: 'waiting',
            started: [],
          },
        ]);
    }
    this.issue.set(problems.join('\n'));
    this.checking.set(false);
  }

  remove(id: number) {
    this.issue.set('');
    this.keep((item) => item.id !== id);
  }

  // Moves the crop of one format of one video.
  move(id: number, preset: VideoPreset, position: number) {
    const item = this.item(id);
    if (!item || this.running()) return;
    this.patch(id, { positions: { ...item.positions, [preset]: clampPosition(position) } });
  }

  toggleCrop(id: number) {
    this.patch(id, { cropOpen: !this.item(id)?.cropOpen });
  }

  toggle(preset: VideoPreset) {
    const all: VideoPreset[] = ['VERTICAL', 'SQUARE', 'LANDSCAPE'];
    this.presets.update((on) => all.filter((p) => (p === preset) !== on.includes(p)));
  }

  cancel() {
    this.abort?.abort();
  }

  async start() {
    if (this.running() || this.checking() || !this.todo().jobs) return;
    const { signal: stop } = (this.abort = new AbortController());
    this.running.set(true);
    this.issue.set('');
    this.notice.set('');
    // Check the limits again first: another tab or device may have used them up.
    const usage = await this.api.usage().catch(() => null);
    if (stop.aborted) return this.finish();
    if (usage) this.usage.set(usage);
    if (this.blocked()) return this.finish();

    const total = this.todo().jobs;
    const several = this.items().length > 1;
    const problems: string[] = [];
    let started = 0;
    let last: VideoPreset = 'VERTICAL';
    for (const { id, file } of this.items()) {
      const before = started;
      try {
        await this.convert(id, stop, (preset) => {
          started++;
          last = preset;
        });
      } catch (error) {
        // Signed out: reset() already cleared everything.
        if (!this.item(id)) return;
        const text = explain(error, this.item(id)?.state === 'starting');
        this.patch(id, { state: 'waiting' });
        // Only this video is at fault: carry on with the others. Anything else stops the batch.
        const videoOnly = error instanceof WorkspaceError && [400, 404, 409].includes(error.status);
        if (videoOnly) {
          this.patch(id, { objectKey: undefined }); // The upload is unusable; send it again.
          problems.push(several ? `${file.name}: ${text}` : text);
          continue;
        }
        problems.unshift(text);
        break;
      }
      // One reload shows the first jobs; the dashboard then refreshes itself while they run.
      if (!before && started) this.changed.update((n) => n + 1);
    }
    this.keep((item) => item.state !== 'done');
    if (problems.length) {
      const lead = started
        ? `${started} of ${conversions(total)} started. The rest are still in this list.`
        : '';
      this.issue.set([lead, ...problems].filter(Boolean).join('\n'));
    } else {
      this.open.set(false);
      this.notice.set(
        started === 1
          ? `${presetLabel(last)} job started. It shows as Ready when it’s done.`
          : `${conversions(started)} started. Each one shows as Ready when it’s done.`,
      );
    }
    this.finish();
  }

  // Uploads one video (unless it's already in S3) and starts a job for each format left.
  private async convert(id: number, stop: AbortSignal, onStart: (preset: VideoPreset) => void) {
    const item = this.item(id);
    if (!item || stop.aborted) throw cancelled();
    let key = item.objectKey;
    const formats = this.formatsLeft(item);
    if (!key && formats.length) {
      this.patch(id, { state: 'preparing' });
      this.progress.set(0);
      const ticket = await this.api.createUpload(item.file.size, uploadFileName(item.file.name));
      if (stop.aborted) throw cancelled();
      this.patch(id, { state: 'uploading' });
      await this.api.upload(ticket, item.file, (p) => this.progress.set(p), stop);
      key = ticket.objectKey;
      this.patch(id, { objectKey: key });
    }
    this.patch(id, { state: 'starting' });
    for (const preset of formats) {
      if (stop.aborted) throw cancelled();
      try {
        await this.api.createJob(key!, preset, item.positions[preset]);
      } catch (error) {
        throw error instanceof WorkspaceError ? error : new Unconfirmed();
      }
      onStart(preset);
      this.patch(id, { started: [...(this.item(id)?.started ?? []), preset] });
    }
    this.patch(id, { state: 'done' });
  }

  private item(id: number) {
    return this.items().find((item) => item.id === id);
  }

  // Drops the other videos from the list and releases their preview links.
  private keep(wanted: (item: BatchItem) => boolean) {
    for (const item of this.items()) if (!wanted(item)) URL.revokeObjectURL(item.url);
    this.items.update((items) => items.filter(wanted));
  }

  private patch(id: number, change: Partial<BatchItem>) {
    this.items.update((items) =>
      items.map((item) => (item.id === id ? { ...item, ...change } : item)),
    );
  }

  private finish() {
    this.running.set(false);
    this.abort = undefined;
    this.changed.update((n) => n + 1);
  }

  private reset() {
    this.abort?.abort();
    this.abort = undefined;
    this.running.set(false);
    this.checking.set(false);
    this.open.set(false);
    this.usage.set(null);
    this.keep(() => false);
    this.presets.set(['VERTICAL']);
    this.issue.set('');
    this.notice.set('');
  }
}
