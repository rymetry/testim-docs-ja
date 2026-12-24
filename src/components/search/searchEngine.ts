/** サイト内検索の索引作成、検索、一致箇所の判定。日本語は `Intl.Segmenter` で単語に分ける。 */
import MiniSearch from 'minisearch';
import type { IndexedSearchDocument, SearchDocument, SearchEngine, SearchResult } from './types';

type WordSegmenter = Pick<Intl.Segmenter, 'segment'>;
type Word = { text: string; start: number };

const SEPARATORS = '\\n\\r\\p{Z}\\p{P}';
const CHUNK = new RegExp(`[^${SEPARATORS}]+`, 'gu');
const JAPANESE = /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}ー]/u;
const HIRAGANA_ONLY = /^[\p{Script=Hiragana}ー]+$/u;
const JAPANESE_BEFORE_SPACE = new RegExp(`(${JAPANESE.source}) `, 'gu');
const JAPANESE_AFTER_SPACE = new RegExp(` (${JAPANESE.source})`, 'gu');
const LETTER_OR_NUMBER = /[\p{L}\p{N}]/u;

const FUZZINESS = 0.2;
/** これより短い日本語は、1 文字違うと「テスト」と「リスト」のように別の単語になる。 */
const MIN_FUZZY_JAPANESE_LENGTH = 4;

const defaultSegmenter: WordSegmenter | null =
  typeof Intl.Segmenter === 'function' ? new Intl.Segmenter('ja', { granularity: 'word' }) : null;

/** 空白と記号で区切ったまとまりごとに、含まれる単語を返す。日本語を含まないまとまりは 1 語とする。 */
function splitWords(text: string, segmenter: WordSegmenter | null): Word[][] {
  return [...text.matchAll(CHUNK)].map(({ 0: chunk, index: chunkStart }) => {
    if (!segmenter || !JAPANESE.test(chunk)) return [{ text: chunk, start: chunkStart }];

    const words: Word[] = [];
    for (const { segment, index } of segmenter.segment(chunk)) {
      const previous = words.at(-1);
      if (previous && segment.startsWith('ー')) {
        // 「ビュ|ー」のように長音の前で区切られることがある。
        previous.text += segment;
      } else if (LETTER_OR_NUMBER.test(segment)) {
        words.push({ text: segment, start: chunkStart + index });
      }
    }
    return words;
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

/** `normalizePhrase` が消す空白と記号を挟んでいても、元の文字列の一致箇所を見つける。 */
function toPhrasePattern(phrase: string): RegExp {
  const characters = [...phrase];
  const source = characters.map((character, index) => {
    if (character === ' ') return `[${SEPARATORS}]+`;
    const literal = character.replace(/[.*+?^${}()|[\]\\]/, '\\$&');
    const next = characters.at(index + 1);
    const isBesideJapanese = JAPANESE.test(character) || (next && JAPANESE.test(next));
    return next && isBesideJapanese ? `${literal}[${SEPARATORS}]*` : literal;
  });
  return new RegExp(source.join(''), 'giu');
}

/** ひらがなだけの語は助詞や活用語尾とみなし、単語での検索に使わない。 */
function selectContentWords(chunks: string[][]): string[][] {
  return chunks
    .map((words) => words.filter((word) => !HIRAGANA_ONLY.test(word)))
    .filter((words) => words.length > 0);
}

/** 両方にある項目は 1 つにまとめ、どちらで一致した箇所も強調できるようにする。 */
function mergeResults(first: SearchResult[], second: SearchResult[]): SearchResult[] {
  const merged = new Map(first.map((result) => [result.id, result]));
  for (const result of second) {
    const terms = merged.get(result.id)?.terms ?? [];
    merged.set(result.id, { ...result, terms: [...terms, ...result.terms] });
  }
  return [...merged.values()];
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

  const entries = new Map(
    docs.map((doc) => [
      doc.id,
      {
        doc,
        title: normalizePhrase(doc.title),
        description: normalizePhrase(doc.description),
        keywords: doc.keywords.map(normalizePhrase),
      },
    ])
  );

  const searchWords = (
    chunks: string[][],
    { combineWith, fuzzyJapanese }: { combineWith: 'AND' | 'OR'; fuzzyJapanese: boolean }
  ): SearchResult[] =>
    miniSearch
      .search(
        {
          combineWith: 'OR',
          queries: chunks.map((words) => ({ combineWith, queries: words })),
        },
        {
          tokenize: (word) => [word],
          prefix: true,
          fuzzy: (word) => {
            if (!JAPANESE.test(word)) return FUZZINESS;
            return fuzzyJapanese && word.length >= MIN_FUZZY_JAPANESE_LENGTH && FUZZINESS;
          },
          boost: { title: 3, description: 2, keywords: 2 },
        }
      )
      .flatMap(({ id, terms }) => {
        const entry = entries.get(id);
        return entry ? [{ ...entry.doc, terms }] : [];
      });

  /** 単語の区切りは前後の文字で変わるので、単語で見つからない日本語を文字列の一致で補う。短い見出しから並べる。 */
  const searchPhrase = (phrase: string): SearchResult[] =>
    JAPANESE.test(phrase)
      ? [...entries.values()]
          .filter(({ title, description, keywords }) =>
            [title, description, ...keywords].some((text) => text.includes(phrase))
          )
          .map(({ doc }) => ({ ...doc, terms: [phrase] }))
          .sort((left, right) => left.title.length - right.title.length)
      : [];

  /** 検索語と同じ題名、検索語を題名に含むかキーワードに持つ項目、その他の順に並べる。 */
  const sortByPhrase = (results: SearchResult[], phrase: string): SearchResult[] => {
    const rank = ({ id }: SearchResult) => {
      const entry = entries.get(id);
      if (entry?.title === phrase) return 0;
      return entry?.title.includes(phrase) || entry?.keywords.includes(phrase) ? 1 : 2;
    };
    return [...results].sort((left, right) => rank(left) - rank(right));
  };

  const search = (query: string, category: string | null): SearchResult[] => {
    const phrase = normalizePhrase(query);
    if (!phrase) return [];

    const inCategory = (results: SearchResult[]) =>
      category ? results.filter((result) => result.category === category) : results;

    const words = splitWords(query, segmenter).map((chunk) => chunk.map(({ text }) => text));
    const contentWords = selectContentWords(words);
    const wordResults = searchWords(contentWords, { combineWith: 'AND', fuzzyJapanese: false });
    const results = inCategory(mergeResults(wordResults, searchPhrase(phrase)));
    if (results.length > 0) return sortByPhrase(results, phrase);
    return inCategory(searchWords(contentWords, { combineWith: 'OR', fuzzyJapanese: true }));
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
    for (const { 0: match, index } of text.matchAll(toPhrasePattern(term))) {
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
