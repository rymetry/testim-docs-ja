import { readFile, writeFile } from 'node:fs/promises';

/**
 * Vercel の Build Output API が受け取るルート。
 *
 * @typedef {{ src?: string; status?: number; headers?: Record<string, string> }} VercelRoute
 */

/**
 * 転送規則を、末尾スラッシュの有無にかかわらず一致する形にする。ほかのルートは変えない。
 *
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
 * `/docs/changelog/` が 404 になる。アダプターが出力した規則を書き換えて、どちらの形も転送する。
 *
 * Astro の `trailingSlash` を `always` か `never` にすると、現在のページも片方の URL から
 * 転送されるようになるため、この目的には使えない。
 *
 * Astro はアダプターのフックを最初に呼ぶので、ここでは出力済みの config.json を読める。
 *
 * @returns {import('astro').AstroIntegration}
 */
export default function vercelRedirectTrailingSlash() {
  /** @type {URL} */
  let configUrl;

  return {
    name: 'vercel-redirect-trailing-slash',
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
