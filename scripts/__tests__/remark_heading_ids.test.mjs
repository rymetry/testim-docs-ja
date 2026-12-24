import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { createMarkdownProcessor, rehypeHeadingIds } from '@astrojs/markdown-remark';
import remarkDirective from 'remark-directive';
import remarkGfm from 'remark-gfm';

import remarkHeadingIds, { rehypeUniqueHeadingIds } from '../../src/lib/remark-heading-ids.mjs';

async function render(markdown, options = {}) {
  const processor = await createMarkdownProcessor({
    remarkPlugins: [remarkHeadingIds],
    rehypePlugins: [rehypeHeadingIds, rehypeUniqueHeadingIds],
    syntaxHighlight: false,
    ...options,
  });
  const { code, metadata } = await processor.render(markdown);
  return { code, headings: metadata.headings };
}

describe('remarkHeadingIds', () => {
  it('uses a trailing {#id} as the heading id and removes it from the text', async () => {
    const { code, headings } = await render('## パラメーターの使用 {#using-parameters}\n');

    assert.match(code, /<h2 id="using-parameters">パラメーターの使用<\/h2>/);
    assert.deepEqual(headings, [
      { depth: 2, slug: 'using-parameters', text: 'パラメーターの使用' },
    ]);
  });

  it('keeps inline markup before the {#id}', async () => {
    const { code, headings } = await render('### `Get Cookie` ステップ {#get-cookie}\n');

    assert.match(code, /<h3 id="get-cookie"><code>Get Cookie<\/code> ステップ<\/h3>/);
    assert.equal(headings[0].slug, 'get-cookie');
  });

  it('leaves headings without {#id} to the automatic slug', async () => {
    const { code, headings } = await render('## 手動ステップ\n\n本文 {#not-a-heading}\n');

    assert.match(code, /<h2 id="手動ステップ">手動ステップ<\/h2>/);
    assert.match(code, /本文 \{#not-a-heading\}/);
    assert.equal(headings[0].slug, '手動ステップ');
  });

  it('does not treat {#id} in the middle of a heading as an id', async () => {
    const { headings } = await render('## 前 {#mid} 後\n');

    assert.notEqual(headings[0].slug, 'mid');
  });

  it('ignores a {#id} that contains whitespace', async () => {
    const { code } = await render('## 見出し {#a b}\n');

    assert.match(code, /<h2 id="見出し-a-b">見出し \{#a b\}<\/h2>/);
  });

  it('does not take a {#id} written as trailing inline code', async () => {
    const { code } = await render('## 記法 `{#x}`\n');

    assert.match(code, /<h2 id="記法-x">記法 <code>\{#x\}<\/code><\/h2>/);
  });
});

describe('rehypeUniqueHeadingIds', () => {
  it('fails when two headings share an explicit id', async () => {
    await assert.rejects(render('## A {#same}\n\n## B {#same}\n'), /Duplicate heading id "same"/);
  });

  it('fails when an explicit id collides with an automatic slug', async () => {
    await assert.rejects(render('## setup\n\n## 概要 {#setup}\n'), /Duplicate heading id "setup"/);
  });

  it('accepts repeated heading text, which gets distinct automatic slugs', async () => {
    const { headings } = await render('## 手順\n\n## 手順\n');

    assert.deepEqual(
      headings.map((heading) => heading.slug),
      ['手順', '手順-1']
    );
  });
});

// lint:docs (scripts/python/tests/test_lint_docs.py) も同じ fixture を読む。
// サイトの id 規則が変わるとここが落ち、fixture を直すと Python 側が落ちる。
// astro.config.mjs の markdown 設定のうち、見出しテキストを変えるものをそろえる。
const SITE_MARKDOWN_OPTIONS = {
  gfm: false,
  smartypants: false,
  remarkPlugins: [remarkGfm, remarkDirective, remarkHeadingIds],
};

function readPage(slug) {
  return readFileSync(new URL(`../../src/content/docs/${slug}.md`, import.meta.url), 'utf8');
}

function readPageBody(slug) {
  return readPage(slug).replace(/^---\n[\s\S]*?\n---\n/, '');
}

describe('heading ids shared with lint:docs', () => {
  const cases = JSON.parse(
    readFileSync(new URL('./fixtures/heading-ids.json', import.meta.url), 'utf8')
  );
  for (const { name, markdown, ids } of cases) {
    it(name, async () => {
      const { headings } = await render(markdown, SITE_MARKDOWN_OPTIONS);
      assert.deepEqual(
        headings.map((heading) => heading.slug),
        ids
      );
    });
  }
});

// 見出しの文言を変えたときに `{#...}` で固定した、公開済みの ID と今の文言の一覧。ページ内の順に並べる。
// ID は英語原文のアンカーと違うことがある (例: `parameters---packages-...`)。
// ID の取り違えも、英語のまま残す機能名の抜けも、lint:docs と check:parity では見つからない。
describe('published headings', () => {
  const pages = JSON.parse(
    readFileSync(new URL('./fixtures/published-headings.json', import.meta.url), 'utf8')
  );
  for (const [page, published] of Object.entries(pages)) {
    it(page, async () => {
      const { headings } = await render(readPageBody(page), SITE_MARKDOWN_OPTIONS);
      const pinned = headings.filter(({ slug }) => Object.hasOwn(published, slug));
      assert.deepEqual(
        pinned.map(({ slug, text }) => [slug, text]),
        Object.entries(published)
      );
    });
  }
});

// よく似た連携ページのタイトルを写して、製品名を直し忘れる間違いを止める。
describe('translated page titles in grid-management', () => {
  const titles = {
    'integrations/grid-management': 'グリッド管理',
    'integrations/grid-management/browserstack-integration': 'BrowserStack 統合',
    'integrations/grid-management/custom-capabilities': 'テストの Custom capabilities',
    'integrations/grid-management/headspin-integration': 'HeadSpin 統合',
    'integrations/grid-management/lambdatest-integration': 'LambdaTest 統合',
    'integrations/grid-management/saucelabs-browserstack-options':
      'SauceLabs と BrowserStack の CLI 用テスト capabilities',
    'integrations/grid-management/saucelabs-integration': 'SauceLabs 統合',
  };
  for (const [page, title] of Object.entries(titles)) {
    it(page, () => {
      assert.equal(/^title: (.+)$/m.exec(readPage(page))?.[1], title);
    });
  }
});

// このページは、同じエラー名と警告名を冒頭の一覧と見出しの両方に書いている。
// 片方だけの変更や、隣の項目の写し間違いは、ほかの検査では見つからない。
describe('failure and warning names in why-did-my-test-fail', async () => {
  const page = 'results/test-results/why-did-my-test-fail';
  const body = readPageBody(page);
  const { headings } = await render(body, SITE_MARKDOWN_OPTIONS);
  // 例: `4. フレームが見つからない（Frame not Found）`
  const named = headings
    .filter(({ depth }) => depth === 3)
    .map(({ slug, text }) => {
      const [, number, japanese, english] = /^(\d+)\. (.+?)（(.+)）$/u.exec(text) ?? [];
      return { slug, number, japanese, english };
    });

  it('uses the same Japanese name in the list and in the linked heading', () => {
    const listed = body.matchAll(/^(\d+)\. \*\*\[(.+?)\]\([^)#]*#([^)]+)\)\*\*/gmu);
    assert.deepEqual(
      named.map(({ slug, number, japanese }) => ({ slug, number, japanese })),
      Array.from(listed, ([, number, japanese, slug]) => ({ slug, number, japanese }))
    );
  });

  it('shows the English name exactly as the English page writes it', () => {
    const snapshot = new URL(`../../snapshots/en/content/${page}.html`, import.meta.url);
    const source = readFileSync(snapshot, 'utf8').matchAll(/<h3\b[^>]*>(.+?)<\/h3>/gs);
    assert.deepEqual(
      named.map(({ number, english }) => `${number}. ${english}`),
      Array.from(source, ([, heading]) => heading.replace(/<[^>]+>/g, '').trim())
    );
  });
});
