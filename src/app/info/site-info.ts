// Facts shown on the Plans, Privacy, Terms and Contact pages. No imports, so `node --test`
// can load it.

export const OWNER = 'Rajeshwar Singh';
export const CONTACT_EMAIL = 'rajeshwar.singh45411@gmail.com';
// Change this whenever the Privacy or Terms text changes.
export const LAST_UPDATED = '24 December 2026';

// An email link with the subject filled in, e.g. mailto('Privacy request').
export function mailto(subject: string, body = '') {
  const link = `mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent('VideoOps: ' + subject)}`;
  return body ? `${link}&body=${encodeURIComponent(body)}` : link;
}

// The same, as a new message in Gmail on the web. Many PCs have no email app set up for
// mailto links, and everyone who signs in has a Gmail account.
export function gmail(subject: string, body = '') {
  const fields = { view: 'cm', fs: '1', to: CONTACT_EMAIL, su: 'VideoOps: ' + subject, body };
  return 'https://mail.google.com/mail/?' + new URLSearchParams(fields);
}

export const FEEDBACK_QUESTIONS = [
  'What were you trying to do?',
  'What worked, and what was confusing or broken?',
  'Which device and browser did you use?',
  'Would you use VideoOps again? Why, or why not?',
];
// The questions with room for an answer under each.
export const FEEDBACK_BODY = FEEDBACK_QUESTIONS.join('\r\n\r\n\r\n') + '\r\n';
