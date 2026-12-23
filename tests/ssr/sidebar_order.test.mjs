import { it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const FUNCTION_DIR = path.join(ROOT, '.vercel/output/functions/_render.func');
const CREDENTIALS = { user: 'reviewer', pass: 'secret' };

function deployOutsideRepository(t) {
  assert.ok(
    fs.existsSync(FUNCTION_DIR),
    'BASIC_AUTH_ENABLED=true npm run build を先に実行してください'
  );
  const deployedDir = fs.mkdtempSync(path.join(os.tmpdir(), 'testim-docs-ssr-'));
  const originalCwd = process.cwd();
  t.after(() => {
    process.chdir(originalCwd);
    fs.rmSync(deployedDir, { recursive: true, force: true });
  });
  fs.cpSync(FUNCTION_DIR, deployedDir, { recursive: true, dereference: true });
  process.chdir(deployedDir);
  process.env.BASIC_AUTH_ENABLED = 'true';
  process.env.BASIC_AUTH_USER = CREDENTIALS.user;
  process.env.BASIC_AUTH_PASS = CREDENTIALS.pass;
  return deployedDir;
}

function readExpectedSlugs() {
  const sidebar = fs.readFileSync(path.join(ROOT, 'docs/SIDEBAR_URLS.md'), 'utf8');
  return [...sidebar.matchAll(/^- \S+ https:\/\/\S+\/content\/(\S+?)(?:\/index)?\.htm$/gm)]
    .map(([, slug]) => slug.toLowerCase())
    .filter((slug) => fs.existsSync(path.join(ROOT, 'src/content/docs', `${slug}.md`)));
}

async function fetchSidebarSlugs(deployedDir) {
  const entry = await import(pathToFileURL(path.join(deployedDir, 'dist/server/entry.mjs')).href);
  const response = await entry.default.fetch(
    new Request('https://review.example/docs/overview/testim-overview', {
      headers: { authorization: `Basic ${btoa(`${CREDENTIALS.user}:${CREDENTIALS.pass}`)}` },
    })
  );
  assert.equal(response.status, 200);

  const html = await response.text();
  const nav = html.match(/<nav aria-label="ドキュメントナビゲーション"[\s\S]*?<\/nav>/);
  assert.ok(nav, 'サイドバーが見つかりません');
  return [...nav[0].matchAll(/href="\/docs\/([^"]+)"/g)].map(([, slug]) => slug);
}

it('orders the review site sidebar as docs/SIDEBAR_URLS.md does', async (t) => {
  const deployedDir = deployOutsideRepository(t);
  const expected = readExpectedSlugs();
  assert.notEqual(expected.length, 0);

  assert.deepEqual(await fetchSidebarSlugs(deployedDir), expected);
});
