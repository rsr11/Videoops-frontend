import type { Routes } from '@angular/router';
import { App } from './app';
import { signedIn } from './auth/signed-in.guard';
import { Dashboard } from './dashboard/dashboard';

// Components are imported eagerly: scripts/preview.mjs expects a single JS bundle.
export const routes: Routes = [
  { path: '', component: App, title: 'VideoOps — One video. Every format.' },
  {
    path: 'dashboard',
    component: Dashboard,
    canActivate: [signedIn],
    title: 'Dashboard — VideoOps',
  },
  { path: '**', redirectTo: '' },
];
