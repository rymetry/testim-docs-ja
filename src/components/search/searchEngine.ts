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
/** 助詞や活用語尾とみなすひらがなだけの語と、多くの説明文にあって内容を表さない「方」「方法」。 */
const STOP_WORD = /^(?:[\p{Script=Hiragana}ー]+|方法?)$/u;
/** これより短いカタカナ語は、1 文字違うと「ステップ」と「スキップ」のように別の単語になる。 */
const LONG_KATAKANA_WORD = new RegExp(`^[${KATAKANA}]{5,}$`, 'u');
/** 漢字 1 文字と、その送り仮名。 */
const SINGLE_KANJI = /^\p{Script=Han}\p{Script=Hiragana}?$/u;
const THREE_KANJI = /^\p{Script=Han}{3}$/u;
const COMPOUND = new RegExp(`^(?:[${KATAKANA}]{6,}|\\p{Script=Han}{4,})$`, 'u');
/** 空白と記号で区切ったまとまり。 */
const CHUNK = new RegExp(`[^${SEPARATORS}]+`, 'gu');
const LEADING_SEPARATORS = new RegExp(`^[${SEPARATORS}]+`, 'u');
const TRAILING_SEPARATORS = new RegExp(`[${SEPARATORS}]+$`, 'u');
/** 漢字 1 文字の後のひらがなのうち、送り仮名ではないもの。「分からない」の「から」は送り仮名とみなす。 */
const PARTICLE = '[をのがはにでとへもや]|から(?!な)|まで|より|だけ|など|ごと';
/** 文字の種類で区切った単語。「見つける」と「見積」を区別できるように、漢字 1 文字は送り仮名の 1 文字目まで含める。 */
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

/** 「切り替え」のように、漢字 1 文字と送り仮名の後に、また漢字が続く語。 */
const COMPOUND_VERB = new RegExp(
  `^[${SEPARATORS}]*\\p{Script=Han}(?!${PARTICLE})\\p{Script=Hiragana}\\p{Script=Han}`,
  'u'
);
/** 4 文字以上のカタカナ語の、語末の長音。 */
const LAST_LONG_VOWEL = new RegExp(`([${KATAKANA}]{3})ー(?![${KATAKANA}])`, 'gu');

const BOOST = { title: 3, description: 2, keywords: 2 };
/** 「グループ」の「ループ」のように、単語の途中で一致した箇所の点に掛ける。 */
const MID_WORD_WEIGHT = 0.3;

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

/** 検索語を単語に分け、内容を表さない語を除く。 */
function selectContentWords(query: string, segmenter: WordSegmenter | null): string[] {
  return (query.match(WORD) ?? [])
    .flatMap((word) => (COMPOUND.test(word) ? splitCompound(word, segmenter) : [word]))
    .filter((word) => !STOP_WORD.test(word));
}

/** text に一致する正規表現を作る。日本語の前後の空白、カタカナ語の語末の長音（短い語は除く）、記号の違いは無視する。 */
function toPattern(text: string): string {
  const patterns = (text.match(CHUNK) ?? []).map((chunk) => {
    const characters = [...chunk.replace(LAST_LONG_VOWEL, '$1')];
    return characters
      .map((character, index) => {
        const literal = character.replace(/[.*+?^${}()|[\]\\]/, '\\$&');
        const next = characters.at(index + 1) ?? '';
        const isKatakanaEnd =
          STARTS_WITH_KATAKANA.test(character) && !STARTS_WITH_KATAKANA.test(next);
        const canHaveSpace = next !== '' && JAPANESE.test(character + next);
        return `${literal}${isKatakanaEnd ? 'ー?' : ''}${canHaveSpace ? '\\p{Z}*' : ''}`;
      })
      .join('');
  });
  return patterns.join(`[${SEPARATORS}]*`);
}

/** 検索語の端の記号と同じ数までの記号に一致する正規表現を作る。 */
function toEdgePattern(edge = ''): string {
  return `\\p{P}{0,${edge.match(/\p{P}/gu)?.length ?? 0}}`;
}

/**
 * text をそのまま含む箇所に一致する正規表現を作る。
 * 「行」が「実行」に、「API」が「Rapid」に一致しないように、漢字 1 文字の語と英数字の単語で始まる text は、単語の途中から一致させない。
 * 「切り替え」のような語は、「自動切り替え」のように漢字の後にも続くので除く。
 */
