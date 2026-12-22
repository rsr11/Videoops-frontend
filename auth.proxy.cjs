// Local development only. Spring's current origin check is http://localhost:8080.
// Only translate an exact, same-origin browser request to a known auth endpoint.
const routes = new Map([
  ['/api/v1/auth/google/challenge', null],
  ['/api/v1/auth/google', 'videoops_google_nonce'],
  ['/api/v1/auth/refresh', 'videoops_refresh'],
  ['/api/v1/auth/logout', 'videoops_refresh'],
  ['/api/v1/auth/me', null],
]);
// Read-only workspace routes. They use the Bearer token only, never cookies.
const uuid = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const workspace = new RegExp(
  '^/api/v1/workspace/(?:usage|jobs(?:\\?[a-zA-Z0-9=&_]*)?|jobs/' + uuid + '(?:/download-url)?)$',
);

// Bearer writes: POST + JSON + Bearer + same Origin, never cookies.
// Workspace: request an upload URL, then start a job. Auth: sign out on every device.
const bearerWrites = new Set([
  '/api/v1/workspace/uploads',
  '/api/v1/workspace/jobs',
  '/api/v1/auth/logout-all',
]);

// Delete one finished job. DELETE + Bearer + same Origin, no body, never cookies.
const jobDelete = new RegExp('^/api/v1/workspace/jobs/' + uuid + '$');

module.exports = {
  '/api/': {
    target: 'http://127.0.0.1:8080',
    changeOrigin: false,
    bypass(req) {
      const { method, url, headers } = req;
      const read = method === 'GET' && (url === '/api/v1/auth/me' || workspace.test(url));
      const write = method === 'POST' && bearerWrites.has(url);
      const remove = method === 'DELETE' && jobDelete.test(url);
      const bearer = read || write || remove;
      if (!(routes.has(url) || bearer) || headers.host !== 'localhost:4200') return false;
      if (headers['sec-fetch-site'] && headers['sec-fetch-site'] !== 'same-origin') return false;
      if (bearer) {
        if (!headers.authorization?.startsWith('Bearer ')) return false;
        if (headers.origin && headers.origin !== 'http://localhost:4200') return false;
        if ((write || remove) && !headers.origin) return false;
        if (write && !/^application\/json(?:\s*;|$)/i.test(headers['content-type'] || ''))
          return false;
      } else {
        if (method !== 'POST' || headers.origin !== 'http://localhost:4200') return false;
        if (!/^application\/json(?:\s*;|$)/i.test(headers['content-type'] || '')) return false;
        delete headers.authorization;
      }
      const name = routes.get(url);
      const cookie =
        name &&
        headers.cookie
          ?.split(';')
          .map((c) => c.trim())
          .find((c) => c.startsWith(name + '='));
      delete headers.cookie;
      if (cookie) headers.cookie = cookie;
      for (const key of Object.keys(headers)) {
        if (key === 'forwarded' || key.startsWith('x-forwarded-')) delete headers[key];
      }
      headers.host = 'localhost:8080';
      if (headers.origin) headers.origin = 'http://localhost:8080';
    },
  },
};
