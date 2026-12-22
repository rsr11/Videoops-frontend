import { inject } from '@angular/core';
import { Router, type CanActivateFn } from '@angular/router';
import { Session } from './session';

// Lets signed-in users through. Others go to the landing page with the sign-in
// dialog open; after signing in they are sent on to the dashboard.
export const signedIn: CanActivateFn = async () => {
  const session = inject(Session);
  const router = inject(Router);
  await session.ready();
  return session.user()
    ? true
    : router.createUrlTree(['/'], { queryParams: { next: 'dashboard' } });
};
