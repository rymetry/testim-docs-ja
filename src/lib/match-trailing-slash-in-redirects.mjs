import { readFile, writeFile } from 'node:fs/promises';

/** @typedef {{ src?: string; status?: number; headers?: Record<string, string> }} VercelRoute */

/**
 * @param {VercelRoute[]} routes
 * @returns {VercelRoute[]}
 */
export function allowTrailingSlash(routes) {
  return routes.map((route) =>
    route.src && route.headers?.Location
      ? { ...route, src: route.src.replace(/(?<![/?])\$$/, '/?$') }
      : route
  );
}

/**
 * `@astrojs/vercel` は `redirects` を `^/docs/changelog$` の形の規則に変換するため、
 * 静的ビルドではそのままだと `/docs/changelog/` が 404 になる。Astro の `trailingSlash` は、
 * 現在のページも片方の URL から転送するので代わりにならない。
 *
 * Astro はアダプターのフックを最初に呼ぶので、ここでは出力済みの config.json を読める。
 *
 * @returns {import('astro').AstroIntegration}
 */
export default function matchTrailingSlashInRedirects() {
  /** @type {URL} */
  let configUrl;

  return {
    name: 'match-trailing-slash-in-redirects',
    hooks: {
      'astro:config:done': ({ config }) => {
        configUrl = new URL('./.vercel/output/config.json', config.root);
      },
      'astro:build:done': async () => {
        const deployment = JSON.parse(await readFile(configUrl, 'utf8'));
        deployment.routes = allowTrailingSlash(deployment.routes);
        await writeFile(configUrl, `${JSON.stringify(deployment, null, '\t')}\n`);
      },
    },
  };
}
