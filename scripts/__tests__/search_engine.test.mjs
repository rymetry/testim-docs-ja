import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { createSearchEngine, splitByMatch } from '../../src/components/search/searchEngine.ts';

const NO_SEGMENTER = null;

const heading = (title, { category = 'ガイド', ...rest } = {}) => ({
  id: title,
  type: 'heading',
  title,
  slug: 'guide/page',
  description: '',
  category,
  keywords: [],
  parentTitle: '',
  headingSlug: title,
  ...rest,
});

const page = (title, rest) => heading(title, { type: 'page', headingSlug: '', ...rest });

function titles(docs, query, { category = null, segmenter } = {}) {
  return createSearchEngine(docs, segmenter)
    .search(query, category)
    .map((result) => result.title);
}

const marked = (text, terms, segmenter) =>
  splitByMatch(text, terms, segmenter)
    .map((part) => (part.isMatch ? `[${part.text}]` : part.text))
    .join('');

describe('日本語の検索', () => {
  it('見出しの途中にある単語で見つかる', () => {
    const docs = [
      heading('Testim の使い方を学ぶ'),
      heading('Fasten Your Seatbelts! Web テスト記録プロセスの最適化'),
      heading('設定ファイル'),
    ];

    assert.deepEqual(titles(docs, '使い方'), ['Testim の使い方を学ぶ']);
    assert.deepEqual(titles(docs, '最適化'), [
      'Fasten Your Seatbelts! Web テスト記録プロセスの最適化',
    ]);
  });

  it('文で検索すると、助詞の違いを無視し、助詞だけが一致した項目は出さない', () => {
    const docs = [
      heading('テストを保存する'),
      heading('保存したテストの一覧'),
      heading('テストを記録する'),
      heading('要素を検証する'),
    ];

    assert.deepEqual(titles(docs, 'テストを保存する').sort(), [
      'テストを保存する',
      '保存したテストの一覧',
    ]);
  });

  it('ひらがなだけの検索語は、文字列を含む項目だけを出す', () => {
    const docs = [heading('ここからどうする'), heading('すべての要素を選ぶ')];

    assert.deepEqual(titles(docs, 'どうすればいい'), []);
    assert.deepEqual(titles(docs, 'から を'), []);
    assert.deepEqual(titles(docs, 'すべて'), ['すべての要素を選ぶ']);
  });

  it('すべての単語を含む項目がなければ、一部の単語を含む項目を出す', () => {
    const docs = [heading('並列実行'), heading('環境の設定'), heading('要素を検証する')];

    assert.deepEqual(titles(docs, '並列実行を設定する').sort(), ['並列実行', '環境の設定']);
  });

  it('単語の区切りが見出しと検索語で食い違っても、文字列を含む見出しが出る', () => {
    const docs = [
      heading('ナビゲーションステップでベース URL をオーバーライドする'),
      heading('モバイルテスト入門'),
      heading('設定ファイル'),
    ];

    assert.deepEqual(titles(docs, 'ナビゲーション'), [
      'ナビゲーションステップでベース URL をオーバーライドする',
    ]);
    assert.deepEqual(titles(docs, 'モバイルテス'), ['モバイルテスト入門']);
  });

  it('文字列の一致は、説明文とキーワードも対象にする', () => {
    const text = 'ナビゲーションステップでベース URL をオーバーライドする';
    const docs = [page('説明文', { description: text }), page('キーワード', { keywords: [text] })];

    assert.deepEqual(titles(docs, 'ナビゲーション').sort(), ['キーワード', '説明文']);
  });

  it('検索語と同じ題名の項目を、検索語を含む長い題名の項目より先に出す', () => {
    const docs = [
      page('共有ステップライブラリ', { keywords: ['共有ステップ', '共有', 'ステップ'] }),
      page('共有ステップ'),
    ];

    assert.deepEqual(titles(docs, '共有ステップ'), ['共有ステップ', '共有ステップライブラリ']);
  });

  it('単語が題名にある項目を、キーワードだけにある題名の短い項目より先に出す', () => {
    const docs = [
      page('メール検証', { keywords: ['ログイン', 'メール', '検証'] }),
      page('ログイン処理のベストプラクティス', { keywords: ['ログイン'] }),
    ];

    assert.deepEqual(titles(docs, 'ログイン'), ['ログイン処理のベストプラクティス', 'メール検証']);
  });

  it('検索語をそのまま含む見出しを、単語を多く含むだけのページより先に出す', () => {
    const docs = [
      page('保存されなかったテストの復旧', { keywords: ['テスト', '保存'] }),
      heading('ステップ 5: テストを保存する'),
    ];

    assert.deepEqual(titles(docs, 'テストを保存する'), [
      'ステップ 5: テストを保存する',
      '保存されなかったテストの復旧',
    ]);
  });

  it('英数字の前後の空白と大文字小文字が違っても、そのまま含む見出しとして扱う', () => {
    const docs = [
      page('Web とモバイルのテスト', { keywords: ['モバイル'] }),
      heading('ローカルデバイスを使用したモバイル Web テストの記録'),
    ];

    assert.equal(
      titles(docs, 'モバイルwebテスト')[0],
      'ローカルデバイスを使用したモバイル Web テストの記録'
    );
  });

  it('検索語と同じキーワードを持つページを先に出す', () => {
    const docs = [
      heading('並列に実行'),
      page('複数ブラウザ', { keywords: ['ブラウザ', 'テスト', '並列実行', '設定'] }),
    ];

    assert.deepEqual(titles(docs, '並列実行'), ['複数ブラウザ', '並列に実行']);
  });

  it('入力の途中でも、入力した文字を含む見出しを短い順に先に出す', () => {
    const docs = [
      page('ログイン処理のベストプラクティス'),
      heading('結果ラベルを追加する'),
      page('ラベル'),
    ];

    assert.deepEqual(titles(docs, 'ラベ'), [
      'ラベル',
      '結果ラベルを追加する',
      'ログイン処理のベストプラクティス',
    ]);
  });

  it('1 文字違いの別の単語には一致させない', () => {
    const docs = [heading('テストの記録'), heading('テキストの検証'), heading('ステップの追加')];

    assert.deepEqual(titles(docs, 'テスト'), ['テストの記録']);
    assert.deepEqual(titles(docs, 'テキスト'), ['テキストの検証']);
  });

  it('ほかに見つからなければ、1 文字違いの単語を含む項目を出す', () => {
    const docs = [heading('ブラウザの設定'), heading('ボディの検証'), heading('リスト')];

    assert.deepEqual(titles(docs, 'ブラウザー'), ['ブラウザの設定']);
    assert.deepEqual(titles(docs, 'ボディー'), ['ボディの検証']);
    assert.deepEqual(titles(docs, 'テスト'), []);
  });
});

