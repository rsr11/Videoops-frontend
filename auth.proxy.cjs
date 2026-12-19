// Local development only. Spring's current origin check is http://localhost:8080.
// Only translate an exact, same-origin browser request to a known auth endpoint.
const routes = new Map([
  ['/api/v1/auth/google/challenge', null],
  ['/api/v1/auth/google', 'videoops_google_nonce'],
  ['/api/v1/auth/refresh', 'videoops_refresh'],
  ['/api/v1/auth/logout', 'videoops_refresh'],
  ['/api/v1/auth/me', null],
]);

module.exports = {
  '/api/': {
    target: 'http://127.0.0.1:8080',
    changeOrigin: false,
    bypass(req) {
      const { method, url, headers } = req;
      const me = url === '/api/v1/auth/me';
      if (!routes.has(url) || headers.host !== 'localhost:4200') return false;
      if (headers['sec-fetch-site'] && headers['sec-fetch-site'] !== 'same-origin') return false;
      if (me) {
        if (method !== 'GET' || !headers.authorization?.startsWith('Bearer ')) return false;
        if (headers.origin && headers.origin !== 'http://localhost:4200') return false;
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
