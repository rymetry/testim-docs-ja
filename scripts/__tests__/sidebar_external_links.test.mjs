import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { addExternalLinks } from '../../src/lib/sidebar-external-links.ts';
import { parseSidebarOrdering } from '../../src/lib/sidebar-ordering.ts';

const BASE_URL = 'https://docs.tricentis.com/testim';
const ORDERING = parseSidebarOrdering(
  [
    '## Home（Home）',
    '## Overview（概要）',
    `- ✅ ${BASE_URL}/content/overview/a.htm`,
    `- ✅ ${BASE_URL}/content/overview/b.htm`,
    '## Security（セキュリティ）',
    '## Guides（ガイド）',
    `- ✅ ${BASE_URL}/content/guides/c.htm`,
  ].join('\n')
);

const page = (slug) => ({ kind: 'page', title: slug, slug, description: '' });
const link = (title, href) => ({ kind: 'external', title, href });

const listedPage = (slug) => ({ slug, url: `${BASE_URL}/content/${slug}.htm`, title: slug });
const listedLink = (title, url) => ({ slug: null, url, title });

const POLICY = 'https://security.tricentis.com/';
const TRUST = 'https://trust.tricentis.com/';

function addToSidebar(sections, englishSections) {
  return addExternalLinks(
    sections,
    {
      baseUrl: BASE_URL,
      sections: Object.entries(englishSections).map(([title, pages]) => ({ title, pages })),
    },
    ORDERING
  );
}

describe('addExternalLinks', () => {
  const overview = [{ label: '概要', items: [page('overview/a'), page('overview/b')] }];

  it('puts a link right after the page that precedes it on the English site', () => {
    assert.deepEqual(
      addToSidebar(overview, {
        Overview: [
          listedPage('overview/a'),
          listedLink('Policy', POLICY),
          listedPage('overview/b'),
          listedLink('Trust', TRUST),
        ],
      }),
      [
        {
          label: '概要',
          items: [
            page('overview/a'),
            link('Policy', POLICY),
            page('overview/b'),
            link('Trust', TRUST),
          ],
        },
      ]
    );
  });

  it('puts a link first when no page precedes it, and keeps consecutive links in order', () => {
    assert.deepEqual(
      addToSidebar(overview, {
        Overview: [
          listedLink('Policy', POLICY),
          listedLink('Trust', TRUST),
          listedPage('overview/a'),
          listedPage('overview/b'),
        ],
      })[0].items,
      [link('Policy', POLICY), link('Trust', TRUST), page('overview/a'), page('overview/b')]
    );
  });

  it('falls back to the nearest earlier page when the preceding page has no translation', () => {
    assert.deepEqual(
      addToSidebar(overview, {
        Overview: [
          listedPage('overview/a'),
          listedPage('overview/untranslated'),
          listedLink('Policy', POLICY),
          listedPage('overview/b'),
        ],
      })[0].items,
      [page('overview/a'), link('Policy', POLICY), page('overview/b')]
    );
  });

  it('adds the category in list order when it has no translated page', () => {
    const sections = [...overview, { label: 'ガイド', items: [page('guides/c')] }];
    assert.deepEqual(addToSidebar(sections, { Security: [listedLink('Policy', POLICY)] }), [
      sections[0],
      { label: 'セキュリティ', items: [link('Policy', POLICY)] },
      sections[1],
    ]);
    assert.deepEqual(addToSidebar(overview, { Guides: [listedLink('Policy', POLICY)] }), [
      overview[0],
      { label: 'ガイド', items: [link('Policy', POLICY)] },
    ]);
  });

  it('rejects a link in a section that has no Japanese category', () => {
    for (const section of ['Brand New Section', 'Home']) {
      assert.throws(
        () => addToSidebar(overview, { [section]: [listedLink('Policy', POLICY)] }),
        new RegExp(section)
      );
    }
  });

  it('leaves out entries that are not links to another site', () => {
    assert.deepEqual(
      addToSidebar(overview, {
        Overview: [
          listedPage('overview/a'),
          listedLink('Heading without a page', `${BASE_URL}/___`),
          listedLink('Docs root', BASE_URL),
          listedLink('Docs root with an anchor', `${BASE_URL}#top`),
          listedLink('Script', 'javascript:alert(1)'),
          listedPage('overview/b'),
        ],
        'Brand New Section': [listedPage('brand-new/page')],
      }),
      overview
    );
  });

  it('keeps a link to other documentation whose address starts like the docs root', () => {
    const url = `${BASE_URL}-mobile/`;
    assert.deepEqual(addToSidebar([], { Overview: [listedLink('Mobile', url)] }), [
      { label: '概要', items: [link('Mobile', url)] },
    ]);
  });
});
