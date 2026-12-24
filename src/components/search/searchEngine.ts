/** サイト内検索の索引作成、検索、一致箇所の判定。日本語は `Intl.Segmenter` で単語に分ける。 */
import MiniSearch from 'minisearch';
import type { IndexedSearchDocument, SearchDocument, SearchEngine, SearchResult } from './types';

type WordSegmenter = Pick<Intl.Segmenter, 'segment'>;
type Word = { text: string; start: number };

const CHUNK = /[^\n\r\p{Z}\p{P}]+/gu;
const JAPANESE = /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}ー]/u;
const HIRAGANA_ONLY = /^[\p{Script=Hiragana}ー]+$/u;
const JAPANESE_BEFORE_SPACE = new RegExp(`(${JAPANESE.source}) `, 'gu');
const JAPANESE_AFTER_SPACE = new RegExp(` (${JAPANESE.source})`, 'gu');
const LETTER_OR_NUMBER = /[\p{L}\p{N}]/u;

const FUZZINESS = 0.2;
/** これより短い日本語は、1 文字違うと「テスト」と「リスト」のように別の単語になる。 */
const MIN_FUZZY_JAPANESE_LENGTH = 4;
/** 検索語をそのまま含む見出しが、単語の一部だけを多く含むページより上に来る倍率。 */
const PHRASE_BOOST = 3;

const defaultSegmenter: WordSegmenter | null =
  typeof Intl.Segmenter === 'function' ? new Intl.Segmenter('ja', { granularity: 'word' }) : null;

/** 空白と記号で区切ったまとまりごとに、含まれる単語を返す。日本語を含まないまとまりは 1 語とする。 */
function splitWords(text: string, segmenter: WordSegmenter | null): Word[][] {
  return [...text.matchAll(CHUNK)].map(({ 0: chunk, index }) => {
    if (!segmenter || !JAPANESE.test(chunk)) return [{ text: chunk, start: index }];
    return [...segmenter.segment(chunk)]
      .filter(({ segment }) => LETTER_OR_NUMBER.test(segment))
      .map((word) => ({ text: word.segment, start: index + word.index }));
  });
}

/** 記号、大文字と小文字、日本語の前後の空白の違いをなくす。 */
function normalizePhrase(text: string): string {
  return (text.match(CHUNK) ?? [])
    .join(' ')
    .toLowerCase()
    .replace(JAPANESE_BEFORE_SPACE, '$1')
    .replace(JAPANESE_AFTER_SPACE, '$1');
}

/** ひらがなだけの語は助詞や活用語尾とみなし、ほかの語があれば検索に使わない。 */
function selectContentWords(chunks: string[][]): string[][] {
  return chunks
    .map((words) => words.filter((word) => !HIRAGANA_ONLY.test(word)))
    .filter((words) => words.length > 0);
}

export function createSearchEngine(
  docs: SearchDocument[],
  segmenter: WordSegmenter | null = defaultSegmenter
): SearchEngine {
  const miniSearch = new MiniSearch<IndexedSearchDocument>({
    fields: ['title', 'description', 'keywords'],
    tokenize: (text) =>
      splitWords(text, segmenter).flatMap((words) => words.map(({ text }) => text)),
  });
  miniSearch.addAll(docs.map((doc) => ({ ...doc, keywords: doc.keywords.join(' ') })));

  const entries = docs.map((doc) => ({
    doc,
    title: normalizePhrase(doc.title),
    description: normalizePhrase(doc.description),
    keywords: doc.keywords.map(normalizePhrase),
  }));
  const docsById = new Map(docs.map((doc) => [doc.id, doc]));

  const search = (query: string, category: string | null): SearchResult[] => {
    const phrase = normalizePhrase(query);
    if (!phrase) return [];

    const isInCategory = (doc: SearchDocument) => !category || doc.category === category;
    const boostedIds = new Set(
      entries
        .filter(({ title, keywords }) => title.includes(phrase) || keywords.includes(phrase))
        .map(({ doc }) => doc.id)
    );
    const searchWords = (chunks: string[][], combineWith: 'AND' | 'OR'): SearchResult[] =>
      miniSearch
        .search(
          {
            combineWith: 'OR',
            queries: chunks.map((words) => ({ combineWith, queries: words })),
          },
          {
            tokenize: (word) => [word],
            prefix: true,
            fuzzy: (word) =>
              JAPANESE.test(word) && word.length < MIN_FUZZY_JAPANESE_LENGTH ? false : FUZZINESS,
            boost: { title: 3, description: 2, keywords: 2 },
            boostDocument: (id) => (boostedIds.has(id) ? PHRASE_BOOST : 1),
          }
        )
        .flatMap(({ id, score, terms }) => {
          const doc = docsById.get(id);
          return doc && isInCategory(doc) ? [{ ...doc, score, terms }] : [];
        });

    const words = splitWords(query, segmenter).map((chunk) => chunk.map(({ text }) => text));
    const contentWords = selectContentWords(words);
    const wordResults = searchWords(contentWords.length > 0 ? contentWords : words, 'AND');

    // 単語の区切りは前後の文字で変わるので、単語で見つからない項目を文字列の一致で補う。
    const foundIds = new Set(wordResults.map(({ id }) => id));
    const phraseResults = JAPANESE.test(phrase)
      ? entries
          .filter(
            ({ doc, title, description, keywords }) =>
              isInCategory(doc) &&
              !foundIds.has(doc.id) &&
              [title, description, ...keywords].some((text) => text.includes(phrase))
          )
          .map(({ doc }) => ({ ...doc, score: 0, terms: [phrase] }))
      : [];

    const results = [...wordResults, ...phraseResults];
    return results.length > 0 ? results : searchWords(contentWords, 'OR');
  };

  return { search };
}

/** 検索で一致した語（`SearchResult['terms']`）の箇所で text を分ける。隣り合う箇所は 1 つにまとめる。 */
export function splitByMatch(
  text: string,
  terms: string[],
  segmenter: WordSegmenter | null = defaultSegmenter
): { text: string; isMatch: boolean }[] {
  const matched = new Array<boolean>(text.length).fill(false);

  for (const word of splitWords(text, segmenter).flat()) {
    if (terms.includes(word.text.toLowerCase())) {
      matched.fill(true, word.start, word.start + word.text.length);
    }
  }

  // 1 文字の語は無関係な箇所にも多く現れるので、単語として一致した箇所だけを強調する。
  for (const term of terms.filter(({ length }) => length >= 2)) {
    const pattern = new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
    for (const { 0: match, index } of text.matchAll(pattern)) {
      matched.fill(true, index, index + match.length);
    }
  }

  const parts: { text: string; isMatch: boolean }[] = [];
  for (let start = 0, end = 0; start < text.length; start = end) {
    while (end < text.length && matched[end] === matched[start]) end += 1;
    parts.push({ text: text.slice(start, end), isMatch: matched[start] });
  }
  return parts;
}
