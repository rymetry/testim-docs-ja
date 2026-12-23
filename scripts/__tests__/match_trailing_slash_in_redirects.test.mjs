import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { allowTrailingSlash } from '../../src/lib/match-trailing-slash-in-redirects.mjs';

const redirect = (src) => ({ src, headers: { Location: '/docs/new' }, status: 301 });

describe('allowTrailingSlash', () => {
  it('makes a redirect match with and without a trailing slash', () => {
    const [{ src, ...rest }] = allowTrailingSlash([redirect('^/docs/old$')]);

    assert.deepEqual(rest, { headers: { Location: '/docs/new' }, status: 301 });
    const pattern = new RegExp(src);
    assert.match('/docs/old', pattern);
    assert.match('/docs/old/', pattern);
    assert.doesNotMatch('/docs/old/child', pattern);
    assert.doesNotMatch('/docs/older', pattern);
    assert.doesNotMatch('/docs/old//', pattern);
  });

  it('leaves patterns that already end with a slash', () => {
    for (const src of ['^/$', '^/docs/old/$', '^/docs/old/?$']) {
      assert.deepEqual(allowTrailingSlash([redirect(src)]), [redirect(src)]);
    }
  });

  it('leaves routes that are not redirects', () => {
    const routes = [
      { handle: 'filesystem' },
      { src: '^/_astro/(.*)$', headers: { 'cache-control': 'public' }, continue: true },
      { src: '^/.*$', dest: '/404.html', status: 404 },
    ];

    assert.deepEqual(allowTrailingSlash(routes), routes);
  });
});
