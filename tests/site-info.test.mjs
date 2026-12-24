import test from 'node:test';
import assert from 'node:assert/strict';
import { CONTACT_EMAIL, LAST_UPDATED, gmail, mailto } from '../src/app/info/site-info.ts';

test('contact links open an email with the subject filled in', () => {
  assert.match(CONTACT_EMAIL, /^[^@\s]+@[^@\s]+\.[a-z]{2,}$/);
  assert.equal(
    mailto('Privacy request'),
    `mailto:${CONTACT_EMAIL}?subject=VideoOps%3A%20Privacy%20request`,
  );
  // Characters with a meaning in URLs are escaped, so they can't break the link.
  assert.equal(mailto('A & B?').split('?subject=')[1], 'VideoOps%3A%20A%20%26%20B%3F');
});

test('a message can be filled in, for an email app or for Gmail', () => {
  const body = 'What worked?\r\nA & B';
  assert.equal(new URL(mailto('Hi', body)).searchParams.get('body'), body);
  const url = new URL(gmail('Hi', body));
  assert.equal(url.searchParams.get('to'), CONTACT_EMAIL);
  assert.equal(url.searchParams.get('su'), 'VideoOps: Hi');
  assert.equal(url.searchParams.get('body'), body);
});

test('the policy pages show a real date', () => {
  assert.ok(!isNaN(Date.parse(LAST_UPDATED)));
});