describe('英語の検索', () => {
  const docs = [
    heading('REST client'),
    heading('API テスト'),
    heading('Testim REST API'),
    heading('Jenkins 統合'),
  ];

  it('空白で区切った単語は、どれかを含めば出し、すべて含む項目を先頭に出す', () => {
    const found = titles(docs, 'REST API');

    assert.equal(found[0], 'Testim REST API');
    assert.deepEqual([...found].sort(), ['API テスト', 'REST client', 'Testim REST API']);
  });

  it('単語の先頭だけの入力と、つづりの誤りでも見つかる', () => {
    assert.deepEqual(titles(docs, 'jenk'), ['Jenkins 統合']);
    assert.deepEqual(titles(docs, 'jenkns'), ['Jenkins 統合']);
  });

  it('単語の途中には一致させない', () => {
    assert.deepEqual(titles([heading('latest version'), heading('test')], 'test'), ['test']);
  });
});

describe('カテゴリの絞り込み', () => {
  it('選んだカテゴリの項目だけを出す', () => {
    const docs = [
      heading('ナビゲーションの確認', { category: 'ガイド' }),
      heading('ナビゲーションステップでベース URL をオーバーライドする', { category: '設定' }),
    ];

    assert.equal(titles(docs, 'ナビゲーション').length, 2);
    assert.deepEqual(titles(docs, 'ナビゲーション', { category: 'ガイド' }), [
      'ナビゲーションの確認',
    ]);
    assert.deepEqual(titles(docs, 'ナビゲーション', { category: '設定' }), [
      'ナビゲーションステップでベース URL をオーバーライドする',
    ]);
  });

  it('選んだカテゴリにすべての単語を含む項目がなければ、そのカテゴリから一部を含む項目を出す', () => {
    const docs = [
      heading('並列実行の設定', { category: 'ガイド' }),
      heading('環境の設定', { category: '設定' }),
      heading('並列実行', { category: 'ガイド' }),
    ];

    assert.deepEqual(titles(docs, '並列実行の設定', { category: '設定' }), ['環境の設定']);
  });
});

