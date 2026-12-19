import { Component, effect, inject } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { Session } from '../auth/session';

@Component({
  selector: 'vo-dashboard',
  imports: [RouterLink],
  templateUrl: './dashboard.html',
  styleUrl: './dashboard.css',
})
export class Dashboard {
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
