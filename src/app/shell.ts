import { ViewportScroller } from '@angular/common';
import { Component, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { Theme } from './theme';

// Root component. It only hosts the active route; the landing page lives in App.
@Component({
  selector: 'vo-root',
  imports: [RouterOutlet],
  template: '<router-outlet />',
})
export class Shell {
  constructor() {
    inject(Theme); // Applies the light or dark theme on every page.
    // #section links stop below the sticky header. Same value as scroll-padding-top.
    inject(ViewportScroller).setOffset([0, 96]);
  }
}
