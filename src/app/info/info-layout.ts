import { Component, inject } from '@angular/core';
import { RouterLink, RouterOutlet } from '@angular/router';
import { Session } from '../auth/session';
import { SiteFooter } from '../site-footer';
import { ThemeToggle } from '../theme';

// Shell for the Plans, Privacy, Terms and Contact pages: slim header, the page, footer.
@Component({
  selector: 'vo-info',
  imports: [RouterLink, RouterOutlet, SiteFooter, ThemeToggle],
  templateUrl: './info-layout.html',
  styleUrl: './info-layout.css',
})
export class InfoLayout {
  readonly session = inject(Session);
}
