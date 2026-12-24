/** サイト内検索の索引作成、検索、一致箇所の判定。英数字の単語は MiniSearch、日本語の単語は文字列の一致で探す。 */
import MiniSearch from 'minisearch';
import type { IndexedSearchDocument, SearchDocument, SearchEngine } from './types';

type WordSegmenter = Pick<Intl.Segmenter, 'segment'>;
/** 項目の id と、その項目に一致した単語の数、関連度、強調する語。 */
type Matches = Map<string, { wordCount: number; score: number; terms: string[] }>;

const KATAKANA = '\\p{Script=Katakana}ー';
const JAPANESE_LETTERS = `${KATAKANA}\\p{Script=Hiragana}\\p{Script=Han}`;
const SEPARATORS = '\\n\\r\\p{Z}\\p{P}';

const JAPANESE = new RegExp(`[${JAPANESE_LETTERS}]`, 'u');
const STARTS_WITH_KATAKANA = new RegExp(`^[${KATAKANA}]`, 'u');
const HIRAGANA = /\p{Script=Hiragana}/u;
const HIRAGANA_ONLY = /^[\p{Script=Hiragana}ー]+$/u;
/** これより短いカタカナ語は、1 文字違うと「ステップ」と「スキップ」のように別の単語になる。 */
const LONG_KATAKANA_WORD = new RegExp(`^[${KATAKANA}]{5,}$`, 'u');
const KANJI_ONLY = /^\p{Script=Han}+$/u;
const COMPOUND = new RegExp(`^(?:[${KATAKANA}]{6,}|\\p{Script=Han}{4,})$`, 'u');
/** 空白と記号で区切ったまとまり。 */
const CHUNK = new RegExp(`[^${SEPARATORS}]+`, 'gu');
/** 漢字 1 文字の後のひらがなのうち、送り仮名ではないもの。「分からない」の「から」は送り仮名とみなす。 */
const PARTICLE = '[をのがはにでとへもや]|から(?!な)|まで|より|だけ|など|ごと';
/** 文字の種類で区切った単語。「自動」が「動かない」に一致しないように、漢字 1 文字は送り仮名の 1 文字目まで含める。 */
const WORD = new RegExp(
  [
    `[${KATAKANA}]+`,
    '\\p{Script=Han}{2,}',
    `\\p{Script=Han}(?:(?!${PARTICLE})\\p{Script=Hiragana})?`,
    '\\p{Script=Hiragana}[\\p{Script=Hiragana}ー]*',
    `[^${JAPANESE_LETTERS}${SEPARATORS}]+`,
  ].join('|'),
  'gu'
);

const BOOST = { title: 3, description: 2, keywords: 2 };

const defaultSegmenter: WordSegmenter | null =
  typeof Intl.Segmenter === 'function' ? new Intl.Segmenter('ja', { granularity: 'word' }) : null;

/**
 * 「結果表示」のような複合語を分ける。漢字の 1 文字の断片は接頭辞か接尾辞なので除く。
 * カタカナの短い断片は「サーバーレス」の「レス」のように「レスポンス」にも一致するので、出たときは分けない。
 */
function splitCompound(word: string, segmenter: WordSegmenter | null): string[] {
  if (!segmenter) return [word];
  const parts = [...segmenter.segment(word)].map(({ segment }) => segment);
  if (!STARTS_WITH_KATAKANA.test(word)) return parts.filter(({ length }) => length >= 2);
  return parts.every(({ length }) => length >= 3) ? parts : [word];
}

/** 「ブランチ名」の「名」のように、ひらがな以外の文字に付いた漢字 1 文字。 */
function isAffix(word: string, index: number, words: string[]): boolean {
  const neighbors = [words[index - 1]?.at(-1), words[index + 1]?.at(0)];
  return (
    word.length === 1 &&
    KANJI_ONLY.test(word) &&
    neighbors.some((character) => character && !HIRAGANA.test(character))
  );
}

