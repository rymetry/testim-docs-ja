/** 読み込み済みの検索エンジンで検索し、結果 state を組み立てる hook。 */
import { useEffect, useMemo, useState } from 'react';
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
  const [selectedIndex, setSelectedIndex] = useState(0);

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

  // 結果が変わったら選択位置を先頭に戻す。
  useEffect(() => {
    setSelectedIndex(0);
  }, [results]);

  return { results, totalCount, selectedIndex, setSelectedIndex, searchError };
}
