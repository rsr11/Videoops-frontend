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
test('workspace reads need a bearer token, never forward cookies, and stay read-only', () => {
  const id = '/api/v1/workspace/jobs/a5b92b13-5911-498b-b529-a8506dd0f970';
  const get = (url) => ({
    ...post({ origin: undefined, authorization: 'Bearer example' }),
    url,
    method: 'GET',
  });
  for (const url of [
    '/api/v1/workspace/usage',
    '/api/v1/workspace/jobs',
    '/api/v1/workspace/jobs?page=0&size=10',
    id,
    id + '/download-url',
  ]) {
    const req = get(url);
    assert.equal(bypass(req), undefined, url);
    assert.equal(req.headers.cookie, undefined);
    assert.equal(req.headers.host, 'localhost:8080');
  }
  for (const url of [
    '/api/v1/workspace/uploads',
    '/api/v1/workspace/jobs/not-a-uuid',
    id + '/../../auth/refresh',
    '/api/v1/workspace/jobs?page=0%26x',
    '/api/v1/jobs',
  ]) {
    assert.equal(bypass(get(url)), false, url);
  }
  assert.equal(bypass({ ...get('/api/v1/workspace/usage'), method: 'POST' }), false);
  const anonymous = get('/api/v1/workspace/usage');
  delete anonymous.headers.authorization;
  assert.equal(bypass(anonymous), false);
  const foreign = get('/api/v1/workspace/usage');
  foreign.headers.origin = 'http://example.org';
  assert.equal(bypass(foreign), false);
});
test('workspace writes are limited to upload tickets and job creation', () => {
  const write = (url, extra = {}) => ({
    ...post({ authorization: 'Bearer example', ...extra }),
    url,
  });
  for (const url of ['/api/v1/workspace/uploads', '/api/v1/workspace/jobs']) {
    const req = write(url, { cookie: 'videoops_refresh=secret' });
    assert.equal(bypass(req), undefined, url);
    assert.equal(req.headers.cookie, undefined);
    assert.equal(req.headers.origin, 'http://localhost:8080');
  }
  assert.equal(bypass(write('/api/v1/workspace/jobs?page=0')), false);
  assert.equal(bypass(write('/api/v1/workspace/usage')), false);
  assert.equal(bypass(write('/api/v1/workspace/uploads', { authorization: undefined })), false);
  assert.equal(bypass(write('/api/v1/workspace/uploads', { origin: 'http://example.org' })), false);
  assert.equal(bypass(write('/api/v1/workspace/uploads', { origin: undefined })), false);
  assert.equal(bypass(write('/api/v1/workspace/uploads', { 'content-type': 'text/plain' })), false);
  assert.equal(bypass({ ...write('/api/v1/workspace/uploads'), method: 'PUT' }), false);
});

test('sign out everywhere keeps the bearer token and never forwards cookies', () => {
  const req = {
    ...post({ authorization: 'Bearer example', cookie: 'videoops_refresh=secret' }),
    url: '/api/v1/auth/logout-all',
  };
  assert.equal(bypass(req), undefined);
  assert.equal(req.headers.authorization, 'Bearer example');
  assert.equal(req.headers.cookie, undefined);
  assert.equal(req.headers.origin, 'http://localhost:8080');
  const without = { ...post(), url: '/api/v1/auth/logout-all' };
  assert.equal(bypass(without), false);
  const plain = {
    ...post({ authorization: 'Bearer example', 'content-type': 'text/plain' }),
    url: '/api/v1/auth/logout-all',
  };
  assert.equal(bypass(plain), false);
  const read = {
    ...post({ authorization: 'Bearer example' }),
    url: '/api/v1/auth/logout-all',
    method: 'GET',
  };
  assert.equal(bypass(read), false);
});

test('job delete: one job id, bearer and same origin only', () => {
  const id = '/api/v1/workspace/jobs/a5b92b13-5911-498b-b529-a8506dd0f970';
  const del = (url, extra = {}) => ({
    ...post({ authorization: 'Bearer example', 'content-type': undefined, ...extra }),
    url,
    method: 'DELETE',
  });
  const req = del(id, { cookie: 'videoops_refresh=secret' });
  assert.equal(bypass(req), undefined);
  assert.equal(req.headers.cookie, undefined);
  for (const url of [
    id + '/download-url',
    '/api/v1/workspace/jobs',
    '/api/v1/workspace/jobs/not-a-uuid',
    '/api/v1/workspace/usage',
  ]) {
    assert.equal(bypass(del(url)), false, url);
  }
  assert.equal(bypass(del(id, { authorization: undefined })), false);
  assert.equal(bypass(del(id, { origin: undefined })), false);
  assert.equal(bypass(del(id, { origin: 'http://example.org' })), false);
  assert.equal(bypass(del(id, { 'sec-fetch-site': 'cross-site' })), false);
});
