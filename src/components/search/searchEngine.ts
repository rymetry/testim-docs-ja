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
const STARTS_WITH_HIRAGANA = /^\p{Script=Hiragana}/u;
/** 助詞や活用語尾とみなすひらがなだけの語と、多くの説明文にあって内容を表さない「方」「方法」。 */
const STOP_WORD = /^(?:[\p{Script=Hiragana}ー]+|方法?)$/u;
/** これより短い語は、1 文字違うと「ステップ」と「スキップ」、「API」と「AI」のように別の単語になる。 */
const LONG_WORD_LENGTH = 5;
const LONG_KATAKANA_WORD = new RegExp(`^[${KATAKANA}]{${LONG_WORD_LENGTH},}$`, 'u');
/** 漢字 1 文字と、その送り仮名。 */
const SINGLE_KANJI = /^\p{Script=Han}\p{Script=Hiragana}?$/u;
const SINGLE_HIRAGANA = /^\p{Script=Hiragana}$/u;
const KANJI = /\p{Script=Han}/gu;
const COMPOUND = new RegExp(`^(?:[${KATAKANA}]{6,}|\\p{Script=Han}{4,})$`, 'u');
/** 空白と記号で区切ったまとまり。 */
const CHUNK = new RegExp(`[^${SEPARATORS}]+`, 'gu');
/** 漢字 1 文字の後のひらがなのうち、送り仮名ではないもの。「分からない」の「から」は送り仮名とみなす。 */
const PARTICLE = '[をのがはにでとへもや]|から(?!な)|まで|より|だけ|など|ごと';
const ONLY_PARTICLE = new RegExp(`^(?:${PARTICLE})$`, 'u');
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
const KATAKANA_OR_LATIN_WORD = `([${KATAKANA}]+|\\p{Script=Latin}+)`;
/** 「各ステップ」のような、カタカナ語か英単語と、その前の漢字 1 文字。 */
const KANJI_PREFIX = new RegExp(`(\\p{Script=Han})${KATAKANA_OR_LATIN_WORD}`, 'gu');
/** 「ステップ数」のような、カタカナ語か英単語と、その後の漢字 1 文字。 */
const KANJI_SUFFIX = new RegExp(`${KATAKANA_OR_LATIN_WORD}(\\p{Script=Han})`, 'gu');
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
const IGNORED_CHARACTERS = new RegExp(`[${SEPARATORS}ー]+`, 'gu');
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

/** カタカナ語か英単語の前後にある漢字 1 文字と、その語の組を返す。 */
const findKanjiAffixes = (query: string): { kanji: string; word: string }[] => [
  ...[...query.matchAll(KANJI_PREFIX)].map(([, kanji, word]) => ({ kanji, word })),
  ...[...query.matchAll(KANJI_SUFFIX)].map(([, word, kanji]) => ({ kanji, word })),
];

/** 全角の英数字と、半角のカタカナ。 */
const FULL_WIDTH = /[０-９Ａ-Ｚａ-ｚｦ-ﾟ]+/gu;
/** 日本語の入力中に、かなになる前の子音として末尾に現れる「ｓ」や「ｓｈ」。「ｃｉ」や「ｊｓ」は英単語とみなす。 */
const UNFINISHED_ROMAJI = /(^|[^Ａ-Ｚａ-ｚ])(?:[ｂ-ｄｆ-ｈｊ-ｎｐ-ｔｖ-ｚ][ｈｗｙ]?|ｔｓ)$/u;
/** 半角のまま現れる、入力の途中の子音。「変数x」のような名前と区別できるように、ひらがなの後だけを対象にする。 */
const UNFINISHED_HALF_WIDTH_ROMAJI = /(\p{Script=Hiragana}ー?)(?:[b-df-hj-np-tv-z][hwy]?|ts)$/u;

const normalizeInput = (input: string) =>
  input
    .replace(UNFINISHED_ROMAJI, '$1')
    .replace(UNFINISHED_HALF_WIDTH_ROMAJI, '$1')
    .replace(FULL_WIDTH, (characters) => characters.normalize('NFKC'));

const withoutLastLongVowel = (text: string) => text.replace(LAST_LONG_VOWEL, '$1');

