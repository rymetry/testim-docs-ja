import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

import { parseFrontmatter } from '@astrojs/markdown-remark';

import { parseSidebarOrdering } from '../../src/lib/sidebar-ordering.ts';

const URL_BASE = 'https://docs.tricentis.com/testim/content';

describe('parseSidebarOrdering', () => {
  it('numbers categories and pages in the order of the list', () => {
    const ordering = parseSidebarOrdering(
      [
        '## Overview（概要）',
        `- ✅🔍 ${URL_BASE}/overview/b.htm`,
        `- ✅ ${URL_BASE}/overview/a/index.htm`,
        '## Integrations（統合）',
        `- ⏳ ${URL_BASE}/integrations/c.htm`,
      ].join('\n')
    );

    assert.deepEqual(
      [...ordering.categoryIndexByLabel],
      [
        ['概要', 0],
        ['統合', 1],
      ]
    );
    assert.deepEqual(
      [...ordering.itemIndexBySlug],
      [
        ['overview/b', 0],
        ['overview/a', 1],
        ['integrations/c', 2],
      ]
    );
  });

  it('rejects a list without pages', () => {
    assert.throws(() => parseSidebarOrdering(''));
    assert.throws(() => parseSidebarOrdering('## Overview（概要）\n'));
  });
});

describe('frontmatter order', () => {
  const docsDir = fileURLToPath(new URL('../../src/content/docs/', import.meta.url));
  const listPath = fileURLToPath(new URL('../../docs/SIDEBAR_URLS.md', import.meta.url));
  const { itemIndexBySlug } = parseSidebarOrdering(fs.readFileSync(listPath, 'utf8'));
  const pages = fs
    .readdirSync(docsDir, { recursive: true })
    .filter((file) => file.endsWith('.md'))
    .map((file) => {
      const { frontmatter } = parseFrontmatter(fs.readFileSync(`${docsDir}${file}`, 'utf8'));
      return {
        slug: file.replace(/\.md$/, ''),
        category: frontmatter.category,
        order: frontmatter.order,
      };
    })
    .sort((a, b) => itemIndexBySlug.get(a.slug) - itemIndexBySlug.get(b.slug));

  it('has every page in docs/SIDEBAR_URLS.md', () => {
    assert.notEqual(pages.length, 0);
    assert.deepEqual(
      pages.filter(({ slug }) => !itemIndexBySlug.has(slug)),
      []
    );
  });

  it('is unique and follows docs/SIDEBAR_URLS.md within each category', () => {
    const ordered = pages.filter(({ order }) => order !== undefined);
    const orders = ordered.map(({ order }) => order);
    assert.deepEqual(
      ordered.filter(({ order }, index) => orders.indexOf(order) !== index),
      []
    );

    for (const category of new Set(ordered.map((page) => page.category))) {
      const listed = ordered.filter((page) => page.category === category);
      assert.deepEqual(
        listed.toSorted((a, b) => a.order - b.order),
        listed
      );
    }
  });
});