/** まとまりごとの単語を返す。助詞や活用語尾とみなすひらがなだけの語と、接頭辞や接尾辞は除く。 */
function selectContentWords(chunks: string[], segmenter: WordSegmenter | null): string[][] {
  return chunks
    .map((chunk) =>
      (chunk.match(WORD) ?? [])
        .filter((word, index, words) => !HIRAGANA_ONLY.test(word) && !isAffix(word, index, words))
        .flatMap((word) => (COMPOUND.test(word) ? splitCompound(word, segmenter) : [word]))
    )
    .filter((words) => words.length > 0);
}

/** text に一致する正規表現を作る。日本語の前後の空白、語末の長音（短い語は除く）、記号の違いは無視する。 */
function toPattern(text: string): string {
  const patterns = (text.match(CHUNK) ?? []).map((chunk) => {
    const characters = [...(chunk.length > 3 ? chunk.replace(/ー$/u, '') : chunk)];
    const pattern = characters.map((character, index) => {
      const literal = character.replace(/[.*+?^${}()|[\]\\]/, '\\$&');
      const next = characters.at(index + 1);
      return next && JAPANESE.test(character + next) ? `${literal}\\p{Z}*` : literal;
    });
    return pattern.join('') + (/\p{Script=Katakana}ー?$/u.test(chunk) ? 'ー?' : '');
  });
  return patterns.join(`[${SEPARATORS}]*`);
}

/** カタカナ語と英数字の単語は、途中からではなく先頭から一致する箇所だけを対象にする。 */
function toWordStart(query: string): string {
  const text = query.match(CHUNK)?.[0] ?? '';
  if (STARTS_WITH_KATAKANA.test(text)) return `(?:^|[^${KATAKANA}])`;
  return JAPANESE.test(text.charAt(0)) ? '' : `(?:^|[${SEPARATORS}${JAPANESE_LETTERS}])`;
}

/** 検索語と同じ題名は 0、題名に含むか同じキーワードがあれば 1、説明文かキーワードに含めば 2、その他は 3。 */
function createPhraseRank(query: string): (doc: SearchDocument) => number {
  const pattern = toPattern(query);
  const equal = new RegExp(`^[${SEPARATORS}]*${pattern}[${SEPARATORS}]*$`, 'iu');
  const included = new RegExp(`${toWordStart(query)}${pattern}`, 'iu');

  return ({ title, description, keywords }) => {
    if (equal.test(title)) return 0;
    if (included.test(title) || keywords.some((keyword) => equal.test(keyword))) return 1;
    return [description, ...keywords].some((text) => included.test(text)) ? 2 : 3;
  };
}

function mergeMatches(matchesOfWords: Matches[]): Matches {
  const merged: Matches = new Map();
  for (const [id, match] of matchesOfWords.flatMap((matches) => [...matches])) {
    const previous = merged.get(id) ?? { wordCount: 0, score: 0, terms: [] };
    merged.set(id, {
      wordCount: previous.wordCount + match.wordCount,
      score: previous.score + match.score,
      terms: [...previous.terms, ...match.terms],
    });
  }
  return merged;
}

/** 多くの項目に現れる単語ほど点を低くし、短い文字列の一致ほど点を高くする。 */
function matchJapaneseWord(word: string, docs: SearchDocument[]): Matches {
  const pattern = new RegExp(toPattern(word), 'u');
  const scoreText = (text: string) => (pattern.test(text) ? 0.5 + word.length / text.length : 0);

  const scores = docs
    .map(({ id, title, description, keywords }) => ({
      id,
      score:
        BOOST.title * scoreText(title) +
        BOOST.description * scoreText(description) +
        BOOST.keywords * Math.max(0, ...keywords.map(scoreText)),
    }))
    .filter(({ score }) => score > 0);
  const rarity = Math.log(1 + docs.length / (scores.length + 1));

  return new Map(
    scores.map(({ id, score }) => [id, { wordCount: 1, score: score * rarity, terms: [word] }])
  );
}

