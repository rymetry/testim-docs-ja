import { it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import vm from 'node:vm';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const FUNCTION_DIR = path.join(ROOT, '.vercel/output/functions/_render.func');
const LIST_PATH = path.join(ROOT, 'docs/SIDEBAR_URLS.md');
const SNAPSHOT_PATH = path.join(ROOT, 'snapshots/en/sidebar.json');
const SECTION_START = /(?=^##\s)/m;
const PAGE_LINE = /^-\s+\S+\s+https:\/\/\S+\/content\/(\S+?)(?:\/index)?\.htm\s*$/;
const STRING_LITERAL = /"(?:[^"\\\n]|\\.)*"/g;
const EXTERNAL_URL = /^(?!https:\/\/docs\.tricentis\.com\/testim(?:[/?#]|$))https?:\/\//;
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
  const sections = list.split(SECTION_START);
  const index = sections.findIndex((section) => /^##\s.*統合/.test(section));
  assert.ok(index > 0, 'docs/SIDEBAR_URLS.md に「統合」の見出しが見つかりません');
  const lines = sections[index].split('\n');
  const pages = lines.filter((line) => PAGE_LINE.test(line));
  const reversed = lines.map((line) => (PAGE_LINE.test(line) ? pages.pop() : line)).join('\n');
  return sections.toSpliced(index - 1, 2, reversed, sections[index - 1]).join('');
}

function replaceEmbeddedList(deployedDir, list, replacement) {
  const serverDir = path.join(deployedDir, 'dist/server');
  let replaced = 0;
  for (const file of fs.readdirSync(serverDir, { recursive: true })) {
    if (!file.endsWith('.mjs')) continue;
    const filePath = path.join(serverDir, file);
    const built = fs.readFileSync(filePath, 'utf8');
    const edited = built.replace(STRING_LITERAL, (literal) => {
      if (literal.length < list.length || vm.runInNewContext(literal) !== list) return literal;
      replaced += 1;
      return JSON.stringify(replacement);
    });
    if (edited !== built) fs.writeFileSync(filePath, edited);
  }
  assert.equal(replaced, 1, 'ビルドした関数に現在の docs/SIDEBAR_URLS.md が見つかりません');
}

function listedSections(list) {
  return list
    .split(SECTION_START)
    .map((section) =>
      section
        .split('\n')
        .map((line) => line.match(PAGE_LINE)?.[1].toLowerCase())
        .filter((slug) => slug && fs.existsSync(path.join(ROOT, 'src/content/docs', `${slug}.md`)))
    )
    .filter((slugs) => slugs.length > 0);
}

function snapshotExternalLinks() {
  return JSON.parse(fs.readFileSync(SNAPSHOT_PATH, 'utf8'))
    .sections.flatMap(({ pages }) => pages)
    .filter(({ slug, url }) => slug === null && EXTERNAL_URL.test(url))
    .map(({ url }) => url)
    .sort();
}

async function loadSidebarReader(deployedDir) {
  const entry = await import(pathToFileURL(path.join(deployedDir, 'dist/server/entry.mjs')).href);
  return async (pathname, status = 200) => {
    const response = await entry.default.fetch(
      new Request(`https://review.example${pathname}`, {
        headers: { authorization: `Basic ${btoa(`${CREDENTIALS.user}:${CREDENTIALS.pass}`)}` },
      })
    );
    assert.equal(response.status, status);

    const html = await response.text();
    const nav = html.match(/<nav aria-label="ドキュメントナビゲーション"[\s\S]*?<\/nav>/);
    assert.ok(nav, 'サイドバーが見つかりません');
    return {
      pages: nav[0]
        .split('<section')
        .map((section) =>
          [...section.matchAll(/href="\/docs\/([^"]+)"/g)].map(([, linked]) => linked)
        )
        .filter((slugs) => slugs.length > 0),
      externalLinks: [...nav[0].matchAll(/href="(?!\/docs\/)([^"]+)"/g)]
        .map(([, linked]) => linked.replaceAll('&amp;', '&'))
        .sort(),
    };
  };
}

it('orders the review site sidebar as docs/SIDEBAR_URLS.md does on every page', async (t) => {
  const readSidebar = await loadSidebarReader(deployOutsideRepository(t));
  const expected = listedSections(fs.readFileSync(LIST_PATH, 'utf8'));

  for (const slug of expected.flat()) {
    assert.deepEqual((await readSidebar(`/docs/${slug}`)).pages, expected, slug);
  }
  assert.deepEqual((await readSidebar('/no-such-page', 404)).pages, expected);
});

it('shows the external links of snapshots/en/sidebar.json in the review site sidebar', async (t) => {
  const readSidebar = await loadSidebarReader(deployOutsideRepository(t));
  const expected = snapshotExternalLinks();

  const { externalLinks } = await readSidebar('/docs/overview/testim-overview');
  assert.deepEqual(externalLinks, expected);
  assert.deepEqual((await readSidebar('/no-such-page', 404)).externalLinks, expected);
});

it('reorders the review site sidebar when the list changes', async (t) => {
  const deployedDir = deployOutsideRepository(t);
  const list = fs.readFileSync(LIST_PATH, 'utf8');
  const reordered = moveIntegrationsUpAndReverseItsPages(list);
  const expected = listedSections(reordered);
  assert.notDeepEqual(expected, listedSections(list));
  replaceEmbeddedList(deployedDir, list, reordered);

  const readSidebar = await loadSidebarReader(deployedDir);
  assert.deepEqual((await readSidebar('/docs/overview/testim-overview')).pages, expected);
});