/** 入力で抜けやすい、長音と「ッ」を除いたつづり。 */
const toBareSpelling = (word: string) => word.replace(/[ーッ]/g, '');

const toKanji = (word: string) => (word.match(KANJI) ?? []).join('');

/** 空白、記号、長音、大文字と小文字の違いを除いたつづり。 */
const toLetters = (text: string) => text.replace(IGNORED_CHARACTERS, '').toLowerCase();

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

/** words のどの単語も、texts のどれかに含まれるかを判定する関数を返す。 */
function createAllWordsMatch(words: string[]): (...texts: string[]) => boolean {
  const japanesePatterns = words
    .filter((word) => JAPANESE.test(word))
    .map((word) => toPhrasePattern(word, 'iu'));
  const latinWords = words.filter((word) => !JAPANESE.test(word)).map((word) => word.toLowerCase());

  return (...texts) => {
    if (!japanesePatterns.every((pattern) => texts.some((text) => pattern.test(text))))
      return false;
    const wordsInTexts = new Set(texts.flatMap((text) => text.toLowerCase().match(WORD) ?? []));
    return latinWords.every((word) => wordsInTexts.has(word));
  };
}

/**
 * 項目が、先に出す条件の何番目に当てはまるかを返す関数を作る。
 * mainWords は、words から、カタカナ語か英単語に付いた漢字 1 文字を除いたもの。names は、query のうち見出しの名前とみなすまとまりを、始まる位置ごとに短い順に並べたもの。
 */
