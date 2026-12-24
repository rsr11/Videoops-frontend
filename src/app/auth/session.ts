import { Injectable, OnDestroy, inject, signal } from '@angular/core';
import { AuthApi, AuthFailure, type Grant, type User } from './auth-api';

// This hint contains no identity or credentials. A failed logout must not automatically
// restore a refresh cookie that Spring may not have received a request to revoke.
const HINT = 'videoops.session.v1';
type Hint = 'active' | 'logout-pending' | 'none';
function hint(): Hint {
  try {
    const value = localStorage.getItem(HINT);
    return value === 'active' || value === 'logout-pending' ? value : 'none';
  } catch {
    return 'none';
  }
}
function remember(value: Hint) {
  try {
    if (value === 'none') localStorage.removeItem(HINT);
    else localStorage.setItem(HINT, value);
  } catch {
    /* Sign-in still works for this page when storage is blocked. */
  }
}

@Injectable({ providedIn: 'root' })
export class Session implements OnDestroy {
  private readonly api = inject(AuthApi);
  readonly user = signal<User | null>(null);
  readonly busy = signal(false);
  readonly exchanging = signal(false);
  readonly notice = signal('');
  readonly expired = signal(false);
  readonly pendingLogout = signal(false);
  readonly onlineBuild = location.protocol !== 'file:';
  private token = '';
  private expires = 0;
  private timer?: ReturnType<typeof setTimeout>;
  private refreshTask?: Promise<void>;
  private version = 0;
  private readonly channel =
    this.onlineBuild && typeof BroadcastChannel !== 'undefined'
      ? new BroadcastChannel('videoops.session.events')
      : null;

  constructor() {
    if (!this.onlineBuild) return;
    if (this.channel)
      this.channel.onmessage = ({ data }) => {
        if (data === 'logout' || data === 'logout-pending') {
          this.clear();
          this.pendingLogout.set(data === 'logout-pending');
          this.notice.set(data === 'logout-pending' ? 'Sign-out needs to be retried.' : '');
        }
        if (data === 'login') {
          this.clear();
          this.pendingLogout.set(false);
          void this.restore();
        }
      };
    if (hint() === 'active') void this.restore();
    if (hint() === 'logout-pending') this.pendingLogout.set(true);
    document.addEventListener('visibilitychange', this.onVisible);
  }

  // The backend revokes a session on refresh-token replay. Hold a browser-wide
  // lock until the browser has processed Set-Cookie, including across tabs.
  private serialize<T>(work: () => Promise<T>): Promise<T> {
    return navigator.locks ? navigator.locks.request('videoops.session.cookie', work) : work();
  }

  private clear() {
    this.expired.set(false);
    ++this.version;
    clearTimeout(this.timer);
    this.token = '';
    this.expires = 0;
    this.user.set(null);
    this.busy.set(false);
  }

  private async accept(grant: Grant, version: number) {
    const expiry = Date.now() + grant.expiresIn * 1000;
    const profile = await this.api.me(grant.accessToken);
    if (version !== this.version) return;
    if (profile.userId !== grant.user.userId) throw new AuthFailure(401);
    this.token = grant.accessToken;
    this.expires = expiry;
    this.user.set(profile);
    this.notice.set('');
    remember('active');
    clearTimeout(this.timer);
    const ahead = Math.min(60000, grant.expiresIn * 200);
    this.timer = setTimeout(
      () => void this.restore(),
      Math.max(1000, this.expires - Date.now() - ahead),
    );
  }

  async signIn(idToken: string, nonce: string) {
    if (this.busy() || this.pendingLogout()) throw new AuthFailure(409);
    this.clear();
    const version = this.version;
    this.busy.set(true);
    this.exchanging.set(true);
    this.notice.set('');
    try {
      await this.serialize(async () => {
        if (version !== this.version) return;
        const grant = await this.api.login(idToken, nonce);
        if (version !== this.version) return;
        remember('active');
        await this.accept(grant, version);
        if (this.user()) this.channel?.postMessage('login');
      });
    } finally {
      this.exchanging.set(false);
      if (this.version === version) this.busy.set(false);
    }
  }

  restore(): Promise<void> {
    if (this.refreshTask) return this.refreshTask;
    if (this.busy() || this.pendingLogout() || !this.onlineBuild) return Promise.resolve();
    const version = this.version;
    this.busy.set(true);
    this.refreshTask = this.serialize(async () => {
      if (version !== this.version || hint() === 'logout-pending') return;
      const grant = await this.api.refresh();
      if (version === this.version) await this.accept(grant, version);
    })
      .catch((error) => {
        if (version !== this.version) return;
        this.clear();
        if (error instanceof AuthFailure && error.status === 401) {
          remember('none');
          this.expired.set(true);
          this.notice.set('Your session has expired. Sign in again.');
        } else {
          this.notice.set('Could not restore your session. Check your connection and retry.');
        }
      })
      .finally(() => {
        if (version === this.version) this.busy.set(false);
        this.refreshTask = undefined;
      });
    return this.refreshTask;
  }
  // Authorization header value for API calls, or '' when signed out.
  // Never log, store or display the result.
  authorization(): string {
    return this.token ? 'Bearer ' + this.token : '';
  }

  // Waits for a restore that is already running (e.g. after a page reload).
  // Never starts one, so signed-out visitors don't trigger a refresh request.
  ready(): Promise<void> {
    return this.refreshTask ?? Promise.resolve();
  }

  private onVisible = () => {
    if (!document.hidden && this.token && this.expires - Date.now() < 60000) void this.restore();
  };

  async logout() {
    if (this.busy()) return;
    this.clear();
    this.busy.set(true);
    this.pendingLogout.set(true);
    remember('logout-pending');
    this.notice.set('');
    try {
      await this.serialize(() => this.api.logout());
      remember('none');
      this.pendingLogout.set(false);
      this.channel?.postMessage('logout');
    } catch {
      this.channel?.postMessage('logout-pending');
      this.notice.set('Sign-out could not be confirmed. Check your connection and retry.');
    } finally {
      this.busy.set(false);
    }
  }

  // Signs out every device. 'done' also covers "already signed out" (401 after a refresh
  // attempt). Other tabs are told via the same 'logout' message as a normal sign-out.
  async logoutAll(): Promise<'done' | 'rate-limited' | 'failed'> {
    if (this.busy() || !this.token) return 'failed';
    let status = await this.tryLogoutAll();
    if (status === 401) {
      // An expired access token also gives 401; refresh once so other devices really
      // get signed out, instead of only this one.
      await this.restore();
      if (this.token) status = await this.tryLogoutAll();
    }
    if (status !== 204 && status !== 401) return status === 429 ? 'rate-limited' : 'failed';
    this.clear();
    remember('none');
    this.pendingLogout.set(false);
    // Like an expired session: the landing banner then offers "Sign in again".
    this.expired.set(true);
    this.notice.set('You’ve been signed out on all devices.');
    this.channel?.postMessage('logout');
    return 'done';
  }

  private async tryLogoutAll(): Promise<number> {
    const token = this.token;
    this.busy.set(true);
    try {
      await this.serialize(() => this.api.logoutAll(token));
      return 204;
    } catch (error) {
      return error instanceof AuthFailure ? error.status : 0;
    } finally {
      this.busy.set(false);
    }
  }

  ngOnDestroy() {
    this.clear();
    this.channel?.close();
    document.removeEventListener('visibilitychange', this.onVisible);
  }
}
