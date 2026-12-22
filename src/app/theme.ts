import { Component, Injectable, computed, effect, inject, signal } from '@angular/core';
import { Icon } from './icons';

// Only written when the visitor picks a theme that differs from their device's.
// src/index.html reads the same key before the first paint, so there is no flash.
const KEY = 'videoops.theme';
type Choice = 'light' | 'dark' | null;
function stored(): Choice {
  try {
    const value = localStorage.getItem(KEY);
    return value === 'light' || value === 'dark' ? value : null;
  } catch {
    return null;
  }
}

// Light or dark. Follows the device until the visitor switches. The colours are the
// light-dark() pairs at the top of styles.css; this only sets <html data-theme>.
@Injectable({ providedIn: 'root' })
export class Theme {
  private readonly device = matchMedia('(prefers-color-scheme: dark)');
  private readonly deviceDark = signal(this.device.matches);
  private readonly choice = signal<Choice>(stored());
  readonly dark = computed(() => (this.choice() ? this.choice() === 'dark' : this.deviceDark()));

  constructor() {
    this.device.addEventListener('change', (event) => this.deviceDark.set(event.matches));
    // Keep other open tabs in step. key is null when storage is cleared.
    addEventListener('storage', (event) => {
      if (event.key === KEY || event.key === null) this.choice.set(stored());
    });
    effect(() => {
      const choice = this.choice();
      if (choice) document.documentElement.dataset['theme'] = choice;
      else delete document.documentElement.dataset['theme'];
      // Colours the browser's own bar on phones. Same values as --paper.
      document
        .querySelector('meta[name="theme-color"]')
        ?.setAttribute('content', this.dark() ? '#131312' : '#fcf9f5');
    });
  }

  // Switching back to the device's own theme forgets the choice and follows the device again.
  toggle() {
    const dark = !this.dark();
    const choice: Choice = dark === this.deviceDark() ? null : dark ? 'dark' : 'light';
    this.choice.set(choice);
    try {
      if (choice) localStorage.setItem(KEY, choice);
      else localStorage.removeItem(KEY);
    } catch {
      /* Storage blocked: the choice lasts until the page is reloaded. */
    }
  }
}

@Component({
  selector: 'vo-theme-toggle',
  imports: [Icon],
  template: `
    <button type="button" [attr.aria-label]="label()" [title]="label()" (click)="theme.toggle()">
      <vo-icon [name]="theme.dark() ? 'sun' : 'moon'" />
    </button>
  `,
  styles: `
    :host {
      display: inline-flex;
      flex: none;
    }
    button {
      display: grid;
      place-items: center;
      width: 44px;
      height: 44px;
      border-radius: 50%;
      font-size: 20px;
    }
    button:hover {
      background: var(--fill);
    }
  `,
})
export class ThemeToggle {
  readonly theme = inject(Theme);
  readonly label = computed(() =>
    this.theme.dark() ? 'Switch to light theme' : 'Switch to dark theme',
  );
}