function createRank(
  query: string,
  words: string[],
  mainWords: string[],
  names: string[][]
): (doc: SearchDocument) => number {
  const toEqualPattern = (text: string) =>
    new RegExp(`^[${SEPARATORS}]*${toPattern(text)}[${SEPARATORS}]*$`, 'iu');
  const equalsQuery = toEqualPattern(query);
  // 「テストデータ（再利用）」のように、末尾に補足が付いた題名も同じとみなす。
  const titleEqualsQuery = (title: string) =>
    equalsQuery.test(title) || equalsQuery.test(title.replace(/（[^）]*）$/u, ''));
  const includesQuery = toPhrasePattern(query, 'iu');
  const lettersOfNames = new Set(names.flat().map(toLetters));
  const equalsName = (title: string) => lettersOfNames.has(toLetters(title));
  // 長い名前を含む題名は、同じ位置から始まる短い名前も含む。
  const namePatterns = names.map(([shortestName]) => toPhrasePattern(shortestName, 'iu'));
  const includesName = (title: string) => namePatterns.some((pattern) => pattern.test(title));
  const hasAffix = mainWords.length < words.length;
  const includesMainWords = createAllWordsMatch(mainWords);
  const consistsOfMainWords = (title: string) =>
    includesMainWords(title) &&
    mainWords.reduce((rest, word) => rest.replaceAll(toLetters(word), ''), toLetters(title)) === '';
  const includesAllWords = createAllWordsMatch(words);

  const conditions: ((doc: SearchDocument) => boolean)[] = [
    ({ title, type }) => type === 'page' && titleEqualsQuery(title),
    ({ title }) => titleEqualsQuery(title),
    ({ title, keywords }) =>
      includesQuery.test(title) || keywords.some((keyword) => equalsQuery.test(keyword)),
    ({ title }) => includesMainWords(title) && includesName(title),
    ({ title }) =>
      equalsName(title) || (hasAffix && (includesAllWords(title) || consistsOfMainWords(title))),
    ({ description, keywords }) =>
      [description, ...keywords].some((text) => includesQuery.test(text)),
    // 「テスト前」の「前」が説明にだけある項目も、題名に「テスト」がある項目と同じ順にする。
    ({ title, description, keywords }) =>
      includesMainWords(title) || (hasAffix && includesAllWords(title, description, ...keywords)),
    ({ title }) => includesName(title),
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

/**
 * ids の順を results の順に混ぜる。results の先頭は変えず、ids の n 番目を、遅くとも 3n - 1 番目に出す。
 * createRank の条件は、想定していない検索語では目的の項目を大きく下げることがあるので、
 * 空白と記号で区切った語で探した順を ids に渡して、下がる幅を抑える。
 */
function mixOrder<T extends { id: string }>(results: T[], ids: string[]): T[] {
  const positions = new Map(results.map(({ id }, index) => [id, index]));
  const positionOf = (id: string) => positions.get(id) ?? Infinity;
  ids
    .filter((id) => positions.has(id))
    .forEach((id, index) => positions.set(id, Math.min(positionOf(id), 2 * index + 0.5)));
  return [...results].sort((left, right) => positionOf(left.id) - positionOf(right.id));
}

function createIndex(docs: SearchDocument[], tokenize: (text: string) => string[]) {
  const index = new MiniSearch<IndexedSearchDocument>({ fields: Object.keys(BOOST), tokenize });
  index.addAll(docs.map((doc) => ({ ...doc, keywords: doc.keywords.join(' ') })));
  return index;
}

/** 小文字の words に一致した索引の語 term のうち、強調する部分を返す。「Editor画面」なら「Editor」、「からの実行」なら「実行」。 */
function toHighlightedText(term: string, words: string[]): string {
  const typedWord = words.find((word) => term.startsWith(word));
  // 「す」が「すべての要素」の先頭に一致したら、「す」だけを強調する。
  const matched = typedWord && JAPANESE.test(typedWord) ? typedWord : term;
  const contentWords = (matched.match(WORD) ?? []).filter((word) => !STOP_WORD.test(word));
  // つづりが近いだけの「回ループ」は、短い「回」ではなく「ループ」を強調する。
  if (!typedWord) contentWords.sort((left, right) => right.length - left.length);
  return contentWords[0] ?? matched;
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
  const queryTermsOfWords = words.map((word) => word.toLowerCase());
  const rarities = queryTermsOfWords.map((queryTerm) => {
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
        terms: terms.map((term) => toHighlightedText(term, queryTermsOfWords)),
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
  /** 空白と記号で区切った語の索引。区切り方を変えると英語だけの検索結果が変わるので、MiniSearch の標準のままにする。 */
  const chunkIndex = createIndex(docs, MiniSearch.getDefault('tokenize'));
  /** 使うのは打ち間違えたときだけなので、検索ダイアログを開くのが遅くならないように、そのときに作る。 */
  let katakanaIndex: ReturnType<typeof createIndex> | undefined;
  const getKatakanaIndex = () =>
    (katakanaIndex ??= createIndex(docs, (text) => text.match(KATAKANA_WORD) ?? []));

  /** 項目に現れる、文字の種類で区切った単語。カタカナ語の語末の長音は除く。 */
  let knownWords: Set<string> | undefined;
  const getKnownWords = () =>
    (knownWords ??= new Set(
      docs.flatMap(({ title, description, keywords }) =>
        [title, description, ...keywords].flatMap(
          (text) => withoutLastLongVowel(text).match(WORD) ?? []
        )
      )
    ));
  /** 途中で切れた説明文の末尾に残った「プ」のような 1 文字は、単語とみなさない。 */
  const isKnownWord = (word: string) =>
    word.length > 1 && getKnownWords().has(withoutLastLongVowel(word));

  /**
   * 「テストクローン」や「結果非表示」のような複合語を、項目に単独で現れる 2 文字以上の語と、残りの断片に分ける。
   * 断片の文字が最も少なくなるように分ける。同じなら、「マッピングファイルアップロード」で
   * 「マッピングファイルのアップロード」も見つかるように、できるだけ短い語に分ける。
   */
  const splitIntoKnownWords = (word: string): string[] => {
    const toCost = (part: string) => (part !== word && isKnownWord(part) ? 0 : part.length + 0.1);
    /** 先頭からの文字数ごとの、最も良い分け方。 */
    const splits = [{ parts: [] as string[], cost: 0 }];
    for (let end = 1; end <= word.length; end += 1) {
      const candidates = splits.map(({ parts, cost }, start) => {
        const part = word.slice(start, end);
        return { parts: [...parts, part], cost: cost + toCost(part) };
      });
      splits.push(candidates.reduce((best, split) => (split.cost <= best.cost ? split : best)));
    }
    return splits[word.length].parts;
  };

  /**
   * 「結果表示」のような複合語を分ける。「非」のような漢字 1 文字の断片は、接頭辞か接尾辞なので除く。
   * カタカナ語が、項目にある語だけに分かれないときは、Intl.Segmenter の区切りを使う。
   * カタカナの断片は、「ショートカットキー」の「キー」のように短い語と、「サブスクリプション」の「ション」のように
   * 項目に単独で現れない語を除き、代わりに元の語も使う。
   */
  const splitCompound = (word: string): string[] => {
    const knownParts = splitIntoKnownWords(word);
    if (!STARTS_WITH_KATAKANA.test(word)) return knownParts.filter(({ length }) => length > 1);
    const segments = segmenter
      ? [...segmenter.segment(word)].map(({ segment }) => segment)
      : [word];
    const parts = knownParts.every(isKnownWord) ? knownParts : segments;
    const usedParts = parts.filter((part) => part.length >= 3 && isKnownWord(part));
    return usedParts.length === parts.length ? parts : [word, ...usedParts];
  };

  /** 1 文字入力するたびに検索するので、同じ文字列を調べ直さないように結果を覚えておく。 */
  const scoresOfTexts = new Map<string, Scores>();
  const scoreText = (text: string): Scores => {
    const scores = scoresOfTexts.get(text) ?? scoreSubstring(text, docs);
    scoresOfTexts.set(text, scores);
    return scores;
  };

  /** 内容を表す語かどうかを返す。「はじめに」のように、題名かキーワードと同じ語も当てはまる。 */
  const isContentWord = (word: string) => !STOP_WORD.test(word) || titlesAndKeywords.has(word);
  const toContentWords = (text: string) => splitWords(text, splitCompound).filter(isContentWord);

  const isUnknownLatinWord = (word: string) =>
    chunkIndex.search(word, { prefix: true }).length === 0;

  /** 日本語の検索語は一致した単語の珍しさも使って並べるので、「AI」に一致した項目を「API」に一致したとみなさない。 */
  const allowsTypo = (word: string) => word.length >= LONG_WORD_LENGTH || isUnknownLatinWord(word);

  const matchJapaneseWord = (word: string, scores = scoreText(word)): Matches =>
    toMatches(scores, toRarity(scores.size, docs.length), [word]);

  /**
   * どこにもない単語の代わりに探す語を返す。
   * - 「レポト」: 「レポート」のように、長音か「ッ」だけが違う単語。
   * - 「テストタブ」: 項目にある語に分けた「テスト」と「タブ」。
   * - 「切替」「取り消し」: 「切り替え」「取り消す」のように、送り仮名だけが違う単語。なければ、漢字だけの「取消」。「はじめ方」の「方」は、内容を表さないので探さない。
   * - 「変数名」: 前後の 2 文字の「変数」と「数名」、間に助詞が入った「変数の名」など。
   */
  const toSimilarWords = (word: string): string[] => {
    const findKnownWords = (normalize: (word: string) => string) => {
      const normalized = normalize(word);
      return [...getKnownWords()].filter((known) => normalize(known) === normalized);
    };

    if (STARTS_WITH_KATAKANA.test(word)) {
      const variants = word.length >= 3 ? findKnownWords(toBareSpelling) : [];
      if (variants.length > 0) return variants;
      const parts = splitIntoKnownWords(word);
      return parts.every(isKnownWord) ? parts : [];
    }
    const kanji = toKanji(word);
    const variants = kanji.length >= 2 ? findKnownWords(toKanji) : [];
    if (variants.length > 0) return variants;
    if (kanji !== word) return kanji && !STOP_WORD.test(kanji) ? [kanji] : [];
    if (word.length !== 3) return [];
    const [first, second, third] = word;
    const withParticle = ['の', 'を', 'が'].flatMap((particle) => [
      first + particle + second + third,
      first + second + particle + third,
    ]);
    return [first + second, second + third, ...withParticle];
  };

  /**
   * 単語の一致だけでは目的の項目が漏れることがあるまとまり。
   * - 「テストリト」: 「テストリトライ」に一致するので、打ち間違いとみなされず、「テストリスト」が漏れる。
   * - 「はじめ方」: 内容を表す単語がないので、ほかの単語と組み合わせると使われない。
   *
   * 「移行」で探せる「からの移行」、ひらがなだけの「まとめて」、項目にある単語の「リスト」は除く。
   */
  const isSearchedAsChunk = (chunk: string) =>
    JAPANESE.test(chunk) &&
    !STOP_WORD.test(chunk) &&
    !isKnownWord(chunk) &&
    (!STARTS_WITH_HIRAGANA.test(chunk) || toContentWords(chunk).length === 0);

  /** 「見る」のように、同じ漢字を含む項目でしか探せない単語。 */
  const isUnknownVerb = (word: string) => SINGLE_KANJI.test(word) && scoreText(word).size === 0;

  /**
   * どこにもない単語を、似た単語で探す。なければ、長いカタカナ語はつづりの近い語で探す。
   * 短い語は、つづりが近くても別の単語のことが多いので、ここでは探さず、search で unmatchedWords として扱う。
   */
  const matchSimilarWord = (word: string): Matches => {
    const matches = mergeMatches(
      toSimilarWords(word).map((similarWord) => matchJapaneseWord(similarWord))
    );
    if (matches.size > 0 || !LONG_KATAKANA_WORD.test(word)) return matches;
    return matchIndexedWords([word], getKatakanaIndex());
  };

  const idsOfNames = new Map<string, string[]>();
  /** name を含む項目の id を返す。長い文を貼り付けても遅くならないように、name の先頭の部分を含む項目 candidateIds だけを調べる。 */
  const findIdsWithName = (name: string, candidateIds: string[]): string[] => {
    const known = idsOfNames.get(name);
    if (known) return known;
    const pattern = toPhrasePattern(name, 'iu');
    const ids = candidateIds.filter((id) => {
      const doc = docsById.get(id);
      const texts = doc ? [doc.title, doc.description, ...doc.keywords] : [];
      return texts.some((text) => pattern.test(text));
    });
    idsOfNames.set(name, ids);
    return ids;
  };

  /**
   * query のうち、見出しの名前とみなすまとまりを返す。「Testim CLI 設定」なら「CLI 設定」が当てはまる。
   * 2 語以上のまとまりのうち、ほかの単語が NAME_RATIO 倍以上の項目にあるものを選び、始まる位置ごとに短い順に並べる。
   */
  const findNames = (query: string, words: string[], countOf: (word: string) => number) => {
    const phrases = [...query.matchAll(PHRASE)];
    const namesByStart = phrases.map(({ 0: firstPhrase, index: start }, first) => {
      const names: string[] = [];
      const [firstWord = ''] = firstPhrase.match(WORD) ?? [];
      let idsWithName = [...scoreText(firstWord).keys()];
      for (const { 0: last, index } of phrases.slice(first)) {
        const name = query.slice(start, index + last.length);
        idsWithName = findIdsWithName(name, idsWithName);
        const count = idsWithName.length;
        if (count === 0) break;
        const wordsInName = toContentWords(name);
        const isName = words.every(
          (word) => wordsInName.includes(word) || countOf(word) >= count * NAME_RATIO
        );
        if (wordsInName.length > 1 && isName) names.push(name);
      }
      return names;
    });
    return namesByStart.filter((names) => names.length > 0);
  };

  const search: SearchEngine['search'] = (input, category) => {
    const query = normalizeInput(input);
    const contentWords = toContentWords(query);
    const words = contentWords.length > 0 ? contentWords : (query.match(CHUNK) ?? []);
    const latinWords = words.filter((word) => !JAPANESE.test(word));
    const isJapanese = JAPANESE.test(query);
    const phrases = query.match(PHRASE) ?? [];
    const matchesOfWords = [
      matchIndexedWords(latinWords, chunkIndex, isJapanese ? allowsTypo : undefined),
    ];
    const affixes = findKanjiAffixes(query);
    // 「全テスト」の「全」や、どこにもない「見る」がない項目の順を下げないように、題名に含むかを確かめる単語に入れない。
    const mainWords = words.filter(
      (word) => affixes.every(({ kanji }) => kanji !== word) && !isUnknownVerb(word)
    );
    let names: string[][] = [];
    /** 「デバック」のような、どこにもなく、似た単語もない日本語の単語。 */
    const unmatchedWords: string[] = [];

    if (isJapanese) {
      const scoresOfWords = new Map(words.map((word) => [word, scoreText(word)]));
      const countOf = (word: string) => scoresOfWords.get(word)?.size ?? 0;

      for (const [word, scores] of scoresOfWords) {
        // 入力の途中の「て」で、「ログインして」のような無関係な項目を出さない。
        if (!JAPANESE.test(word) || SINGLE_HIRAGANA.test(word)) continue;
        const affixedWords = affixes.filter(({ kanji }) => kanji === word);
        if (affixedWords.length > 0) {
          // 「ステップ数」の「数」だけに一致した「数値の検証」は出さない。
          const usedScores = [...scores].filter(([id]) =>
            affixedWords.some((affixed) => scoreText(affixed.word).has(id))
          );
          matchesOfWords.push(matchJapaneseWord(word, new Map(usedScores)));
        } else {
          const matches =
            scores.size > 0 ? matchJapaneseWord(word, scores) : matchSimilarWord(word);
          matchesOfWords.push(matches);
          if (matches.size === 0) unmatchedWords.push(word);
        }
      }
      for (const pair of toNeighborPairs(query, words)) {
        const scores = scoreText(pair.text);
        // 2 語の分と重ねて数えないように、珍しいほうの語を超える珍しさだけを加える。助詞は強調しないので、強調する語には入れない。
        const rarityOfWords = toRarity(Math.min(...pair.words.map(countOf)), docs.length);
        const rarity = toRarity(scores.size, docs.length) - rarityOfWords;
        matchesOfWords.push(toMatches(scores, rarity, []));
      }
      names = findNames(query, mainWords, countOf);
    }
    // 英語だけの検索語は、単語で探した結果と同じになるので、まとまりでは探さない。
    const chunks = isJapanese ? (query.match(CHUNK) ?? []) : [];
    const matchesOfChunks = matchIndexedWords(chunks, chunkIndex);
    /** targets が chunks と同じなら、同じ検索を繰り返さない。 */
    const matchInChunks = (targets: string[]) =>
      targets.join(' ') === chunks.join(' ')
        ? matchesOfChunks
        : matchIndexedWords(targets, chunkIndex);
    const matchesOfAllWords = mergeMatches(matchesOfWords);
    const hasWordMatches = matchesOfAllWords.size > 0;
    // 「TestimLabs について」のように、どの単語もどこにもなければ、「について」のようなまとまりでも探す。
    const usedChunks = chunks.filter((chunk) =>
      hasWordMatches ? isSearchedAsChunk(chunk) : !ONLY_PARTICLE.test(chunk)
    );
    // 「テストのデバック」では、「テスト」と「デバッグ」を含む項目を先に出す。
    const matchesWithSimilarWords = mergeMatches([
      matchesOfAllWords,
      matchInChunks(unmatchedWords),
    ]);
    const matches: Matches = new Map([
      // 「について」や、「列から」とつづりの近い「から」だけに一致した項目は加えない。
      ...[...matchInChunks(usedChunks)].filter(
        ([, { terms }]) => !hasWordMatches || terms.some(isContentWord)
      ),
      ...matchesWithSimilarWords,
    ]);
    // 英語だけの検索語は、MiniSearch の順のままにする。
    const rank = isJapanese ? createRank(query, words, mainWords, names) : () => 0;
    // rank が同じ項目は、日本語の検索語なら一致した単語が多く珍しいほど、英語だけなら MiniSearch の点が高いほど先に出す。
    const toRelevance = ({ rarity, score }: { rarity: number; score: number }) =>
      isJapanese ? rarity * score : score;

    const results = [...matches]
      .flatMap(([id, match]) => {
        const doc = docsById.get(id);
        return doc && (!category || doc.category === category)
          ? [{ doc, match, hasWord: matchesOfAllWords.has(id), rank: rank(doc) }]
          : [];
      })
      .sort(
        (left, right) =>
          // 「スロー テスト」で、つづりが近いだけの「Salesforce フロー」を、「テスト」を含む項目より先に出さない。
          Number(right.hasWord) - Number(left.hasWord) ||
          left.rank - right.rank ||
          toRelevance(right.match) - toRelevance(left.match)
      )
      .map(({ doc, match }) => ({ ...doc, terms: [...match.terms, query, ...phrases] }));
    return mixOrder(results, [...matchesOfChunks.keys()]);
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
