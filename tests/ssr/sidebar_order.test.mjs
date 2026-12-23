import { it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const FUNCTION_DIR = path.join(ROOT, '.vercel/output/functions/_render.func');
const LIST_PATH = path.join(ROOT, 'docs/SIDEBAR_URLS.md');
const PAGE_LINE = /^-\s+\S+\s+https:\/\/\S+\/content\/(\S+?)(?:\/index)?\.htm\s*$/;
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

function moveIntegrationsUpAndReverseItsPages(list) {
  const sections = list.split(/(?=^##\s)/m);
  const index = sections.findIndex((section) => /^##\s.*統合/.test(section));
  assert.ok(index > 0, 'docs/SIDEBAR_URLS.md に「統合」の見出しが見つかりません');
  const lines = sections[index].split('\n');
  const pages = lines.filter((line) => PAGE_LINE.test(line));
  const reversed = lines.map((line) => (PAGE_LINE.test(line) ? pages.pop() : line)).join('\n');
  return sections.toSpliced(index - 1, 2, reversed, sections[index - 1]).join('');
}

function replaceEmbeddedList(deployedDir, list, replacement) {
  const embedded = (text) => JSON.stringify(text).slice(1, -1);
  const serverDir = path.join(deployedDir, 'dist/server');
  const files = fs
    .readdirSync(serverDir, { recursive: true })
    .filter((file) => file.endsWith('.mjs'))
    .map((file) => path.join(serverDir, file))
    .filter((file) => fs.readFileSync(file, 'utf8').includes(embedded(list)));
  assert.equal(files.length, 1, 'ビルドした関数に現在の docs/SIDEBAR_URLS.md が含まれていません');
  const built = fs.readFileSync(files[0], 'utf8');
  fs.writeFileSync(files[0], built.split(embedded(list)).join(embedded(replacement)));
}

function listedSlugs(list) {
  return list
    .split('\n')
    .map((line) => line.match(PAGE_LINE)?.[1].toLowerCase())
    .filter((slug) => slug && fs.existsSync(path.join(ROOT, 'src/content/docs', `${slug}.md`)));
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
  const list = fs.readFileSync(LIST_PATH, 'utf8');

  assert.deepEqual(await fetchSidebarSlugs(deployedDir), listedSlugs(list));
});

it('reorders the review site sidebar when the list changes', async (t) => {
  const deployedDir = deployOutsideRepository(t);
  const list = fs.readFileSync(LIST_PATH, 'utf8');
  const reordered = moveIntegrationsUpAndReverseItsPages(list);
  assert.notDeepEqual(listedSlugs(reordered), listedSlugs(list));
  replaceEmbeddedList(deployedDir, list, reordered);

  assert.deepEqual(await fetchSidebarSlugs(deployedDir), listedSlugs(reordered));
});
