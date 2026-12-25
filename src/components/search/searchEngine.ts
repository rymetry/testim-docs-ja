/** サイト内検索の索引作成、検索、一致箇所の判定。英数字の単語は MiniSearch、日本語の単語は文字列の一致で探す。 */
import MiniSearch from 'minisearch';
import type { IndexedSearchDocument, SearchDocument, SearchEngine } from './types';

type WordSegmenter = Pick<Intl.Segmenter, 'segment'>;
/** 項目の id と、その項目に一致した単語の珍しさの合計、関連度、強調する語。 */
type Matches = Map<string, { rarity: number; score: number; terms: string[] }>;
/** 文字列を含む項目の id と、その点。 */
type Scores = Map<string, number>;

const KATAKANA = '\\p{Script=Katakana}ー';
const JAPANESE_LETTERS = `${KATAKANA}\\p{Script=Hiragana}\\p{Script=Han}`;
const SEPARATORS = '\\s\\p{P}';

const JAPANESE = new RegExp(`[${JAPANESE_LETTERS}]`, 'u');
const STARTS_WITH_KATAKANA = new RegExp(`^[${KATAKANA}]`, 'u');
/** 助詞や活用語尾とみなすひらがなだけの語と、多くの説明文にあって内容を表さない「方」「方法」。 */
const STOP_WORD = /^(?:[\p{Script=Hiragana}ー]+|方法?)$/u;
/** これより短いカタカナ語は、1 文字違うと「ステップ」と「スキップ」のように別の単語になる。 */
const LONG_KATAKANA_WORD = new RegExp(`^[${KATAKANA}]{5,}$`, 'u');
/** 漢字 1 文字と、その送り仮名。 */
const SINGLE_KANJI = /^\p{Script=Han}\p{Script=Hiragana}?$/u;
const KANJI = /\p{Script=Han}/u;
const KANJI_WORD = /^\p{Script=Han}+$/u;
const HIRAGANA = /\p{Script=Hiragana}/gu;
const COMPOUND = new RegExp(`^(?:[${KATAKANA}]{6,}|\\p{Script=Han}{4,})$`, 'u');
/** 空白と記号で区切ったまとまり。 */
const CHUNK = new RegExp(`[^${SEPARATORS}]+`, 'gu');
/** 漢字 1 文字の後のひらがなのうち、送り仮名ではないもの。「分からない」の「から」は送り仮名とみなす。 */
const PARTICLE = '[をのがはにでとへもや]|から(?!な)|まで|より|だけ|など|ごと';
/** 「Web 記録方法」の「記録方法」のように、空白か記号で区切って入力した語。強調するときに使い、先頭の助詞は除く。 */
const PHRASE = new RegExp(`[^${SEPARATORS}\\p{Script=Hiragana}][^${SEPARATORS}]*`, 'gu');
const KATAKANA_WORD = new RegExp(`[${KATAKANA}]+`, 'gu');
const OKURIGANA = `(?!${PARTICLE})\\p{Script=Hiragana}`;
const COMPOUND_VERB = `\\p{Script=Han}${OKURIGANA}\\p{Script=Han}${OKURIGANA}`;
/** 「再割り当て」の「再」のような、複合動詞の前の漢字 1 文字。 */
const COMPOUND_VERB_PREFIX = new RegExp(
  `(^|\\P{Script=Han})\\p{Script=Han}(?=${COMPOUND_VERB})`,
  'gu'
);
/** 「2要素」「2つ」の「2」のような、名詞や助数詞の前の数。「例 2」にも一致するので、年月日のほかは検索に使わない。 */
const COUNT_PREFIX = new RegExp(
  `(^|[^\\p{L}\\p{Nd}.])\\p{Nd}+(?![年月日])(?=[${KATAKANA}\\p{Script=Han}つ])`,
  'gu'
);
/**
 * 文字の種類で区切った単語。「見つける」と「見積」を区別できるように、漢字 1 文字は送り仮名の 1 文字目まで含める。
 * 「切り替え」のように、送り仮名の付いた漢字が 2 つ続く語は 1 つの単語にする。
 */
