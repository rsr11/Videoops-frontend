import test from 'node:test';
import assert from 'node:assert/strict';
import { CONTACT_EMAIL, LAST_UPDATED, mailto } from '../src/app/info/site-info.ts';

test('contact links open an email with the subject filled in', () => {
  assert.match(CONTACT_EMAIL, /^[^@\s]+@[^@\s]+\.[a-z]{2,}$/);
  assert.equal(
    mailto('Privacy request'),
    `mailto:${CONTACT_EMAIL}?subject=VideoOps%3A%20Privacy%20request`,
  );
  // Characters with a meaning in URLs are escaped, so they can't break the link.
  assert.equal(mailto('A & B?').split('?subject=')[1], 'VideoOps%3A%20A%20%26%20B%3F');
});

test('the policy pages show a real date', () => {
  assert.ok(!isNaN(Date.parse(LAST_UPDATED)));
});
