import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { groupSearchResults } from '../../src/components/search/groupResults.ts';

const result = (type, slug, title) => ({ id: `${slug}/${title}`, type, slug, title });

describe('検索結果のまとめ方', () => {
  it('ページを見出しの前に並べ、最も合う見出しの位置を返す', () => {
    const { flatResults, bestIndex } = groupSearchResults([
      result('heading', 'cli', 'CLI の実行'),
      result('page', 'grid', 'Grid'),
      result('page', 'cli', 'CLI'),
    ]);

    assert.deepEqual(
      flatResults.map(({ title }) => title),
      ['CLI', 'CLI の実行', 'Grid']
    );
    assert.equal(flatResults[bestIndex].title, 'CLI の実行');
  });

  it('最も合う項目がページか、ページが結果にない見出しなら、先頭の位置を返す', () => {
    const page = result('page', 'cli', 'CLI');
    const heading = result('heading', 'cli', 'CLI の実行');

    assert.equal(groupSearchResults([page, heading]).bestIndex, 0);
    assert.equal(groupSearchResults([heading]).bestIndex, 0);
    assert.equal(groupSearchResults([]).bestIndex, 0);
  });
});