export function createSearchEngine(
  docs: SearchDocument[],
  segmenter: WordSegmenter | null = defaultSegmenter
): SearchEngine {
  const miniSearch = new MiniSearch<IndexedSearchDocument>({
    fields: ['title', 'description', 'keywords'],
    tokenize: (text) =>
      (text.match(WORD) ?? []).filter(
        (word) => !JAPANESE.test(word) || STARTS_WITH_KATAKANA.test(word)
      ),
  });
  miniSearch.addAll(docs.map((doc) => ({ ...doc, keywords: doc.keywords.join(' ') })));

  /** 単語の先頭か、つづりの近い単語に一致した項目を返す。 */
  const matchIndexedWord = (word: string): Matches =>
    new Map(
      miniSearch
        .search(word, { prefix: true, fuzzy: 0.2, boost: BOOST })
        .map(({ id, score, terms }) => [id, { wordCount: 1, score, terms }])
    );

  /** どこにもない単語は、カタカナ語ならつづりの近い単語、漢字の語なら接頭辞と接尾辞を除いた単語で探す。 */
  const matchWord = (word: string): Matches => {
    if (!JAPANESE.test(word)) return matchIndexedWord(word);
    const matches = matchJapaneseWord(word, docs);
    if (matches.size > 0) return matches;
    if (LONG_KATAKANA_WORD.test(word)) return matchIndexedWord(word);
    const [stem] = KANJI_ONLY.test(word) ? splitCompound(word, segmenter) : [];
    return stem ? matchJapaneseWord(stem, docs) : matches;
  };

  const search: SearchEngine['search'] = (query, category) => {
    const candidates = docs.filter((doc) => !category || doc.category === category);
    const candidateIds = new Set(candidates.map(({ id }) => id));

    /** すべての単語を含む項目がなければ、一部の単語を含む項目を返す。 */
    const matchWords = (words: string[]): Matches => {
      const matches = [...mergeMatches(words.map(matchWord))].filter(([id]) =>
        candidateIds.has(id)
      );
      const complete = matches.filter(([, { wordCount }]) => wordCount === words.length);
      return new Map(complete.length > 0 ? complete : matches);
    };

    const chunks = query.match(CHUNK) ?? [];
    const contentWords = selectContentWords(chunks, segmenter);
    const matches = mergeMatches(
      (contentWords.length > 0 ? contentWords : chunks.map((chunk) => [chunk])).map(matchWords)
    );
    const rank = createPhraseRank(query);
    const queryTerms = JAPANESE.test(query) ? [query] : [];

    return candidates
      .flatMap((doc) => {
        const match = matches.get(doc.id);
        return match ? [{ doc, match, rank: rank(doc) }] : [];
      })
      .sort(
        (left, right) =>
          left.rank - right.rank ||
          right.match.wordCount - left.match.wordCount ||
          right.match.score - left.match.score
      )
      .map(({ doc, match }) => ({ ...doc, terms: [...match.terms, ...queryTerms] }));
  };

  return { search };
}

/** 検索で一致した語（`SearchResult['terms']`）の箇所で text を分ける。隣り合う箇所は 1 つにまとめる。 */
export function splitByMatch(text: string, terms: string[]): { text: string; isMatch: boolean }[] {
  const matched = new Array<boolean>(text.length).fill(false);
  const mark = ({ 0: match, index }: RegExpExecArray) =>
    matched.fill(true, index, index + match.length);

  for (const word of text.matchAll(WORD)) {
    if (terms.includes(word[0].toLowerCase())) mark(word);
  }
  for (const term of terms.filter((term) => JAPANESE.test(term))) {
    for (const match of text.matchAll(new RegExp(toPattern(term), 'giu'))) mark(match);
  }

  const parts: { text: string; isMatch: boolean }[] = [];
  for (let start = 0, end = 0; start < text.length; start = end) {
    while (end < text.length && matched[end] === matched[start]) end += 1;
    parts.push({ text: text.slice(start, end), isMatch: matched[start] });
  }
  return parts;
}