const WORD = new RegExp(
  [
    KATAKANA_WORD.source,
    COMPOUND_VERB,
    `\\p{Script=Han}+(?=${COMPOUND_VERB})`,
    '\\p{Script=Han}{2,}',
    `\\p{Script=Han}(?:${OKURIGANA})?`,
    '\\p{Script=Hiragana}[\\p{Script=Hiragana}ー]*',
    `[^${JAPANESE_LETTERS}${SEPARATORS}]+`,
  ].join('|'),
  'gu'
);

/** 4 文字以上のカタカナ語の、語末の長音。 */
const LAST_LONG_VOWEL = new RegExp(`([${KATAKANA}]{3})ー(?![${KATAKANA}])`, 'gu');
/** 文字列の両端の記号と空白。 */
const EDGES = new RegExp(`^([${SEPARATORS}]*).*?([${SEPARATORS}]*)$`, 'su');

const BOOST = { title: 3, description: 2, keywords: 2 };
/** 「グループ」の「ループ」のように、単語の途中で一致した箇所の点に掛ける。 */
const MID_WORD_WEIGHT = 0.3;
/** 検索語のほかの単語が、まとまりのこの倍数以上の項目にあれば、まとまりを見出しの名前とみなす。「Testim ステップ結果」の「ステップ結果」は当てはまり、「Jenkins テスト結果」の「テスト結果」は当てはまらない。 */
const NAME_RATIO = 3;

const defaultSegmenter: WordSegmenter | null =
  typeof Intl.Segmenter === 'function' ? new Intl.Segmenter('ja', { granularity: 'word' }) : null;

/** 検索語を文字の種類で区切る。長い複合語は splitCompound で分ける。 */
function splitWords(text: string, splitCompound: (word: string) => string[]): string[] {
  const separated = text.replace(COMPOUND_VERB_PREFIX, '$1 ').replace(COUNT_PREFIX, '$1 ');
  return (separated.match(WORD) ?? []).flatMap((word) =>
    COMPOUND.test(word) ? splitCompound(word) : [word]
  );
}

const withoutLastLongVowel = (text: string) => text.replace(LAST_LONG_VOWEL, '$1');

/** 入力で抜けやすい、長音と「ッ」を除いたつづり。 */
const toBareSpelling = (word: string) => word.replace(/[ーッ]/g, '');

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** text に一致する正規表現を作る。日本語の前後の空白、カタカナ語の語末の長音（短い語は除く）、記号の違いは無視する。 */
function toPattern(text: string): string {
  const patterns = (text.match(CHUNK) ?? []).map((chunk) => {
    const characters = [...withoutLastLongVowel(chunk)];
    return characters
      .map((character, index) => {
        const next = characters[index + 1] ?? '';
        const isKatakanaEnd =
          STARTS_WITH_KATAKANA.test(character) && !STARTS_WITH_KATAKANA.test(next);
        const canHaveSpace = next !== '' && JAPANESE.test(character + next);
        return `${escapeRegExp(character)}${isKatakanaEnd ? 'ー?' : ''}${canHaveSpace ? '\\s*' : ''}`;
      })
      .join('');
  });
  return patterns.join(`[${SEPARATORS}]*`);
}

/**
 * text をそのまま含む箇所に一致する正規表現を作る。text の両端の記号は、同じ記号があるときだけ含める。
 * 「行」が「実行」に、「API」が「Rapid」に一致しないように、漢字 1 文字の語と英数字の単語で始まる text は、単語の途中から一致させない。
 */
function toPhrasePattern(text: string, flags: string): RegExp {
  const [firstWord = ''] = text.match(WORD) ?? [];
  const isSingleKanji = SINGLE_KANJI.test(firstWord);
  const wordStart = isSingleKanji
    ? '(^|\\P{Script=Han})'
    : `(^|[${SEPARATORS}${JAPANESE_LETTERS}])`;
  const canStartMidWord = JAPANESE.test(firstWord) && !isSingleKanji;
  const [start = '', end = ''] = text.trim().match(EDGES)?.slice(1).map(escapeRegExp) ?? [];
  return new RegExp(
    `(?:${start && `${start}|`}${canStartMidWord ? '' : wordStart})${toPattern(text)}(?:${end})?`,
    flags
  );
}

