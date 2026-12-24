import { Component } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';

// Footer for every page: landing, workspace and the Privacy/Terms/Contact pages.
@Component({
  selector: 'vo-site-footer',
  imports: [RouterLink, RouterLinkActive],
  template: `
    <footer class="wrap">
      <a class="brand" routerLink="/"><img src="mark.svg" alt="" />VideoOps</a>
      <div>
        @for (link of links; track link.path) {
          <a [routerLink]="link.path" routerLinkActive="on" ariaCurrentWhenActive="page">{{
            link.label
          }}</a>
        }
      </div>
      <small>© 2026 VideoOps</small>
    </footer>
  `,
  styles: `
    :host {
      display: block;
      border-top: 1px solid var(--line);
    }
    a.on {
      text-decoration: underline;
      text-underline-offset: 4px;
    }
  `,
})
export class SiteFooter {
  readonly links = [
    { path: '/plans', label: 'Plans' },
    { path: '/privacy', label: 'Privacy' },
    { path: '/terms', label: 'Terms' },
    { path: '/contact', label: 'Contact' },
  ];
}
