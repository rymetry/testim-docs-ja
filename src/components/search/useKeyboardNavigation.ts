/** React hook: 検索結果リストの ArrowUp/Down/Enter 操作を扱う。IME 変換中のキー入力は無視する。 */
import { useCallback, useEffect } from 'react';
import type { Dispatch, KeyboardEvent as ReactKeyboardEvent, RefObject, SetStateAction } from 'react';
import type { SearchResult } from './types';

type UseKeyboardNavigationOptions = {
  flatResults: SearchResult[];
  listRef: RefObject<HTMLDivElement | null>;
  onNavigate: (href: string) => void;
  selectedIndex: number;
  setSelectedIndex: Dispatch<SetStateAction<number>>;
};

export function useKeyboardNavigation({
  flatResults,
  listRef,
  onNavigate,
  selectedIndex,
  setSelectedIndex,
}: UseKeyboardNavigationOptions) {
  // 結果が変わったら、選んだ見出しの上にあるページの行も見えるように、一番上まで戻す。
  useEffect(() => {
    listRef.current?.scrollTo({ top: 0 });
  }, [flatResults]);

  useEffect(() => {
    if (!listRef.current) return;
    const activeElement = listRef.current.querySelector<HTMLElement>(
      `#search-result-${selectedIndex}`
    );
    activeElement?.scrollIntoView({ block: 'nearest' });
  }, [flatResults, selectedIndex]); // listRef は stable な RefObject なので deps には含めない

  const handleInputKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLInputElement>) => {
      if (event.nativeEvent.isComposing || (event.nativeEvent as KeyboardEvent).isComposing) return;

      if (event.key === 'ArrowDown') {
        if (flatResults.length === 0) return;
        event.preventDefault();
        setSelectedIndex((previousIndex) => (previousIndex + 1) % flatResults.length);
        return;
      }

      if (event.key === 'ArrowUp') {
        if (flatResults.length === 0) return;
        event.preventDefault();
        setSelectedIndex(
          (previousIndex) => (previousIndex - 1 + flatResults.length) % flatResults.length
        );
        return;
      }

      if (event.key === 'Enter' && flatResults[selectedIndex]) {
        event.preventDefault();
        const target = flatResults[selectedIndex];
        const href =
          target.type === 'heading' && target.headingSlug
            ? `/docs/${target.slug}#${target.headingSlug}`
            : `/docs/${target.slug}`;
        onNavigate(href);
      }
    },
    [flatResults, selectedIndex, onNavigate, setSelectedIndex]
  );

  return { handleInputKeyDown };
}