/** 題名が words をすべて含むかを判定する関数を返す。 */
function createAllWordsMatch(words: string[]): (title: string) => boolean {
  const japanesePatterns = words
    .filter((word) => JAPANESE.test(word))
    .map((word) => toPhrasePattern(word, 'iu'));
  const latinWords = words.filter((word) => !JAPANESE.test(word)).map((word) => word.toLowerCase());

  return (title) => {
    if (!japanesePatterns.every((pattern) => pattern.test(title))) return false;
    const titleWords = new Set<string>(title.toLowerCase().match(WORD));
    return latinWords.every((word) => titleWords.has(word));
  };
}

/** 項目が、先に出す条件の何番目に当てはまるかを返す関数を作る。names は、query のうち見出しの名前とみなすまとまり。 */
function createRank(
  query: string,
  words: string[],
  names: string[]
): (doc: SearchDocument) => number {
  const toEqualPattern = (text: string) =>
    new RegExp(`^[${SEPARATORS}]*${toPattern(text)}[${SEPARATORS}]*$`, 'iu');
  const equalsQuery = toEqualPattern(query);
  const includesQuery = toPhrasePattern(query, 'iu');
  const equalsName = names.map(toEqualPattern);
  const includesName = names.map((name) => toPhrasePattern(name, 'iu'));
  const matchesSome = (patterns: RegExp[], text: string) =>
    patterns.some((pattern) => pattern.test(text));
  const includesAllWords = JAPANESE.test(query) ? createAllWordsMatch(words) : () => false;

  const conditions: ((doc: SearchDocument) => boolean)[] = [
    ({ title }) => equalsQuery.test(title),
    ({ title, keywords }) =>
      includesQuery.test(title) || keywords.some((keyword) => equalsQuery.test(keyword)),
    ({ title }) => matchesSome(includesName, title) && includesAllWords(title),
    ({ title }) => matchesSome(equalsName, title),
    ({ description, keywords }) =>
      [description, ...keywords].some((text) => includesQuery.test(text)),
    ({ title }) => includesAllWords(title),
    ({ title }) => matchesSome(includesName, title),
    () => true,
  ];
  return (doc) => conditions.findIndex((isMet) => isMet(doc));
}

/** 一致する項目が少ない単語ほど大きい値を返す。 */
const toRarity = (matchCount: number, docCount: number) =>
  Math.log(1 + docCount / (matchCount + 1));

function mergeMatches(matchesOfWords: Matches[]): Matches {
  const merged: Matches = new Map();
  for (const [id, match] of matchesOfWords.flatMap((matches) => [...matches])) {
    const previous = merged.get(id) ?? { rarity: 0, score: 0, terms: [] };
    merged.set(id, {
      rarity: previous.rarity + match.rarity,
      score: previous.score + match.score,
      terms: [...previous.terms, ...match.terms],
    });
  }
  return merged;
}

function createIndex(docs: SearchDocument[], tokenize: (text: string) => string[]) {
  const index = new MiniSearch<IndexedSearchDocument>({ fields: Object.keys(BOOST), tokenize });
  index.addAll(docs.map((doc) => ({ ...doc, keywords: doc.keywords.join(' ') })));
  return index;
}

/** 単語の先頭か、つづりの近い単語（allowsTypo が false の単語は除く）に一致した項目を返す。 */
function matchIndexedWords(
  words: string[],
  index: MiniSearch<IndexedSearchDocument>,
  allowsTypo: (word: string) => boolean = () => true
): Matches {
  const results = index.search(words.join(' '), {
    prefix: true,
    fuzzy: (word) => allowsTypo(word) && 0.2,
    boost: BOOST,
  });
  const rarities = words.map((word) => {
    const queryTerm = word.toLowerCase();
    const matched = results.filter(({ queryTerms }) => queryTerms.includes(queryTerm));
    return { queryTerm, rarity: toRarity(matched.length, index.documentCount) };
  });
  // 「testim」と「test」が同じ「testim」に一致したら、珍しいほうだけを数える。
  const sumRarity = (queryTerms: string[], terms: string[]) => {
    const rarityOfTerm = new Map<string, number>();
    for (const { queryTerm, rarity } of rarities) {
      if (!queryTerms.includes(queryTerm)) continue;
      const term = terms.filter((term) => term.startsWith(queryTerm)).sort()[0] ?? queryTerm;
      rarityOfTerm.set(term, Math.max(rarityOfTerm.get(term) ?? 0, rarity));
    }
    return [...rarityOfTerm.values()].reduce((sum, rarity) => sum + rarity, 0);
  };
  return new Map(
    results.map(({ id, score, terms, queryTerms }) => [
      id,
      {
        rarity: sumRarity(queryTerms, terms),
        score,
        // 「Editor画面」のように日本語とつながった語は、英数字だけを強調する。
        terms: terms.map((term) => term.match(WORD)?.[0] ?? term),
      },
    ])
  );
}