function toPhrasePattern(text: string, flags: string): RegExp {
  const [firstWord = ''] = text.match(WORD) ?? [];
  const isSingleKanji = SINGLE_KANJI.test(firstWord) && !COMPOUND_VERB.test(text);
  const wordStart = isSingleKanji
    ? '(^|\\P{Script=Han})'
    : `(^|[${SEPARATORS}${JAPANESE_LETTERS}])`;
  const canStartMidWord = JAPANESE.test(firstWord) && !isSingleKanji;
  const phrase = [
    toEdgePattern(text.match(LEADING_SEPARATORS)?.[0]),
    toPattern(text),
    toEdgePattern(text.match(TRAILING_SEPARATORS)?.[0]),
  ].join('');
  return new RegExp(`${canStartMidWord ? '' : wordStart}${phrase}`, flags);
}

/** 検索語と同じ題名は 0、題名に含むか同じキーワードがあれば 1、説明文かキーワードに含めば 2、その他は 3。 */
function createPhraseRank(query: string): (doc: SearchDocument) => number {
  const equal = new RegExp(`^[${SEPARATORS}]*${toPattern(query)}[${SEPARATORS}]*$`, 'iu');
  const included = toPhrasePattern(query, 'iu');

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
  const pattern = toPhrasePattern(word, 'u');
  const wordStartPattern = STARTS_WITH_KATAKANA.test(word)
    ? new RegExp(`(^|[^${KATAKANA}])${toPattern(word)}`, 'u')
    : pattern;
  const scoreText = (text: string) => {
    if (!pattern.test(text)) return 0;
    return (0.5 + word.length / text.length) * (wordStartPattern.test(text) ? 1 : MID_WORD_WEIGHT);
  };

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
    fields: Object.keys(BOOST),
    tokenize: (text) =>
      (text.match(WORD) ?? []).filter(
        (word) => !JAPANESE.test(word) || STARTS_WITH_KATAKANA.test(word)
      ),
  });
  miniSearch.addAll(docs.map((doc) => ({ ...doc, keywords: doc.keywords.join(' ') })));

  /** 単語の先頭か、つづりの近い単語に一致した項目を返す。つづりが近いだけの単語は、入力した単語がどこかにあれば、一致した数に入れない。 */
  const matchIndexedWord = (word: string): Matches => {
    const results = miniSearch
      .search(word, { prefix: true, fuzzy: 0.2, boost: BOOST })
      .map((result) => ({
        ...result,
        isExact: result.terms.some((term) => term.startsWith(word.toLowerCase())),
      }));
    const isKnownWord = results.some(({ isExact }) => isExact);

    return new Map(
      results.map(({ id, score, terms, isExact }) => [
        id,
        { wordCount: isExact || !isKnownWord ? 1 : 0, score, terms },
      ])
    );
  };

  /** どこにもない単語は、カタカナ語ならつづりの近い単語、漢字 3 文字の「変数名」なら「変数」と「数名」、「作る」なら「作」で始まる単語で探す。 */
  const matchWord = (word: string): Matches => {
    if (!JAPANESE.test(word)) return matchIndexedWord(word);
    const matches = matchJapaneseWord(word, docs);
    if (matches.size > 0) return matches;
    if (LONG_KATAKANA_WORD.test(word)) return matchIndexedWord(word);

    const stems = THREE_KANJI.test(word)
      ? [word.slice(0, 2), word.slice(1)]
      : (word.match(/^\p{Script=Han}(?=\p{Script=Hiragana})/u) ?? []);
    return mergeMatches(stems.map((stem) => matchJapaneseWord(stem, docs)));
  };

  const search: SearchEngine['search'] = (query, category) => {
    const contentWords = selectContentWords(query, segmenter);
    const words = contentWords.length > 0 ? contentWords : (query.match(CHUNK) ?? []);
    const matches = mergeMatches(words.map(matchWord));
    const rank = createPhraseRank(query);
    const queryTerms = JAPANESE.test(query) ? [query] : [];

    return docs
      .filter((doc) => !category || doc.category === category)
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
  const mark = ({ 0: match, 1: wordStart = '', index }: RegExpExecArray) =>
    matched.fill(true, index + wordStart.length, index + match.length);

  for (const word of text.matchAll(WORD)) {
    if (terms.includes(word[0].toLowerCase())) mark(word);
  }
  for (const term of terms.filter((term) => JAPANESE.test(term))) {
    for (const match of text.matchAll(toPhrasePattern(term, 'giu'))) mark(match);
  }

  const parts: { text: string; isMatch: boolean }[] = [];
  for (let start = 0, end = 0; start < text.length; start = end) {
    while (end < text.length && matched[end] === matched[start]) end += 1;
    parts.push({ text: text.slice(start, end), isMatch: matched[start] });
  }
  return parts;
}
