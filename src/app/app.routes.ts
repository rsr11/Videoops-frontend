import type { Routes } from '@angular/router';
import { App } from './app';
import { signedIn } from './auth/signed-in.guard';
import { Account } from './dashboard/account';
import { Dashboard } from './dashboard/dashboard';
import { JobHistory } from './dashboard/history';
import { WorkspaceLayout } from './dashboard/layout';

// Components are imported eagerly: scripts/preview.mjs expects a single JS bundle.
export const routes: Routes = [
  { path: '', component: App, title: 'VideoOps — One video. Every format.' },
  {
    path: 'dashboard',
    component: WorkspaceLayout,
    canActivate: [signedIn],
    children: [
      { path: '', component: Dashboard, title: 'Dashboard — VideoOps' },
      { path: 'jobs', component: JobHistory, title: 'Jobs — VideoOps' },
      { path: 'account', component: Account, title: 'Account — VideoOps' },
    ],
  },
  { path: '**', redirectTo: '' },
];