/** 「テストを保存する」の「テストを保存」のような、隣り合う 2 語を、間の文字も含めて返す。 */
function toNeighborPairs(query: string, words: string[]): { text: string; words: string[] }[] {
  let position = 0;
  const spans = words.flatMap((word) => {
    const start = query.indexOf(word, position);
    if (start < 0) return [];
    position = start + word.length;
    return [{ word, start, end: position }];
  });
  return spans.slice(1).map(({ word, end }, index) => ({
    text: query.slice(spans[index].start, end),
    words: [spans[index].word, word],
  }));
}

/** text を含む項目に点を付ける。短い文字列の一致ほど点を高くする。 */
function scoreSubstring(text: string, docs: SearchDocument[]): Scores {
  const pattern = toPhrasePattern(text, 'iu');
  const wordStartPattern = STARTS_WITH_KATAKANA.test(text)
    ? new RegExp(`(^|[^${KATAKANA}])${toPattern(text)}`, 'iu')
    : pattern;
  const scoreField = (field: string) => {
    if (!pattern.test(field)) return 0;
    return (
      (0.5 + text.length / field.length) * (wordStartPattern.test(field) ? 1 : MID_WORD_WEIGHT)
    );
  };

  return new Map(
    docs
      .map(({ id, title, description, keywords }): [string, number] => [
        id,
        BOOST.title * scoreField(title) +
          BOOST.description * scoreField(description) +
          BOOST.keywords * Math.max(0, ...keywords.map(scoreField)),
      ])
      .filter(([, score]) => score > 0)
  );
}

/** 多くの項目に現れる単語ほど点を低くする。 */
const toMatches = (scores: Scores, rarity: number, terms: string[]): Matches =>
  new Map([...scores].map(([id, score]) => [id, { rarity, score: score * rarity, terms }]));

