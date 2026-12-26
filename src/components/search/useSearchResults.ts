/** 読み込み済みの検索エンジンで検索し、結果 state を組み立てる hook。 */
import { useMemo, useState } from 'react';
import { groupSearchResults } from './groupResults';
import type { SearchEngine, SearchResult } from './types';

const MAX_VISIBLE_RESULTS = 20;

type UseSearchResultsOptions = {
  searchEngine: SearchEngine | null;
  query: string;
  selectedCategory: string | null;
};

export function useSearchResults({
  searchEngine,
  query,
  selectedCategory,
}: UseSearchResultsOptions) {
  const { results, totalCount, searchError } = useMemo(() => {
    if (!searchEngine || !query.trim()) {
      return { results: [] as SearchResult[], totalCount: 0, searchError: false };
    }

    try {
      const matches = searchEngine.search(query, selectedCategory);
      return {
        results: matches.slice(0, MAX_VISIBLE_RESULTS),
        totalCount: matches.length,
        searchError: false,
      };
    } catch (error) {
      console.error('Search error:', error);
      return { results: [] as SearchResult[], totalCount: 0, searchError: true };
    }
  }, [searchEngine, query, selectedCategory]);

  const { groups, flatResults, bestIndex } = useMemo(() => groupSearchResults(results), [results]);

  // 結果が変わったら、最も関連度の高い項目を選び直す。前の選択位置で一覧がスクロールしないように、effect ではなく描画中に変える。
  const [selectedIndex, setSelectedIndex] = useState(bestIndex);
  const [previousResults, setPreviousResults] = useState(flatResults);
  if (flatResults !== previousResults) {
    setPreviousResults(flatResults);
    setSelectedIndex(bestIndex);
  }

  return { groups, flatResults, totalCount, selectedIndex, setSelectedIndex, searchError };
}
