import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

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
