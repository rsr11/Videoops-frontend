import type { Routes } from '@angular/router';
import { App } from './app';

// Components are imported eagerly: scripts/preview.mjs expects a single JS bundle.
export const routes: Routes = [
  { path: '', component: App },
  { path: '**', redirectTo: '' },
];
