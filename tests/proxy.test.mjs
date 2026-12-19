import test from 'node:test';
import assert from 'node:assert/strict';
import config from '../auth.proxy.cjs';
const { bypass } = config['/api/'];
function post(overrides = {}) {
  return {
    url: '/api/v1/auth/refresh',
    method: 'POST',
    headers: {
      host: 'localhost:4200',
      origin: 'http://localhost:4200',
      'content-type': 'application/json',
      cookie: 'other=test; videoops_google_nonce=example; videoops_refresh=sample',
      ...overrides,
    },
  };
}
test('dev proxy translates only a verified local origin and sends only the relevant cookie', () => {
  for (const [endpoint, cookie] of [
    ['google/challenge', undefined],
    ['google', 'videoops_google_nonce=example'],
    ['refresh', 'videoops_refresh=sample'],
    ['logout', 'videoops_refresh=sample'],
  ]) {
    const req = post();
    req.url = '/api/v1/auth/' + endpoint;
    assert.equal(bypass(req), undefined);
    assert.equal(req.headers.cookie, cookie);
    assert.equal(req.headers.origin, 'http://localhost:8080');
    assert.equal(req.headers.host, 'localhost:8080');
  }
});
test('dev proxy denies missing, foreign or opaque origins, non-JSON posts, and unknown routes', () => {
  for (const change of [
    { origin: undefined },
    { origin: 'null' },
    { origin: 'http://example.org' },
    { host: 'example.org:4200' },
    { 'content-type': 'text/plain' },
    { 'sec-fetch-site': 'cross-site' },
  ]) {
    assert.equal(bypass(post(change)), false);
  }
  assert.equal(bypass({ ...post(), url: '/api/v1/auth/register' }), false);
  assert.equal(bypass({ ...post(), method: 'GET' }), false);
});
test('profile requests require a bearer token and never forward cookies', () => {
  const req = { ...post({ origin: undefined }), url: '/api/v1/auth/me', method: 'GET' };
  assert.equal(bypass(req), false);
  req.headers.authorization = 'Bearer example';
  assert.equal(bypass(req), undefined);
  assert.equal(req.headers.cookie, undefined);
});
