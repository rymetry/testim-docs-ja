import { after, before, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const FUNCTION_DIR = path.join(ROOT, '.vercel/output/functions/_render.func');
const CREDENTIALS = { user: 'reviewer', pass: 'secret' };

const originalCwd = process.cwd();
let deployedDir;

// リポジトリ内で動かすと docs/ を読めてしまうため、Vercel と同じく関数だけを別の場所に置く。
before(() => {
  assert.ok(
    fs.existsSync(FUNCTION_DIR),
    'BASIC_AUTH_ENABLED=true npm run build を先に実行してください'
  );
  deployedDir = fs.mkdtempSync(path.join(os.tmpdir(), 'testim-docs-ssr-'));
  fs.cpSync(FUNCTION_DIR, deployedDir, { recursive: true, dereference: true });
  process.chdir(deployedDir);
  process.env.BASIC_AUTH_ENABLED = 'true';
  process.env.BASIC_AUTH_USER = CREDENTIALS.user;
  process.env.BASIC_AUTH_PASS = CREDENTIALS.pass;
});

after(() => {
  process.chdir(originalCwd);
  fs.rmSync(deployedDir, { recursive: true, force: true });
});

function readExpectedSlugs() {
  const sidebar = fs.readFileSync(path.join(ROOT, 'docs/SIDEBAR_URLS.md'), 'utf8');
  return [...sidebar.matchAll(/^- \S+ https:\/\/\S+\/content\/(\S+?)(?:\/index)?\.htm$/gm)]
    .map(([, slug]) => slug.toLowerCase())
    .filter((slug) => fs.existsSync(path.join(ROOT, 'src/content/docs', `${slug}.md`)));
}

async function fetchSidebarSlugs() {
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

it('orders the review site sidebar as docs/SIDEBAR_URLS.md does', async () => {
  const expected = readExpectedSlugs();
  assert.notEqual(expected.length, 0);

  assert.deepEqual(await fetchSidebarSlugs(), expected);
});
