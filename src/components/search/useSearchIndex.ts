/** モーダル表示時に `/api/search.json` を読み込み、検索エンジンを用意する hook。 */
import { useEffect, useRef, useState } from 'react';
import { createSearchEngine } from './searchEngine';
import type { SearchDocument, SearchEngine, SearchIndexState } from './types';

export function useSearchIndex(isOpen: boolean): SearchIndexState {
  const [searchEngine, setSearchEngine] = useState<SearchEngine | null>(null);
  const [categories, setCategories] = useState<string[]>([]);
  const [indexStatus, setIndexStatus] = useState<SearchIndexState['indexStatus']>('idle');
  const loadControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!isOpen || searchEngine || loadControllerRef.current) return;

    const controller = new AbortController();
    loadControllerRef.current = controller;
    setIndexStatus('loading');

    const loadSearchIndex = async () => {
      try {
        const response = await fetch('/api/search.json', { signal: controller.signal });
        if (!response.ok) {
          throw new Error(`Failed to load search index: HTTP ${response.status}`);
        }

        const docs: SearchDocument[] = await response.json();
        setSearchEngine(createSearchEngine(docs));
        setIndexStatus('ready');
        setCategories(
          [...new Set(docs.filter((doc) => doc.type === 'page').map((doc) => doc.category))].sort()
        );
      } catch (error) {
        const isAbort = error instanceof DOMException && error.name === 'AbortError';
        if (!isAbort) {
          console.error('Failed to load search index:', error);
          setIndexStatus('error');
        }
      } finally {
        if (loadControllerRef.current === controller) {
          loadControllerRef.current = null;
        }
      }
    };

    loadSearchIndex();

    return () => {
      controller.abort();
      if (loadControllerRef.current === controller) {
        loadControllerRef.current = null;
      }
    };
  }, [isOpen, searchEngine]);

  return { searchEngine, categories, indexStatus };
}