describe('Intl.Segmenter がないブラウザ', () => {
  const docs = [
    heading('Testim の使い方を学ぶ'),
    heading('Testim REST API'),
    heading('REST client'),
  ];

  it('英語でも日本語でも見つかる', () => {
    assert.deepEqual(titles(docs, '使い方', { segmenter: NO_SEGMENTER }), [
      'Testim の使い方を学ぶ',
    ]);
    assert.deepEqual(titles(docs, 'REST API', { segmenter: NO_SEGMENTER }), [
      'Testim REST API',
      'REST client',
    ]);
  });

  it('一致した箇所を強調する', () => {
    const [result] = createSearchEngine(docs, NO_SEGMENTER).search('使い方', null);

    assert.equal(marked(result.title, result.terms, NO_SEGMENTER), 'Testim の[使い方]を学ぶ');
  });
});

describe('一致した語の強調', () => {
  const highlight = (title, query) => {
    const [result] = createSearchEngine([heading(title)]).search(query, null);
    return marked(result.title, result.terms);
  };

  it('日本語の文では、助詞を除いて一致した単語だけを強調する', () => {
    assert.equal(
      highlight('ステップ 5: テストを保存する', 'テストの保存'),
      'ステップ 5: [テスト]を[保存]する'
    );
  });

  it('長音で区切られた単語も、長音まで強調する', () => {
    assert.equal(
      highlight('フィルタービューの保存', 'フィルタービューを保存'),
      '[フィルタービュー]の[保存]'
    );
  });

  it('検索語をそのまま含む箇所は、助詞も含めて 1 つにまとめる', () => {
    assert.equal(
      highlight('編集したテストを保存する', 'テストを保存'),
      '編集した[テストを保存]する'
    );
  });

  it('隣り合う単語は 1 つにまとめる', () => {
    assert.equal(highlight('テスト管理の概要', 'テスト管理'), '[テスト管理]の概要');
  });

  it('文字列だけが一致した見出しも強調する', () => {
    assert.equal(highlight('モバイルテスト入門', 'モバイルテス'), '[モバイルテス]ト入門');
  });

  it('キーワードでも一致した項目は、題名に含まれる単語と文字列の両方を強調する', () => {
    const highlightTitle = (title, keyword, query) => {
      const [result] = createSearchEngine([page(title, { keywords: [keyword] })]).search(
        query,
        null
      );
      return marked(result.title, result.terms);
    };

    assert.equal(
      highlightTitle('モックネットワークレスポンスのテスト', 'モックリクエスト', 'モック'),
      '[モック]ネットワークレスポンスのテスト'
    );
    assert.equal(
      highlightTitle('保存したテストの一覧', 'テストを保存', 'テストを保存'),
      '[保存]した[テスト]の一覧'
    );
  });

  it('文字列の一致は、空白や記号の有無が違っても強調する', () => {
    assert.equal(highlight('仮想 iOS デバイスの接続', '仮想iOSデバ'), '[仮想 iOS デバ]イスの接続');
    assert.equal(marked('カスタム（Web）テスト', ['カスタムwebテ']), '[カスタム（Web）テ]スト');
    assert.equal(marked('新規 REST-API の概要', ['rest apiの概']), '新規 [REST-API の概]要');
    assert.equal(marked('a pi', ['api']), 'a pi');
  });

  it('1 文字の単語は、単語として現れる箇所だけを強調する', () => {
    assert.equal(marked('見出しが見つからない', ['見']), '見出しが[見]つからない');
  });

  it('英語は大文字と小文字を区別せず、単語ごとに強調する', () => {
    assert.equal(highlight('Testim REST API', 'rest api'), 'Testim [REST] [API]');
  });

  it('一致がなければ元の文字列を 1 つで返す', () => {
    assert.deepEqual(splitByMatch('設定ファイル', ['api']), [
      { text: '設定ファイル', isMatch: false },
    ]);
    assert.deepEqual(splitByMatch('', ['api']), []);
  });
});
