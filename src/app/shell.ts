import { Component } from '@angular/core';
import { RouterOutlet } from '@angular/router';

// Root component. It only hosts the active route; the landing page lives in App.
@Component({
  selector: 'vo-root',
  imports: [RouterOutlet],
  template: '<router-outlet />',
})
export class Shell {}