export function createSearchEngine(
  docs: SearchDocument[],
  segmenter: WordSegmenter | null = defaultSegmenter
): SearchEngine {
  const docsById = new Map(docs.map((doc) => [doc.id, doc]));
  const titlesAndKeywords = new Set(docs.flatMap(({ title, keywords }) => [title, ...keywords]));
  /** 区切り方を変えると、英語だけの検索で出る項目と点が変わるので、MiniSearch の標準のままにする。 */
  const latinIndex = createIndex(docs, MiniSearch.getDefault('tokenize'));
  /** 使うのは打ち間違えたときだけなので、検索ダイアログを開くのが遅くならないように、そのときに作る。 */
  let katakanaIndex: ReturnType<typeof createIndex> | undefined;
  const getKatakanaIndex = () =>
    (katakanaIndex ??= createIndex(docs, (text) => text.match(KATAKANA_WORD) ?? []));

  /** 項目に単独で現れるカタカナ語。語末の長音は除く。 */
  let katakanaWords: Set<string> | undefined;
  const getKatakanaWords = () =>
    (katakanaWords ??= new Set(
      docs.flatMap(({ title, description, keywords }) =>
        [title, description, ...keywords].flatMap(
          (text) => withoutLastLongVowel(text).match(KATAKANA_WORD) ?? []
        )
      )
    ));
  const isKatakanaWord = (word: string) => getKatakanaWords().has(withoutLastLongVowel(word));

  /**
   * 「テストクローン」のようなカタカナの複合語を、項目に単独で現れる語に分ける。分けきれなければ空の配列を返す。
   * 「マッピングファイルアップロード」で「マッピングファイルのアップロード」も見つかるように、できるだけ短い語に分ける。
   */
  const splitIntoKatakanaWords = (word: string): string[] => {
    /** 先頭からの文字数と、その範囲を分けた語。 */
    const partsUntil = new Map<number, string[]>([[0, []]]);
    for (let end = 2; end <= word.length; end += 1) {
      for (const [start, parts] of partsUntil) {
        const part = word.slice(start, end);
        if (part.length > 1 && part !== word && isKatakanaWord(part)) {
          partsUntil.set(end, [...parts, part]);
        }
      }
    }
    return partsUntil.get(word.length) ?? [];
  };

  /**
   * 「結果表示」のような複合語を分ける。漢字の 1 文字の断片は接頭辞か接尾辞なので除く。
   * カタカナの断片は、「ショートカットキー」の「キー」のように短い語と、「サブスクリプション」の「ション」のように
   * 項目に単独で現れない語を除き、代わりに元の語も使う。
   */
  const splitCompound = (word: string): string[] => {
    const segments = segmenter
      ? [...segmenter.segment(word)].map(({ segment }) => segment)
      : [word];
    if (!STARTS_WITH_KATAKANA.test(word)) return segments.filter(({ length }) => length >= 2);
    const katakanaWords = splitIntoKatakanaWords(word);
    const parts = katakanaWords.length > 0 ? katakanaWords : segments;
    const usedParts = parts.filter((part) => part.length >= 3 && isKatakanaWord(part));
    return usedParts.length === parts.length ? parts : [word, ...usedParts];
  };

  /** 内容を表さない語を除く。「はじめに」のように、題名かキーワードと同じ語は残す。 */
  const toContentWords = (text: string) =>
    splitWords(text, splitCompound).filter(
      (word) => !STOP_WORD.test(word) || titlesAndKeywords.has(word)
    );

  const isUnknownLatinWord = (word: string) =>
    latinIndex.search(word, { prefix: true }).length === 0;

  /** 1 文字入力するたびに検索するので、同じ文字列を調べ直さないように結果を覚えておく。 */
  const scoresOfTexts = new Map<string, Scores>();
  const scoreText = (text: string): Scores => {
    const scores = scoresOfTexts.get(text) ?? scoreSubstring(text, docs);
    scoresOfTexts.set(text, scores);
    return scores;
  };

  const matchJapaneseWord = (word: string, scores = scoreText(word)): Matches =>
    toMatches(scores, toRarity(scores.size, docs.length), [word]);

  /** 「要素非表示」を「要素」と「非表示」に分けるように、漢字の複合語を、どこかにある 2 文字以上の 2 語に分ける。 */
  const splitIntoKanjiWords = (word: string): string[] => {
    const splits = Array.from(word.slice(1), (_, index) => [
      word.slice(0, index + 1),
      word.slice(index + 1),
    ]);
    const isKnownWord = (part: string) => part.length > 1 && scoreText(part).size > 0;
    return splits.find((parts) => parts.every(isKnownWord)) ?? [];
  };

  /**
   * どこにもない単語の代わりに探す語を返す。
   * - 「レポト」: 「レポート」のように、長音か「ッ」だけが違う単語。
   * - 「取り消し」: 送り仮名の違う「取り消す」や「取消」に合う、「取り消」と「取消」。
   * - 「変数名」: 前後の 2 文字の「変数」と「数名」、間に助詞が入った「変数の名」など。
   * - 「要素非表示」「コピーボタン」: 項目にある語に分けた「要素」と「非表示」、「コピー」と「ボタン」。
   */
  const toSimilarWords = (word: string): string[] => {
    if (STARTS_WITH_KATAKANA.test(word)) {
      const spelling = toBareSpelling(word);
      const variants = [...getKatakanaWords()].filter((w) => toBareSpelling(w) === spelling);
      return variants.length > 0 && spelling.length >= 3 ? variants : splitIntoKatakanaWords(word);
    }
    if (!KANJI_WORD.test(word)) {
      const stems = [word.replace(/\p{Script=Hiragana}+$/u, ''), word.replace(HIRAGANA, '')];
      return [...new Set(stems)].filter((stem) => KANJI.test(stem));
    }
    if (word.length !== 3) return splitIntoKanjiWords(word);
    const [first, second, third] = word;
    const withParticle = ['の', 'を', 'が'].flatMap((particle) => [
      first + particle + second + third,
      first + second + particle + third,
    ]);
    return [first + second, second + third, ...withParticle];
  };

  const matchSimilarWord = (word: string): Matches => {
    const matches = mergeMatches(
      toSimilarWords(word).map((similarWord) => matchJapaneseWord(similarWord))
    );
    return matches.size === 0 && LONG_KATAKANA_WORD.test(word)
      ? matchIndexedWords([word], getKatakanaIndex())
      : matches;
  };

  /**
   * query のうち、見出しの名前とみなすまとまりを返す。「Testim CLI 設定」なら「CLI 設定」が当てはまる。
   * 2 語以上のまとまりのうち、ほかの単語が NAME_RATIO 倍以上の項目にあるものを選ぶ。
   */
  const findNames = (query: string, words: string[], countOf: (word: string) => number) => {
    const phrases = [...query.matchAll(PHRASE)];
    return phrases.flatMap(({ index: start }, first) => {
      const names: string[] = [];
      for (const { 0: last, index } of phrases.slice(first)) {
        const name = query.slice(start, index + last.length);
        const count = scoreText(name).size;
        if (count === 0) break;
        const wordsInName = toContentWords(name);
        const isName = words.every(
          (word) => wordsInName.includes(word) || countOf(word) >= count * NAME_RATIO
        );
        if (wordsInName.length > 1 && isName) names.push(name);
      }
      return names;
    });
  };

  const search: SearchEngine['search'] = (query, category) => {
    const contentWords = toContentWords(query);
    const words = contentWords.length > 0 ? contentWords : (query.match(CHUNK) ?? []);
    const latinWords = words.filter((word) => !JAPANESE.test(word));
    const isJapanese = JAPANESE.test(query);
    const phrases = query.match(PHRASE) ?? [];
    const matchesOfWords = [
      // 日本語の検索語は一致した単語の珍しさも使って並べるので、「AI」に一致した項目を「API」に一致したとみなさない。
      matchIndexedWords(latinWords, latinIndex, isJapanese ? isUnknownLatinWord : undefined),
    ];
    let names: string[] = [];

    if (isJapanese) {
      const scoresOfWords = new Map(words.map((word) => [word, scoreText(word)]));
      const countOf = (word: string) => scoresOfWords.get(word)?.size ?? 0;

      for (const [word, scores] of scoresOfWords) {
        if (!JAPANESE.test(word)) continue;
        matchesOfWords.push(
          scores.size > 0 ? matchJapaneseWord(word, scores) : matchSimilarWord(word)
        );
      }
      for (const pair of toNeighborPairs(query, words)) {
        const scores = scoreText(pair.text);
        // 2 語の分と重ねて数えないように、珍しいほうの語を超える珍しさだけを加える。助詞は強調しないので、強調する語には入れない。
        const rarityOfWords = toRarity(Math.min(...pair.words.map(countOf)), docs.length);
        const rarity = toRarity(scores.size, docs.length) - rarityOfWords;
        matchesOfWords.push(toMatches(scores, rarity, []));
      }
      names = findNames(query, words, countOf);
    }
    const matches = mergeMatches(matchesOfWords);
    const rank = createRank(query, words, names);
    // rank が同じ項目は、日本語の検索語なら一致した単語が多く珍しいほど、英語だけなら MiniSearch の点が高いほど先に出す。
    const toRelevance = ({ rarity, score }: { rarity: number; score: number }) =>
      isJapanese ? rarity * score : score;

    return [...matches]
      .flatMap(([id, match]) => {
        const doc = docsById.get(id);
        return doc && (!category || doc.category === category)
          ? [{ doc, match, rank: rank(doc) }]
          : [];
      })
      .sort(
        (left, right) =>
          left.rank - right.rank || toRelevance(right.match) - toRelevance(left.match)
      )
      .map(({ doc, match }) => ({ ...doc, terms: [...match.terms, query, ...phrases] }));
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
