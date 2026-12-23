import { Component, inject, OnDestroy, OnInit, signal } from '@angular/core';
import { AuthApi, AuthFailure, type Challenge } from './auth-api';
import { Session } from './session';

interface IdentityServices {
  initialize(config: {
    client_id: string;
    nonce: string;
    auto_select: false;
    callback: (result: { credential?: string }) => void;
  }): void;
  renderButton(
    parent: HTMLElement,
    options: {
      type: 'standard';
      theme: 'outline';
      shape: 'pill';
      size: 'large';
      width: number;
      text: 'continue_with';
    },
  ): void;
}

const TOO_MANY = 'Too many sign-in attempts. Wait a minute, then try again.';

function signInProblem(error: unknown) {
  const { status, code } = error instanceof AuthFailure ? error : { status: 0, code: '' };
  if (code === 'SIGNUPS_CLOSED')
    return 'New sign-ups are closed for now because the beta is full. If you already have an account, sign in with the same Gmail address.';
  if (status === 409)
    return 'This account can’t be linked automatically. Try a different Gmail account.';
  if (status === 401) return 'Google sign-in was rejected or expired. Please try again.';
  if (status === 429) return TOO_MANY;
  return 'We couldn’t verify your account. Check the API and try again.';
}

@Component({
  selector: 'vo-google-button',
  template: `
    @if (!session.onlineBuild) {
      <p>
        Start the Angular development server to sign in. This offline copy supports local previews.
      </p>
    } @else if (wrongHost) {
      <p>
        Sign-in uses <a href="http://localhost:4200/">http://localhost:4200</a>. Open that address
        and try again.
      </p>
    } @else {
      <p>
        Choose a verified &#64;gmail.com address. This build supports personal Gmail accounts only.
      </p>
      @if (challenge()) {
        <iframe
          title="Continue with Google"
          src="google-button.html"
          #frame
          allow="identity-credentials-get"
          (load)="mount(frame)"
          [hidden]="state() !== 'ready'"
        ></iframe>
      }
      @if (state() === 'loading') {
        <p role="status">Preparing Google sign-in…</p>
      }
      @if (state() === 'submitting') {
        <p role="status">Verifying your account…</p>
      }
      @if (error()) {
        <p role="alert">{{ error() }}</p>
        <button class="pill dark" (click)="prepare()">Try again</button>
      }
    }
  `,
  styles: `
    :host {
      display: block;
    }
    iframe {
      width: 100%;
      height: 52px;
      border: 0;
      vertical-align: middle;
      /* The button's page is light; without this, browsers put a white box behind it
         in the dark theme. */
      color-scheme: light;
    }
    iframe[hidden] {
      display: block;
      visibility: hidden;
      height: 0;
    }
  `,
})
export class GoogleButton implements OnInit, OnDestroy {
  readonly session = inject(Session);
  private readonly api = inject(AuthApi);
  readonly wrongHost = location.origin === 'http://127.0.0.1:4200';
  readonly state = signal<'loading' | 'ready' | 'submitting' | 'failed'>('loading');
  readonly error = signal('');
  readonly challenge = signal<Challenge | null>(null);
  private timer?: ReturnType<typeof setTimeout>;
  private attempt = 0;
  private started = 0;
  private mounted = false;

  ngOnInit() {
    if (this.session.onlineBuild && !this.wrongHost) void this.prepare();
  }

  async prepare() {
    const attempt = ++this.attempt;
    this.error.set('');
    this.state.set('loading');
    this.started = Date.now();
    this.mounted = false;
    try {
      const challenge = await this.api.challenge();
      if (attempt !== this.attempt) return;
      this.timer = setTimeout(
        () => this.fail('Google did not load. Check your connection and try again.'),
        15000,
      );
      this.challenge.set(challenge);
    } catch (e) {
      if (attempt !== this.attempt) return;
      this.fail(
        e instanceof AuthFailure && e.status === 403
          ? 'Sign-in was blocked. Check the local origin and proxy settings.'
          : e instanceof AuthFailure && e.status === 429
            ? TOO_MANY
            : 'Can’t reach VideoOps sign-in. Start the API on port 8080 and try again.',
      );
    }
  }

  mount(frame: HTMLIFrameElement) {
    const challenge = this.challenge();
    if (!challenge || this.mounted || this.state() !== 'loading') return;
    this.mounted = true;
    const attempt = this.attempt;
    try {
      const win = frame.contentWindow as
        (Window & { google?: { accounts: { id: IdentityServices } } }) | null;
      const gis = win?.google?.accounts.id;
      const root = frame.contentDocument?.getElementById('button');
      if (!gis || !root) throw new Error();
      gis.initialize({
        client_id: challenge.clientId,
        nonce: challenge.nonce,
        auto_select: false,
        callback: (result) => void this.submit(attempt, result.credential),
      });
      this.state.set('ready');
      gis.renderButton(root, {
        type: 'standard',
        theme: 'outline',
        shape: 'pill',
        size: 'large',
        text: 'continue_with',
        width: Math.min(320, Math.max(200, Math.floor(frame.clientWidth - 12))),
      });
      clearTimeout(this.timer);
      this.timer = setTimeout(
        () => this.fail('This sign-in request expired. Start a new one.'),
        Math.max(0, this.started + 295000 - Date.now()),
      );
    } catch {
      this.fail('Google sign-in could not load. Check your connection and browser settings.');
    }
  }

  private async submit(attempt: number, idToken?: string) {
    const challenge = this.challenge();
    if (this.attempt !== attempt || this.state() !== 'ready' || !challenge) return;
    if (!idToken || Date.now() - this.started >= 300000)
      return this.fail('Please start a new sign-in request.');
    clearTimeout(this.timer);
    this.state.set('submitting');
    try {
      await this.session.signIn(idToken, challenge.nonce);
    } catch (e) {
      if (attempt !== this.attempt) return;
      this.fail(signInProblem(e));
    }
  }

  private fail(message: string) {
    clearTimeout(this.timer);
    ++this.attempt;
    this.challenge.set(null);
    this.state.set('failed');
    this.error.set(message);
  }

  ngOnDestroy() {
    this.attempt++;
    clearTimeout(this.timer);
  }
}
