import type { Routes } from '@angular/router';
import { App } from './app';
import { signedIn } from './auth/signed-in.guard';
import { Account } from './dashboard/account';
import { Dashboard } from './dashboard/dashboard';
import { JobHistory } from './dashboard/history';
import { WorkspaceLayout } from './dashboard/layout';
import { Contact } from './info/contact';
import { InfoLayout } from './info/info-layout';
import { Plans } from './info/plans';
import { Privacy } from './info/privacy';
import { Terms } from './info/terms';

// Components are imported eagerly: scripts/preview.mjs expects a single JS bundle.
export const routes: Routes = [
  { path: '', pathMatch: 'full', component: App, title: 'VideoOps — One video. Every format.' },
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
  {
    // Public pages: no sign-in needed (Google's sign-in setup links to /privacy and /terms).
    path: '',
    component: InfoLayout,
    children: [
      { path: 'plans', component: Plans, title: 'Plans — VideoOps' },
      { path: 'privacy', component: Privacy, title: 'Privacy policy — VideoOps' },
      { path: 'terms', component: Terms, title: 'Terms of use — VideoOps' },
      { path: 'contact', component: Contact, title: 'Contact — VideoOps' },
    ],
  },
  { path: '**', redirectTo: '' },
];
