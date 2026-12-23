// Facts shown on the Privacy, Terms and Contact pages. No imports, so `node --test` can load it.

export const OWNER = 'Rajeshwar Singh';
export const CONTACT_EMAIL = 'rajeshwar.singh45411@gmail.com';
// Change this whenever the Privacy or Terms text changes.
export const LAST_UPDATED = '23 December 2026';

// An email link with the subject filled in, e.g. mailto('Privacy request').
export function mailto(subject: string) {
  return `mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent('VideoOps: ' + subject)}`;
}
