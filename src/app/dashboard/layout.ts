import { Component, effect, inject } from '@angular/core';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { Session } from '../auth/session';
import { SiteFooter } from '../site-footer';
import { ThemeToggle } from '../theme';

// Signed-in shell: header, Overview/Jobs navigation and the active page.
@Component({
  selector: 'vo-workspace',
  imports: [RouterLink, RouterLinkActive, RouterOutlet, SiteFooter, ThemeToggle],
  templateUrl: './layout.html',
  styleUrl: './layout.css',
})
export class WorkspaceLayout {
  readonly session = inject(Session);
  private readonly router = inject(Router);

  constructor() {
    // Leave when the session ends: sign-out here or in another tab, or expiry.
    effect(() => {
      if (!this.session.user()) void this.router.navigateByUrl('/');
    });
  }

  logout() {
    void this.session.logout();
  }
}
