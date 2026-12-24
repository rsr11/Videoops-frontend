import { Component, computed, inject, signal, viewChild } from '@angular/core';
import { Session } from '../auth/session';
import { ConfirmDialog } from './confirm-dialog';
import { WorkspaceApi } from '../workspace/workspace-api';
import {
  MAX_UPLOAD_BYTES,
  formatBytes,
  formatDuration,
  planLabel,
  type Usage,
} from '../workspace/workspace.models';

const memberSince = new Intl.DateTimeFormat(undefined, { dateStyle: 'long' });

// Account: who is signed in, plan limits, and sign-out (this device or all devices).
@Component({
  selector: 'vo-account',
  imports: [ConfirmDialog],
  templateUrl: './account.html',
  styleUrl: './account.css',
})
export class Account {
  readonly session = inject(Session);
  private readonly api = inject(WorkspaceApi);
  private readonly confirm = viewChild.required(ConfirmDialog);

  readonly usage = signal<Usage | null>(null);
  readonly usageFailed = signal(false);
  readonly problem = signal('');

  readonly since = computed(() => {
    const created = new Date(this.session.user()?.createdAt ?? '');
    return isNaN(created.getTime()) ? '' : memberSince.format(created);
  });
  readonly limits = computed(() => {
    const u = this.usage();
    if (!u) return [];
    return [
      ...(u.plan ? [{ label: 'Plan', value: planLabel(u.plan) }] : []),
      { label: 'Jobs per day', value: String(u.dailyJobLimit) },
      { label: 'Jobs per month', value: String(u.monthlyJobLimit) },
      { label: 'Jobs in the queue at once', value: String(u.activeJobLimit) },
      { label: 'Uploads per day', value: String(u.dailyUploadLimit) },
      { label: 'Upload data per day', value: formatBytes(u.dailyUploadByteLimit) },
      ...(u.maxVideoSeconds
        ? [{ label: 'Longest video', value: formatDuration(u.maxVideoSeconds) }]
        : []),
      { label: 'Largest video', value: formatBytes(u.maxUploadBytes ?? MAX_UPLOAD_BYTES) },
      ...(u.retentionDays ? [{ label: 'Videos kept for', value: u.retentionDays + ' days' }] : []),
    ];
  });

  constructor() {
    this.api.usage().then(
      (usage) => this.usage.set(usage),
      () => this.usageFailed.set(true),
    );
  }

  logout() {
    void this.session.logout();
  }

  async logoutEverywhere() {
    this.problem.set('');
    if (!(await this.confirm().ask())) return;
    const result = await this.session.logoutAll();
    // 'done': the session is gone; the workspace layout sends us to the landing page.
    if (result === 'rate-limited') this.problem.set('Too many attempts. Try again in a minute.');
    if (result === 'failed')
      this.problem.set('Couldn’t sign out everywhere. Check your connection and try again.');
  }
}
