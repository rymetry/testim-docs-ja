import { readdir, readFile } from 'node:fs/promises';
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

/** 「Testim」のように、多くの項目にある語を作るための項目。 */
const headingsWith = (word, count = 30) =>
  Array.from({ length: count }, (_, index) => heading(`${word} の項目 ${index + 1}`));

const marked = (text, terms) =>
  splitByMatch(text, terms)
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

  it('文で検索すると、助詞の違いを無視して多くの単語を含む順に並べ、助詞だけが一致した項目は出さない', () => {
    const docs = [
      heading('テストを記録する'),
      heading('保存したテストの一覧'),
      heading('要素を検証する'),
      heading('テストを保存する'),
    ];

    assert.deepEqual(titles(docs, 'テストを保存する'), [
      'テストを保存する',
      '保存したテストの一覧',
      'テストを記録する',
    ]);
  });

  it('入力の途中のかな 1 文字では、かなが途中にあるだけの項目も、助詞だけが一致した項目も出さない', () => {
    const docs = [
      heading('ログインして実行する'),
      heading('すべての要素を選ぶ'),
      heading('Grid の設定'),
    ];

    assert.deepEqual(titles(docs, 'て'), []);
    assert.deepEqual(titles(docs, 'の'), []);
    assert.deepEqual(titles(docs, 'す'), ['すべての要素を選ぶ']);
  });

  it('ひらがなだけの検索語は、文字列を含む項目だけを出す', () => {
    const docs = [
      heading('ここからどうする'),
      heading('すべての要素を選ぶ', { description: '要素を選びます' }),
    ];

    assert.deepEqual(titles(docs, 'どうすればいい'), []);
    assert.deepEqual(titles(docs, 'すべて'), ['すべての要素を選ぶ']);
    assert.deepEqual(titles([...docs, heading('接続できない')], 'できない'), ['接続できない']);
    assert.deepEqual(titles(docs, 'すべて ここから').sort(), [
      'ここからどうする',
      'すべての要素を選ぶ',
    ]);
  });

  it('複合動詞の前に付いた漢字 1 文字では探さない', () => {
    const docs = [heading('再実行の方法'), heading('要素の割り当て'), heading('要素の当て方')];

    assert.deepEqual(titles(docs, '再割り当て'), ['要素の割り当て']);
  });

  it('長い複合語の途中にある単語でも、ほかの単語と組み合わせて見つかる', () => {
    const docs = [
      heading('テストデータファイルの管理'),
      heading('Shared Step/グループに直接アクセスする'),
      heading('設定ファイル'),
    ];

    assert.equal(titles(docs, 'ファイルを管理')[0], 'テストデータファイルの管理');
    assert.deepEqual(titles(docs, 'グループのアクセス'), [
      'Shared Step/グループに直接アクセスする',
    ]);
  });

  it('複合語の接頭辞だけが同じ項目は出さない', () => {
    const docs = [heading('再生ボタン'), heading('実行の時間')];

    assert.deepEqual(titles(docs, '再実行時間'), ['実行の時間']);
  });

  it('続けて書いた複合語は、間に助詞が入った項目でも見つかる', () => {
    const docs = [heading('テスト結果の表示'), heading('データをテストに渡す'), heading('結果')];

    assert.equal(titles(docs, '結果表示')[0], 'テスト結果の表示');
    assert.equal(titles(docs, '結果非表示')[0], 'テスト結果の表示');
    assert.equal(titles(docs, 'テストデータ')[0], 'データをテストに渡す');
    assert.equal(
      titles([heading('テストデータ'), ...docs], 'テストデータ')[1],
      'データをテストに渡す'
    );
  });

  it('カタカナ語は、一部の文字だけが同じ別の語に一致させない', () => {
    const docs = [
      heading('セキュリティのレベル'),
      heading('ターゲット要素の編集'),
      heading('ガイドライン'),
      heading('ライブラリ'),
    ];

    assert.deepEqual(titles(docs, 'セレクター'), []);
    assert.deepEqual(titles(docs, 'オーバーライド'), []);
    assert.deepEqual(titles([heading('ログイン')], 'プラグイン'), []);
    assert.deepEqual(titles([heading('レスポンス')], 'サーバーレス'), []);
  });

  it('カタカナの複合語は、項目に単独で現れない断片では探さない', () => {
    const docs = [heading('ナビゲーションステップ'), heading('サブスクリプションプラン')];

    assert.deepEqual(titles(docs, 'サブスクリプション'), ['サブスクリプションプラン']);
    assert.deepEqual(titles(docs, 'マイグレーション'), []);
  });

  it('カタカナの複合語は、項目に単独で現れる語に分けて探す', () => {
    const docs = [
      ...headingsWith('テスト'),
      heading('CSV を使ったテストのクローン'),
      heading('マッピングを書いたファイルのアップロード'),
    ];

    for (const segmenter of [undefined, NO_SEGMENTER]) {
      assert.equal(
        titles(docs, 'テストクローン', { segmenter })[0],
        'CSV を使ったテストのクローン'
      );
      assert.deepEqual(titles(docs, 'マッピングファイルアップロード', { segmenter }), [
        'マッピングを書いたファイルのアップロード',
      ]);
    }
    assert.deepEqual(titles([heading('タブの検証'), heading('テスト')], 'テストタブ').sort(), [
      'タブの検証',
      'テスト',
    ]);
  });

  it('カタカナの複合語を分けるときも、語末の長音の有無は区別しない', () => {
    const docs = [
      heading('ユーザーのロール'),
      heading('ブラウザの実行ログ'),
      heading('パラメーターの一覧'),
    ];

    for (const segmenter of [undefined, NO_SEGMENTER]) {
      assert.deepEqual(titles(docs, 'ユーザロール', { segmenter }), ['ユーザーのロール']);
      assert.deepEqual(titles(docs, 'ブラウザーログ', { segmenter }), ['ブラウザの実行ログ']);
    }
    for (const query of ['パラメータリスト', 'パラメーターリスト']) {
      assert.deepEqual(titles(docs, query), ['パラメーターの一覧'], query);
    }
  });

  it('カタカナの複合語は、できるだけ短い語に分ける', () => {
    const docs = [
      heading('ファイルアップロードの検証'),
      heading('マッピングファイルのアップロード'),
      heading('ファイルのマッピング'),
    ];

    assert.equal(
      titles(docs, 'マッピングファイルアップロード')[0],
      'マッピングファイルのアップロード'
    );
  });

  it('カタカナ 5 文字までの語は分けない', () => {
    const docs = [heading('テストログの確認'), heading('テストの記録')];

    assert.deepEqual(titles(docs, 'テストログ'), ['テストログの確認']);
  });

  it('漢字 1 文字の動詞は、送り仮名の違う語に一致させない', () => {
    const docs = [heading('自動テスト'), heading('テストが動かない'), heading('動的な値')];

    assert.deepEqual(titles(docs, '動かない'), ['テストが動かない']);
    assert.deepEqual(titles([heading('ご利用いただく前に')], '用いる'), []);
  });

  it('どこにもない複合動詞は、送り仮名だけが違う語で見つけ、同じ漢字があるだけの語に一致させない', () => {
    const docs = [heading('読み取り専用モード'), heading('変更を取り消す'), heading('予約の取消')];

    assert.deepEqual(titles(docs, '取り消し').sort(), ['予約の取消', '変更を取り消す']);
    assert.deepEqual(titles(docs.slice(0, 1), '取り消し'), []);
  });

  it('途中の送り仮名を省いた語でも見つかる', () => {
    const docs = [
      ...headingsWith('ブランチ'),
      heading('ブランチの切り替え'),
      heading('グループの繰り返しループ'),
      heading('環境'),
      page('ペルソナの作成', { keywords: ['環境切り替え'] }),
    ];

    for (const [query, title] of [
      ['繰返し', 'グループの繰り返しループ'],
      ['ブランチの切替え', 'ブランチの切り替え'],
      ['環境切替', 'ペルソナの作成'],
    ]) {
      assert.equal(titles(docs, query)[0], title, query);
    }
    assert.deepEqual(
      titles(docs, '切替え').sort(),
      ['ブランチの切り替え', 'ペルソナの作成'].sort()
    );
  });

  it('カタカナ語か英単語に付いた漢字 1 文字だけが一致した項目は出さない', () => {
    const docs = [
      heading('ステップをグループ化する'),
      heading('数値の検証'),
      heading('URL の変更'),
      heading('旧画面'),
    ];

    assert.deepEqual(titles(docs, 'ステップ数'), ['ステップをグループ化する']);
    assert.deepEqual(titles(docs, '旧ステップの一覧'), ['ステップをグループ化する']);
    assert.deepEqual(titles(docs, 'モジュール化'), []);
    assert.deepEqual(titles(docs, '旧URL'), ['URL の変更']);
    assert.deepEqual(titles(docs, 'URL数'), ['URL の変更']);
  });

  it('カタカナ語の前後の漢字のうち、2 文字以上の語と動詞は検索に使う', () => {
    const docs = ['一覧', '結果', '記録'].map((name) => heading(`テストの${name}`));

    assert.equal(titles(docs, 'テスト結果')[0], 'テストの結果');
    assert.equal(titles([heading('記入テスト'), ...docs], '記録テスト')[0], 'テストの記録');
    assert.equal(
      titles([...docs, heading('テストを短く作る')], 'テスト作る')[0],
      'テストを短く作る'
    );
  });

  it('カタカナ語に付いた漢字 1 文字も含む項目を、カタカナ語だけを含む項目より先に出す', () => {
    const docs = ['ステップ', 'CLI ステップの例', '新しいステップを作る', '別のステップ'].map(
      (title) => heading(title)
    );

    assert.equal(titles(docs, 'ステップ例')[0], 'CLI ステップの例');
    assert.equal(titles(docs, '新ステップ')[0], '新しいステップを作る');
    assert.equal(titles(docs, '別ステップ')[0], '別のステップ');
  });

  it('付いた漢字 1 文字を除くと検索語と同じになる題名を、漢字が説明にある項目より先に出す', () => {
    const docs = [
      ...headingsWith('テストデータ'),
      page('テストデータ'),
      page('テストデータの条件', { description: 'テストデータの名前とデータの名を指定する' }),
    ];

    assert.equal(titles(docs, 'テストデータ名')[0], 'テストデータ');
  });

  it('カタカナ語に付いた漢字 1 文字がない題名も、ほかの単語をすべて含めば先に出す', () => {
    const docs = [
      ...headingsWith('テスト'),
      heading('複数ブラウザでテストを実行'),
      heading('スケジューラーの一覧と、その詳しい使い方の説明'),
      heading('スケジューラーでテストを実行する'),
      page('全プロジェクトの管理', { keywords: ['スケジューラー', 'テスト'] }),
    ];

    for (const query of [
      'スケジューラーで全テストを実行する',
      'スケジューラーでテスト中に実行する',
    ]) {
      assert.equal(titles(docs, query)[0], 'スケジューラーでテストを実行する', query);
    }
  });

  it('カタカナ語か英単語と、付いた漢字 1 文字が、題名と説明とキーワードに分かれた項目も、題名に語があるだけの項目より先に出す', () => {
    const docs = [
      ...headingsWith('API'),
      page('鍵の管理', { description: 'API を使う準備' }),
      ...headingsWith('テスト'),
      page('フック（Hooks）', { description: 'テストの前後に処理を実行します' }),
      page('値の抽出', { keywords: ['パラメーター'] }),
      ...headingsWith('パラメーター'),
    ];

    assert.equal(titles(docs, 'テスト前')[0], 'フック（Hooks）');
    assert.equal(titles(docs, 'パラメーター値')[0], '値の抽出');
    assert.equal(titles(docs, 'API鍵')[0], '鍵の管理');
  });

  it('2 つの語に付いた同じ漢字 1 文字は、どちらの語と並んでいても順番に使う', () => {
    const docs = ['テストの編集', 'テストに付ける名', 'タブ', 'タブの名', '環境'].map((title) =>
      heading(title)
    );

    assert.deepEqual(titles(docs, 'テスト名とタブ名').slice(0, 2).sort(), [
      'タブの名',
      'テストに付ける名',
    ]);
  });

  it('カタカナ語に付いた漢字 1 文字があっても、検索語のまとまりを含む見出しを先に出す', () => {
    const docs = [
      ...headingsWith('ステップ'),
      heading('ステップのカスタム', { description: 'ステップの検証' }),
      heading('カスタム検証（JavaScript）'),
    ];

    assert.equal(titles(docs, 'ステップ数 カスタム検証')[0], 'カスタム検証（JavaScript）');
  });

  it('漢字 1 文字を付けたカタカナ語がどこかにあれば、その語を含む項目を先に出す', () => {
    const docs = [...headingsWith('Testim のテスト'), heading('テスト名'), heading('各テスト')];

    assert.equal(titles(docs, 'Testim テスト名')[0], 'テスト名');
    assert.equal(titles(docs, 'Testim 各テスト')[0], '各テスト');
  });

  it('語の前に付けた数は、年月日のほかは検索に使わない', () => {
    const docs = [
      heading('例 2'),
      page('MFA の設定', { keywords: ['多要素認証'] }),
      heading('SOC 2 の認証取得'),
    ];

    assert.equal(titles(docs, '2要素認証')[0], 'MFA の設定');
    for (const query of ['2回目', '2つ', '2ステップ']) assert.deepEqual(titles(docs, query), []);
    for (const unit of ['年', '月', '日']) {
      const dates = [heading(`変更 2${unit}`), heading(`変更 12${unit}`)];
      assert.equal(titles(dates, `12${unit}の変更`)[0], `変更 12${unit}`);
    }
  });

  it('語の後に付けた数と、空白で区切った数は、検索に使う', () => {
    const docs = [12, 13].flatMap((number) => [
      heading(`ステップ ${number} の検証`),
      heading(`EC${number} の設定`),
      heading(`バージョン 1.${number} の変更`),
    ]);

    for (const [query, title] of [
      ['検証するステップ13の一覧', 'ステップ 13 の検証'],
      ['検証 13 ステップ', 'ステップ 13 の検証'],
      ['ステップ 13の一覧', 'ステップ 13 の検証'],
      ['ステップ 13を記録', 'ステップ 13 の検証'],
      ['ステップ13一覧', 'ステップ 13 の検証'],
      ['EC13一覧', 'EC13 の設定'],
      ['バージョン 1.13一覧', 'バージョン 1.13 の変更'],
    ]) {
      assert.equal(titles(docs, query)[0], title, query);
    }
  });

  it('漢字 1 文字の名詞は、続く助詞の違いを無視する', () => {
    const particles = 'を が は に で と も へ や から まで より だけ など ごと'.split(' ');
    for (const particle of particles) {
      const docs = [heading(`値${particle}`), heading('値の設定')];
      assert.equal(titles(docs, `値${particle}設定`)[0], '値の設定', particle);
    }
    assert.deepEqual(titles([heading('分析'), heading('分かりやすい設定')], '分からない'), [
      '分かりやすい設定',
    ]);
  });

  it('漢字 1 文字の語は、漢字が続く単語の途中には一致させない', () => {
    const docs = [heading('テストの実行'), heading('行の追加'), heading('データ行')];

    assert.deepEqual(titles(docs, '行').sort(), ['データ行', '行の追加']);
    assert.equal(titles([page('実行', { description: '行を選ぶ' }), ...docs], '行').at(-1), '実行');
    assert.deepEqual(titles(docs, '行を追加'), ['行の追加', 'データ行']);
    assert.equal(titles([heading('実行を追加する'), ...docs], '行を追加')[0], '行の追加');
  });

  it('動詞がどこにもなければ、同じ漢字で始まる単語で見つかる', () => {
    const docs = [heading('テストの作成'), heading('クリック操作'), heading('別の方法')];

    assert.deepEqual(titles(docs, '作り方'), ['テストの作成']);
    assert.deepEqual(titles(docs, 'テストを作る'), ['テストの作成']);
    assert.deepEqual(titles([...docs, heading('作り直す')], '作り方'), ['作り直す']);
    assert.deepEqual(titles([heading('待つ'), heading('待機')], '待ち').sort(), ['待つ', '待機']);
  });

  it('どこにもない動詞と同じ漢字があるだけの項目を、ほかの単語と同じ題名の項目より先に出さない', () => {
    const docs = [
      ...headingsWith('ステップ'),
      page('ステップ'),
      page('見積品目エディター'),
      heading('ステップが見つからない'),
      page('変換', { description: 'リードを商談に変換するステップ' }),
    ];

    for (const query of ['ステップ 見る', 'ステップを見る', 'ステップを変える']) {
      assert.equal(titles(docs, query)[0], 'ステップ', query);
    }
    assert.equal(titles([...docs, page('API ステップ')], 'api ステップ 見る')[0], 'API ステップ');
  });

  it('漢字 1 文字の単語がどこかにあれば、その単語がない題名を先に出さない', () => {
    const docs = [
      ...headingsWith('ステップ'),
      page('ステップ'),
      page('値の一覧', { description: 'ステップの設定' }),
    ];

    assert.equal(titles(docs, 'ステップ 値')[0], '値の一覧');
  });

  it('どこにもない動詞と同じ漢字の単語も題名にある項目を、ほかの単語だけがある項目より先に出す', () => {
    const docs = [...headingsWith('データ'), heading('CSV データの入力'), heading('入力')];

    assert.equal(titles(docs, 'データを入れる')[0], 'CSV データの入力');
  });

  it('漢字 3 文字の語がどこにもなければ、含まれる 2 文字の語で見つかる', () => {
    const docs = [
      heading('変数の一覧'),
      heading('テストの再実行'),
      heading('テストの実行'),
      heading('変更の履歴'),
    ];

    for (const segmenter of [undefined, NO_SEGMENTER]) {
      assert.deepEqual(titles(docs, '変数名', { segmenter }), ['変数の一覧']);
    }
    assert.deepEqual(titles([heading('文字の入力')], '文字数'), ['文字の入力']);
    assert.deepEqual(titles([heading('複数の記録'), heading('数値の検証')], '複数値').sort(), [
      '数値の検証',
      '複数の記録',
    ]);
    assert.deepEqual(titles([...docs, heading('機能一覧')], '新機能'), ['機能一覧']);
    assert.deepEqual(titles(docs, '再実行'), ['テストの再実行']);
  });

  it('漢字 3 文字の語がどこにもなければ、間に助詞が入った語でも見つかる', () => {
    const particles = ['の', 'を', 'が'];
    for (const title of particles.flatMap((particle) => [
      `値${particle}検証`,
      `検証${particle}値`,
    ])) {
      const docs = [...headingsWith('検証'), heading(`一覧にある要素の${title}`)];
      assert.equal(titles(docs, title.replace(/[のをが]/, ''))[0], `一覧にある要素の${title}`);
    }
  });

  it('どこにもない漢字の語は、1 文字ずつに分けて探さない', () => {
    const docs = ['関連リスト', '数値の検証', '初期の値', 'グループ化'].map((title) =>
      heading(title)
    );

    for (const segmenter of [undefined, NO_SEGMENTER]) {
      assert.deepEqual(titles(docs, '関数', { segmenter }), []);
      assert.deepEqual(titles(docs, '初期化', { segmenter }), ['初期の値']);
    }
  });

  it('どこにもない複合語は、項目にある 2 語に分けて探す', () => {
    const docs = [
      heading('ステップのコピー'),
      heading('ショートカット'),
      heading('要素の非表示を待つ'),
      heading('スキップ'),
      heading('再試行の設定'),
      heading('回数の上限'),
    ];

    for (const segmenter of [undefined, NO_SEGMENTER]) {
      assert.deepEqual(titles(docs, 'ステップコピー', { segmenter }), ['ステップのコピー']);
      assert.equal(titles(docs, '要素非表示', { segmenter })[0], '要素の非表示を待つ');
    }
    assert.deepEqual(titles(docs, 'ショートステップ', { segmenter: NO_SEGMENTER }), []);
    assert.deepEqual(titles(docs, '再試行回数', { segmenter: NO_SEGMENTER }).sort(), [
      '再試行の設定',
      '回数の上限',
    ]);
  });

  it('漢字の複合語は、漢字 1 文字の語には分けない', () => {
    const docs = ['数の上限', '値の一覧', '数値の設定', '検証'].map((title) => heading(title));

    assert.deepEqual(titles(docs, '数値検証').sort(), ['数値の設定', '検証']);
  });

  it('複合語がどこかにあっても、含まれる単語でも見つかる', () => {
    const docs = ['ステップアイコン', 'ステップの追加', '非同期処理', '処理の一覧'].map((title) =>
      heading(title)
    );

    assert.deepEqual(titles(docs, 'ステップアイコン'), ['ステップアイコン', 'ステップの追加']);
    assert.deepEqual(titles(docs, '非同期処理'), ['非同期処理', '処理の一覧']);
  });

  it('単語の間の空白は無視し、記号をまたいだ一致は除く', () => {
    const docs = [
      heading('リモート モバイル テストを実行する'),
      heading('ベストプラクティス - クリーンアップ'),
    ];

    assert.deepEqual(titles(docs, 'リモートモバイルテスト'), [
      'リモート モバイル テストを実行する',
    ]);
    assert.deepEqual(titles(docs, 'スクリーン'), []);
  });

  it('説明文とキーワードも検索の対象にする', () => {
    const docs = [
      page('説明文', { description: 'ナビゲーションステップで Jenkins を使う' }),
      page('キーワード', { keywords: ['CI', 'ナビゲーションステップ', 'Jenkins'] }),
    ];

    assert.deepEqual(titles(docs, 'ナビゲーション').sort(), ['キーワード', '説明文']);
    assert.deepEqual(titles(docs, 'Jenkins').sort(), ['キーワード', '説明文']);
  });

  it('全角の空白でも単語を区切る', () => {
    const docs = [heading('テスト結果'), heading('結果を確認する'), heading('設定')];

    assert.deepEqual(titles(docs, '結果\u3000確認'), titles(docs, '結果 確認'));
    assert.deepEqual(titles(docs, 'テスト\u3000確認').sort(), ['テスト結果', '結果を確認する']);
    assert.equal(
      titles([...docs, heading('ローカル\u3000グリッド')], 'ローカルグリッド').length,
      1
    );
  });

  it('全角の英数字と半角のカタカナは、普通の幅の文字と同じとみなす', () => {
    const docs = [heading('設定'), heading('CLI 設定'), heading('ステップ 13'), heading('テスト')];

    assert.equal(titles(docs, 'ＣＬＩ 設定')[0], 'CLI 設定');
    assert.equal(titles([heading('ステップ 12'), ...docs], 'ステップ１３')[0], 'ステップ 13');
    assert.deepEqual(titles(docs, 'ﾃｽﾄ'), ['テスト']);
    assert.deepEqual(titles([heading('バグの報告')], 'ﾊﾞｸﾞ'), ['バグの報告']);
    assert.deepEqual(titles([heading('CSV'), ...docs], 'ｃｌｉ'), ['CLI 設定']);
  });

  it('日本語の入力中に末尾に現れる全角の子音は、検索に使わない', () => {
    const docs = [heading('テストの保存'), heading('SMS の検証'), heading('Shared Step')];

    for (const query of ['テストｓ', 'テストｓｈ']) {
      assert.deepEqual(titles(docs, query), ['テストの保存'], query);
    }
    for (const query of ['テストｔｓ', 'テストｋｙ', 'テストｋｗ']) {
      assert.deepEqual(
        titles([...docs, heading('TS'), heading('KY'), heading('KW')], query),
        ['テストの保存'],
        query
      );
    }
    assert.deepEqual(titles(docs, 'ｓ'), []);
  });

  it('ひらがなの後に半角で現れる、入力の途中の子音も、検索に使わない', () => {
    const consonants = [...'bcdfghjklmnpqrstvwxyz', 'sh', 'ky', 'ts'];

    for (const consonant of consonants) {
      const docs = [heading('テストの保存'), heading(`${consonant}1`)];

      assert.deepEqual(titles(docs, `保存の${consonant}`), ['テストの保存'], consonant);
      assert.deepEqual(titles(docs, `保存 れぽー${consonant}`), ['テストの保存'], consonant);
      assert.deepEqual(titles(docs, `け${consonant}`), [], consonant);
    }
  });

  it('カタカナか漢字の後にある半角の 1 文字と、半角の英単語は、入力の途中の子音とみなさない', () => {
    const docs = ['変数の設定', 'サーバー', 'X 座標', 'JS'].map((title) => heading(title));

    for (const query of ['x', '変数x', 'テストx', 'サーバーx']) {
      assert.ok(titles(docs, query).includes('X 座標'), query);
    }
    assert.ok(titles(docs, '変数のjs').includes('JS'));
  });

  it('末尾にある 2 文字の全角の英単語は、入力の途中の子音とみなさない', () => {
    const docs = ['CI', 'ID', 'JS'].map((word) => heading(`${word} の設定`));

    for (const [query, title] of [
      ['ＣＩ', 'CI の設定'],
      ['ｃｉ', 'CI の設定'],
      ['ｊｓ', 'JS の設定'],
      ['設定 ｉｄ', 'ID の設定'],
    ]) {
      assert.equal(titles(docs, query)[0], title, query);
    }
  });

  it('空白で区切った単語は、どれかを含めば出し、多く含む項目を先に出す', () => {
    const docs = [
      heading('ベース URL'),
      heading('ナビゲーション'),
      heading('ナビゲーションステップでベース URL をオーバーライドする'),
      heading('設定ファイル'),
    ];

    const found = titles(docs, 'ナビゲーション URL');

    assert.equal(found[0], 'ナビゲーションステップでベース URL をオーバーライドする');
    assert.deepEqual(found.slice(1).sort(), ['ナビゲーション', 'ベース URL']);
  });

  it('ほかの単語が多くの項目に一致しても、表記の違う単語の項目を埋もれさせない', () => {
    const docs = [heading('Testim 概要'), heading('Testim のブラウザ設定'), heading('Testim CLI')];

    assert.equal(titles(docs, 'Testim ブラウザー')[0], 'Testim のブラウザ設定');
  });

  it('検索語と同じ題名の項目を、検索語を含む長い題名の項目より先に出す', () => {
    const docs = [
      page('共有ステップライブラリ', { keywords: ['共有ステップ', '共有', 'ステップ'] }),
      heading('共有ステップ'),
    ];

    assert.deepEqual(titles(docs, '共有ステップ'), ['共有ステップ', '共有ステップライブラリ']);
  });

  it('題名の末尾にかっこで補足が付いたページを、検索語と同じ題名の見出しより先に出す', () => {
    const docs = [
      heading('テストデータ'),
      heading('テストデータ（詳細）'),
      page('テストデータ（再利用）'),
      page('テストデータ（CSV）の管理'),
    ];

    assert.deepEqual(titles(docs, 'テストデータ').slice(0, 2), [
      'テストデータ（再利用）',
      'テストデータ',
    ]);
    assert.equal(
      titles([...docs, heading('テストデータの管理')], 'テストデータの管理')[0],
      'テストデータの管理'
    );
  });

  it('題名の末尾にかっこで補足が付いた見出しも、検索語と同じキーワードを持つページより先に出す', () => {
    const docs = [
      page('ローカルで実行', {
        description: 'テストをローカルで実行する',
        keywords: ['ローカル実行'],
      }),
      heading('ローカル実行（デバッグなし）'),
    ];

    assert.equal(titles(docs, 'ローカル実行')[0], 'ローカル実行（デバッグなし）');

    const longer = page('ローカル実行（デバッグなし）の手順', {
      description: 'ローカル実行（デバッグなし）',
      keywords: ['ローカル実行（デバッグなし）'],
    });
    assert.equal(
      titles([longer, ...docs], 'ローカル実行（デバッグなし）')[0],
      'ローカル実行（デバッグなし）'
    );
  });

  it('検索語の空白の有無が違っても、そのまま含む見出しとして扱う', () => {
    const docs = [heading('ショットのスクリーン'), heading('ログのスクリーンショットを有効にする')];

    assert.equal(titles(docs, 'スクリーン ショット')[0], 'ログのスクリーンショットを有効にする');
  });

  it('検索語の端の記号がなくても、そのまま含む見出しとして扱う', () => {
    const docs = [
      heading('テストの実行', { description: 'テストを実行' }),
      heading('ローカルでテストを実行する（Web）'),
    ];

    for (const query of ['テストを実行する。', '「テストを実行する」']) {
      assert.equal(titles(docs, query)[0], 'ローカルでテストを実行する（Web）');
    }
    assert.deepEqual(
      titles(
        [page('画面', { description: '「設定」を開く' }), heading('設定ファイル')],
        '「設定」'
      ),
      ['設定ファイル', '画面']
    );
  });

  it('検索語をそのまま説明文やキーワードに含む項目を、単語を題名に含むだけの項目より先に出す', () => {
    const docs = [
      heading('結果を見て実行する', { description: '実行と、その結果' }),
      page('通知', {
        description: 'スケジューラーの実行結果を、画面ごとに分けて順に知らせる',
      }),
      page('Slack', { keywords: ['通知', 'テストの実行結果の共有', '統合'] }),
      page('Mobile Apps', { description: 'アプリのバイナリである APK を追加する' }),
      heading('API テスト'),
    ];

    const found = titles(docs, '実行結果');
    assert.deepEqual(found.slice(0, 2).sort(), ['Slack', '通知']);
    assert.deepEqual(found.slice(2), ['結果を見て実行する']);
    assert.deepEqual(titles(docs, 'APK'), ['Mobile Apps', 'API テスト']);
  });

  it('検索語で始まる単語を、検索語が途中にある単語より先に出す', () => {
    const docs = [heading('スクロール'), heading('チームのロールを変更する')];
    const expected = ['チームのロールを変更する', 'スクロール'];

    assert.deepEqual(titles(docs, 'ロール'), expected);
    assert.deepEqual(titles(docs, 'ロールの使い方'), expected);
  });

  it('カタカナ語に続く漢字の単語は、単語の途中とみなさない', () => {
    const docs = [heading('設定ファイルの一覧'), heading('テスト設定')];

    assert.deepEqual(titles(docs, '設定'), ['テスト設定', '設定ファイルの一覧']);
  });

  it('題名に検索語を含む項目を、途中の一致でも、説明文に含むだけの項目より先に出す', () => {
    const docs = [
      page('アプリを起動', { description: 'ログインの後にアプリを起動します' }),
      heading('コンソールログ'),
      heading('ログイン'),
    ];

    assert.deepEqual(titles(docs, 'ログ'), ['ログイン', 'コンソールログ', 'アプリを起動']);
  });

  it('「方法」だけが多く一致した項目を先に出さない', () => {
    const docs = [
      page('バグ報告', { description: 'Jira と連携する方法を説明します' }),
      page('Testim と Jira の連携', { description: 'Jira のチケットを作成します' }),
      page('プロジェクト設定', { description: '設定の方法を説明します' }),
    ];

    assert.equal(titles(docs, 'Jira と連携させる方法')[0], 'Testim と Jira の連携');
    assert.deepEqual(titles(docs, '設定方法'), ['プロジェクト設定']);
    assert.deepEqual(titles(docs, '方法').sort(), ['バグ報告', 'プロジェクト設定']);
  });

  it('多くの項目にある単語より、少ない項目にある単語を含む項目を先に出す', () => {
    const docs = [
      heading('テストの記録'),
      heading('テストの編集'),
      heading('テストの実行'),
      heading('テストの共有'),
      heading('テストの削除'),
      heading('並列比較の設定'),
    ];

    assert.equal(titles(docs, 'テスト 並列')[0], '並列比較の設定');
  });

  it('多くの単語に一致した項目を、一致した単語が少ない短い項目より先に出す', () => {
    const docs = [
      heading('並列'),
      heading('スクリーンショットの比較テストを並列で実行する'),
      ...['記録', '編集', '共有', '削除', '復元'].map((name) => heading(`テストの${name}`)),
    ];

    assert.equal(titles(docs, 'テスト 並列')[0], 'スクリーンショットの比較テストを並列で実行する');
  });

  it('同じ単語に一致した項目は、すべての単語の関連度を合わせて並べる', () => {
    const docs = [
      page('検証', { description: 'テストとログイン' }),
      page('ログインの検証', { description: 'テストを始める前に状態を確かめる方法を説明します' }),
    ];

    assert.deepEqual(titles(docs, 'ログイン テスト'), ['ログインの検証', '検証']);
  });

  it('同じ単語に一致した項目は、少ない項目にある単語を題名に含む項目を先に出す', () => {
    const docs = [
      page('テストの一覧', { description: '並列で動かす手順を説明します' }),
      page('並列の一覧', { description: 'テストを動かす手順を説明します' }),
      ...['記録', '編集', '共有', '削除'].map((name) => heading(`テストの${name}`)),
    ];

    assert.equal(titles(docs, 'テスト 並列')[0], '並列の一覧');
  });

  it('似たキーワードを多く持つだけのページを先に出さない', () => {
    const docs = [
      page('GitHub 統合', {
        keywords: ['ブランチの作成', 'ブランチの削除', 'ブランチの保護', 'ブランチの比較'],
      }),
      heading('ブランチとマージの操作'),
    ];

    assert.equal(titles(docs, 'ブランチ 確認')[0], 'ブランチとマージの操作');
  });

  it('単語を題名に含む項目を、説明文に含むだけの項目より先に出す', () => {
    const docs = [
      page('通知', { description: '保存とテスト' }),
      heading('保存されなかったテスト'),
      page('Slack', { description: 'CI, Jira' }),
      heading('Connect CI to Jira'),
      page('Grid', { description: 'Run your tests in parallel on many remote browsers' }),
    ];

    assert.deepEqual(titles(docs, 'テストを保存'), ['保存されなかったテスト', '通知']);
    assert.deepEqual(titles(docs, 'Jira CI'), ['Connect CI to Jira', 'Slack']);
  });

  it('単語が題名にある項目を、キーワードだけにある題名の短い項目より先に出す', () => {
    const docs = [
      page('メール検証', { keywords: ['ログイン', 'メール', '検証'] }),
      page('ログイン処理のベストプラクティス', { keywords: ['ログイン'] }),
    ];

    assert.deepEqual(titles(docs, 'ログイン'), ['ログイン処理のベストプラクティス', 'メール検証']);
  });

  it('見出しの前後に単語を足して検索しても、その見出しを先に出す', () => {
    const description =
      'Testim でのテストの記録、CLI の使い方、ブラウザの設定と、その方法を説明します';
    const pages = [
      ...headingsWith('Testim'),
      ...['Web', 'モバイル', 'API'].map((name) => page(`${name} の概要`, { description })),
    ];
    const cases = [
      ['Testim テストを記録する', 'テストを記録する'],
      ['Testim でテストを記録する方法', 'テストを記録する'],
      ['テストを記録する Testim', 'テストを記録する'],
      ['testim cliの使い方', 'CLI の使い方'],
      ['Testim ブラウザーの設定', 'ブラウザの設定'],
      ['Testim テストを記録する', 'ステップ 4: テストを記録する'],
      ['Testim エクスポートパラメーター', 'エクスポートパラメーター（JavaScript）'],
    ];

    for (const [query, title] of cases) {
      assert.equal(titles([...pages, heading(title)], query)[0], title, query);
    }
  });

  it('検索語の単語をすべて題名に含む項目を、題名が検索語の一部と同じだけの項目より先に出す', () => {
    const docs = [
      heading('テストの実行', { description: '並列と CLI' }),
      heading('CLI で実行するテストを、並列で動かす'),
    ];

    assert.equal(titles(docs, '並列 CLI テストの実行')[0], 'CLI で実行するテストを、並列で動かす');
    assert.equal(titles(docs, '並列 cli テストの実行')[0], 'CLI で実行するテストを、並列で動かす');
    assert.deepEqual(
      titles(
        [
          ...headingsWith('フィルタリング'),
          heading('コンソールログ'),
          heading('失敗したテストのコンソールログを、条件を指定してフィルタリングする'),
        ],
        'コンソールログ フィルタリング'
      ).slice(0, 2),
      ['失敗したテストのコンソールログを、条件を指定してフィルタリングする', 'コンソールログ']
    );
  });

  it('検索語の単語をすべて題名に含む項目を、検索語のまとまりだけを題名に含む項目より先に出す', () => {
    const docs = [
      ...headingsWith('パラメーター'),
      heading('カスタムで使う検証のステップとパラメーターの一覧と、その詳しい説明'),
      heading('カスタムステップの一覧'),
    ];

    assert.deepEqual(titles(docs, 'カスタムステップ パラメーター').slice(0, 2), [
      'カスタムで使う検証のステップとパラメーターの一覧と、その詳しい説明',
      'カスタムステップの一覧',
    ]);
  });

  it('1 語だけの題名は、検索語に含まれていても先に出さない', () => {
    const docs = [heading('テスト'), page('結果', { description: 'テストの共有' })];

    assert.equal(titles(docs, 'テストの共有')[0], '結果');
    assert.equal(titles(docs, 'Testim テスト 共有')[0], '結果');
  });

  it('多くの項目にある単語をいくつも含む項目より、少ない項目にある単語を含む項目を先に出す', () => {
    const docs = [
      ...['記録', '編集', '共有', '削除', '復元', '比較'].map((name) =>
        heading(`Testim でテストを${name}する`)
      ),
      heading('スケジューラーの設定'),
    ];

    assert.equal(titles(docs, 'Testim テスト スケジューラー')[0], 'スケジューラーの設定');
  });

  it('一般的な語だけを含む項目が多くても、もう一方の語を題名に含むページを先に出す', () => {
    const names = ['Jira', 'Slack', 'GitHub', 'TestRail', 'Xray'];
    const docs = [
      ...names.map((name) => page(name, { description: `${name} との連携を説明します` })),
      page('REST API', { description: 'キーを作成して、結果を取得します' }),
      ...names.map((name) => page(`${name} の設定`, { description: 'API のキーを使います' })),
    ];

    assert.equal(titles(docs, 'API 連携')[0], 'REST API');
    assert.equal(titles(docs, 'API と連携する方法')[0], 'REST API');
  });

  it('空白で区切った検索語の 2 語以上のまとまりを含む見出しを、説明文だけに含む項目より先に出す', () => {
    const cases = [
      ['Testim カスタムステップ', 'カスタムステップ（JavaScript）'],
      ['Testim のカスタムステップ', 'カスタムステップ（JavaScript）'],
      ['Testim webテスト', 'Web テスト（入門）'],
    ];

    for (const [query, title] of cases) {
      const description = 'カスタムステップと Web テストを Testim で使います';
      const docs = [
        ...headingsWith('Testim'),
        heading('Testim ステップ', { description }),
        heading(title),
      ];

      assert.equal(titles(docs, query)[0], title, query);
    }
  });

  it('空白や英単語を含む題名に「Testim」を足して検索しても、その題名を先に出す', () => {
    for (const title of [
      'CLI のインストール',
      'モバイル Web テスト',
      'スケジューラー - Web',
      'Element text 条件の設定',
    ]) {
      const query = `Testim ${title}`;
      const docs = [
        ...headingsWith('Testim', 40),
        page('Bamboo 統合', { description: `${query}と実行の手順です` }),
        heading(`Testim UI で${title}を行うための画面を開き、手順を確かめる`),
        heading(`${title}と、そのほかの使い方`),
        heading(title),
      ];

      assert.equal(
        titles(docs, query)[0],
        `Testim UI で${title}を行うための画面を開き、手順を確かめる`
      );
      assert.equal(titles(docs, query)[1], title, query);
    }
  });

  it('見出しの名前とみなすまとまりが 2 つあれば、どちらかを含む見出しを先に出す', () => {
    const words = ['ステップ', 'カスタム', 'テスト', '結果'];
    const docs = [
      ...words.flatMap((word) => headingsWith(word, 10)),
      heading('ステップとテスト', { description: 'カスタムの結果' }),
      heading('JavaScript で作るカスタムステップの一覧と詳細'),
      heading('スイートで実行したテスト結果の一覧と詳細'),
    ];

    assert.deepEqual(titles(docs, 'カスタムステップ テスト結果').slice(0, 2).sort(), [
      'JavaScript で作るカスタムステップの一覧と詳細',
      'スイートで実行したテスト結果の一覧と詳細',
    ]);
  });

  it('検索語の中の名前と、大文字と小文字、空白、記号、長音だけが違う題名を、名前を含む長い題名より先に出す', () => {
    for (const [query, title] of [
      ['Testim cli 設定', 'CLI 設定'],
      ['Testim CLI 設定', 'CLI-設定'],
      ['Testim フォルダ 設定', 'フォルダー設定'],
      ['Testim 方法 CLI 設定', '方法 CLI 設定'],
    ]) {
      const docs = [
        ...headingsWith('Testim'),
        page(`${title}の例`, { description: `${query} の説明`.replace('Testim ', 'Testim の ') }),
        heading(title),
      ];
      assert.equal(titles(docs, query)[0], title, query);
    }
  });

  it('ほかの単語が名前の先頭の単語の一部と同じでも、名前を含む題名を先に出す', () => {
    const docs = [
      ...headingsWith('Test'),
      page('qTest', { description: 'Test の設定' }),
      heading('qTest 設定の例を一覧で見る'),
    ];

    assert.equal(titles(docs, 'Test qTest 設定')[0], 'qTest 設定の例を一覧で見る');
  });

  it('長い名前がどこかにあっても、短い名前を含む題名を先に出す', () => {
    const docs = [
      ...headingsWith('Testim'),
      ...headingsWith('一覧'),
      heading('設定'),
      heading('CLI 設定の例'),
      page('環境変数', { description: 'Testim の CLI 設定 一覧' }),
      page('Testim 一覧の設定'),
    ];

    assert.equal(titles(docs, 'Testim CLI 設定 一覧')[0], 'CLI 設定の例');
  });

  it('ほかの単語が 3 倍以上の項目にあるまとまりだけを、見出しの名前として先に出す', () => {
    const description = 'カスタムステップは、カスタムのステップです';
    const docsWith = (testimCount) => [
      heading('Testim', { description }),
      ...headingsWith('Testim', testimCount - 1),
      heading('JavaScript で作るカスタムステップの一覧と詳細'),
    ];

    assert.equal(
      titles(docsWith(6), 'Testim カスタムステップ')[0],
      'JavaScript で作るカスタムステップの一覧と詳細'
    );
    assert.equal(titles(docsWith(5), 'Testim カスタムステップ')[0], 'Testim');
  });

  it('多くの題名にあるまとまりより、少ない項目にある単語を題名に含むページを先に出す', () => {
    const docs = [
      ...Array.from({ length: 30 }, (_, index) => heading(`テストを実行する手順 ${index + 1}`)),
      page('Jenkins 統合', { description: 'ビルドと連携します' }),
    ];

    for (const query of [
      'Jenkins テストを実行する',
      'Jenkins でテストを実行する',
      'テスト実行 Jenkins',
    ]) {
      assert.equal(titles(docs, query)[0], 'Jenkins 統合', query);
    }
  });

  it('続けて含む 2 語の分を、重ねて数えすぎない', () => {
    // 「モバイルテスト」「モバイル」「テスト」「ジオロケーション」を含む見出しの数。
    const cases = [
      ['ジオロケーション モバイルテスト', 10, 20, 5, 5],
      ['モバイルテスト ジオロケーション', 30, 20, 5, 20],
      ['モバイルテスト ジオロケーション', 5, 2, 5, 2],
      ['ジオロケーション モバイルテスト', 2, 20, 2, 2],
    ];

    for (const [query, ...counts] of cases) {
      const words = ['モバイルテスト', 'モバイル', 'テスト', 'ジオロケーション'];
      const docs = [
        ...words.flatMap((word, index) => headingsWith(word, counts[index])),
        heading('ジオロケーションの設定'),
      ];

      assert.equal(titles(docs, query)[0], 'ジオロケーションの設定', `${query} ${counts}`);
    }
  });

  it('カタカナの複合語とほかの単語を組み合わせても、語の一部だけが同じ項目は出さない', () => {
    const docs = [heading('サーバーの設定'), heading('パラメーターの定義')];

    assert.deepEqual(titles(docs, 'サーバーレス 設定'), ['サーバーの設定']);
  });

  it('隣り合う 2 語を続けて含む項目を、離れた場所に含む項目より先に出す', () => {
    const docs = [
      heading('保存先とテストの一覧'),
      heading('編集したテストを保存した後の操作'),
      page('Testim', { description: '編集と保存' }),
    ];

    assert.equal(titles(docs, 'テストを保存する手順')[0], '編集したテストを保存した後の操作');
    assert.equal(
      titles(
        [
          ...headingsWith('Web'),
          ...headingsWith('テスト'),
          heading('テストと Web の一覧', { description: 'テストの手順と Web' }),
          heading('Web テストの一覧', { description: '手順です' }),
        ],
        'web テスト 手順'
      )[0],
      'Web テストの一覧'
    );
    assert.equal(
      titles(
        [
          ...headingsWith('テスト'),
          ...headingsWith('編集'),
          heading('編集するテスト'),
          heading('テストの編集画面'),
        ],
        'テスト結果とテストの編集'
      )[0],
      'テストの編集画面'
    );
  });

  it('カタカナ語の後の英単語は、大文字と小文字のどちらで検索しても同じ順に並べる', () => {
    const docs = [
      heading('ローカル Web テストを実行する'),
      heading('Web の設定'),
      ...headingsWith('Web', 20),
      ...headingsWith('ローカル', 20),
    ];

    assert.equal(titles(docs, 'ローカル Web 設定')[0], 'ローカル Web テストを実行する');
    assert.deepEqual(titles(docs, 'ローカル web 設定'), titles(docs, 'ローカル Web 設定'));
  });

  it('珍しい単語だけの短い題名より、多くの単語に一致した項目を先に出す', () => {
    const description = '並列で動かします';
    const docs = [
      ...['記録', '編集', '共有', '削除'].map((name) => heading(`テストの${name}`)),
      ...['設定', '更新'].map((name) => heading(`CLI の${name}`)),
      page('並列', { description }),
      page('CLI の使用', { description }),
    ];

    assert.equal(titles(docs, 'CLI テスト 並列')[0], 'CLI の使用');
  });

  it('一致した単語の数が同じなら、少ない項目にある単語に一致した項目を先に出す', () => {
    const docs = [
      ...['A', 'B', 'C', 'D'].map((name) => heading(`Grid ${name}`)),
      page('並列', { description: 'Grid の API です' }),
      page('並列の設定', { description: '並列で実行します' }),
    ];

    assert.equal(titles(docs, 'Grid 並列 実行')[0], '並列の設定');
  });

  it('ひらがなだけの語でも、題名かキーワードと同じなら探す', () => {
    const tutorial = page('Web テスト入門', { keywords: ['はじめに'] });

    assert.deepEqual(titles([heading('Testim'), heading('まとめ')], 'テスト まとめ'), ['まとめ']);
    assert.deepEqual(titles([heading('Testim'), tutorial], 'モバイル はじめに'), [
      'Web テスト入門',
    ]);
    assert.deepEqual(titles([heading('Testim'), heading('CLI について')], 'Testim について'), [
      'Testim',
    ]);
  });

  it('カタカナの複合語は、短い断片を除いた語でも見つかる', () => {
    const docs = [
      heading('ショートカットの追加'),
      heading('ショートカットキー'),
      heading('キーの追加'),
    ];

    for (const segmenter of [undefined, NO_SEGMENTER]) {
      assert.deepEqual(titles(docs, 'ショートカットキー', { segmenter }), [
        'ショートカットキー',
        'ショートカットの追加',
      ]);
    }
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

  it('検索語と同じキーワードを持つページを、説明文に含む項目より先に出す', () => {
    const docs = [
      page('ビジュアル検証', { description: '並列実行', keywords: ['並列実行の検証'] }),
      page('複数ブラウザ', { keywords: ['ブラウザ', 'テスト', '並列実行', '設定'] }),
    ];

    assert.deepEqual(titles(docs, '並列実行'), ['複数ブラウザ', 'ビジュアル検証']);
  });

  it('入力の途中でも、入力した文字を含む見出しを短い順に出す', () => {
    const docs = [
      page('ログイン処理のベストプラクティス'),
      heading('結果ラベルを追加する'),
      page('ラベル'),
    ];

    assert.deepEqual(titles(docs, 'ラベ'), ['ラベル', '結果ラベルを追加する']);
  });

  it('1 文字違いの別の単語には一致させない', () => {
    const docs = [heading('テストの記録'), heading('テキストの検証'), heading('ステップの追加')];

    assert.deepEqual(titles(docs, 'テスト'), ['テストの記録']);
    assert.deepEqual(titles(docs, 'テキスト'), ['テキストの検証']);
  });

  it('長いカタカナ語は、どこにもなければ 1 文字違いの単語で見つかる', () => {
    const docs = [
      heading('ファイルのアップロード'),
      heading('複数ウィンドウでの記録'),
      heading('非表示パラメーターの一覧'),
    ];

    for (const [query, title] of [
      ['アプロード', 'ファイルのアップロード'],
      ['ウインドウ', '複数ウィンドウでの記録'],
      ['パラメーダー', '非表示パラメーターの一覧'],
    ]) {
      assert.deepEqual(titles(docs, query), [title], query);
    }
  });

  it('短いカタカナ語や漢字の語は、どこにもなければ、空白か記号で区切られた 1 文字違いの語で見つかる', () => {
    const docs = [
      heading('テストの停止、デバッグ'),
      heading('ステップの追加'),
      page('レポート'),
      page('自動改善'),
    ];

    for (const [query, title] of [
      ['デバック', 'テストの停止、デバッグ'],
      ['リポート', 'レポート'],
      ['自動改修', '自動改善'],
    ]) {
      assert.deepEqual(titles(docs, query), [title], query);
    }
    assert.deepEqual(titles(docs, 'スキップ'), []);
  });

  it('どこにもないカタカナ語は、長音か「ッ」だけが違う単語で見つかる', () => {
    const docs = [heading('レポートの共有'), heading('ポート番号'), heading('ホストの設定')];

    for (const query of ['レポト', 'レーポト', 'レポトの共有']) {
      assert.equal(titles(docs, query)[0], 'レポートの共有', query);
    }
    assert.deepEqual(titles(docs, 'レポト'), ['レポートの共有']);
    assert.deepEqual(titles([heading('メッセージの抽出')], 'メセージ'), ['メッセージの抽出']);
    assert.deepEqual(titles([heading('ユーザーの追加')], 'ユザー'), ['ユーザーの追加']);
    assert.deepEqual(titles([heading('バッグ')], 'バグ'), []);
    assert.deepEqual(titles(docs, 'コスト'), []);
    for (const text of [{ description: '画面をスクロールする' }, { keywords: ['スクロール'] }]) {
      assert.deepEqual(titles([...docs, page('画面の操作', text)], 'スクロル'), ['画面の操作']);
    }
  });

  it('語末の長音の有無は区別しない', () => {
    const docs = [heading('ブラウザの設定'), heading('フォルダーの追加'), heading('Testim 概要')];

    assert.deepEqual(titles(docs, 'ブラウザー'), ['ブラウザの設定']);
    assert.deepEqual(titles(docs, 'フォルダ'), ['フォルダーの追加']);
    assert.deepEqual(
      titles([...docs, heading('ブラウザーを閉じる')], 'ブラウザー').sort(),
      ['ブラウザの設定', 'ブラウザーを閉じる'].sort()
    );
    assert.deepEqual(titles(docs, 'ブラウザー Testim').sort(), ['Testim 概要', 'ブラウザの設定']);
  });

  it('助詞の前でも、語末の長音の有無は区別しない', () => {
    const docs = [heading('テキストとパラメーター'), heading('パラメーターでテキストを設定する')];

    for (const query of ['パラメータでテ', 'パラメーターでテ']) {
      assert.equal(titles(docs, query)[0], 'パラメーターでテキストを設定する');
    }
    assert.equal(titles([heading('ユーザの追加と削除')], 'ユーザーの追加').length, 1);
  });

  it('短い語と、単語の途中の長音は区別する', () => {
    const docs = [heading('ビュッフェ'), heading('ユーザの一覧')];

    assert.deepEqual(titles(docs, 'ビュー'), []);
    assert.deepEqual(titles([heading('カードの追加')], 'カド'), []);
    assert.deepEqual(titles(docs, 'ユーザー'), ['ユーザの一覧']);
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
    assert.deepEqual(titles([heading('Playwright')], 'Playwirght'), ['Playwright']);
  });

  it('つづりの近い別の単語より、入力したとおりの単語を含む項目を先に出す', () => {
    const docs = [
      heading('Use AI for Testim'),
      heading('AI in Testim'),
      heading('API テスト', { keywords: ['API', 'HTTP'] }),
    ];

    assert.equal(titles(docs, 'API test')[0], 'API テスト');
  });

  it('どこにもない単語は、つづりの近い単語を、一致した単語に入れる', () => {
    const docs = [
      heading('Testim'),
      page('CLI のインストール', { description: 'testim connect でログインします' }),
    ];

    assert.deepEqual(titles(docs, 'testim conect'), ['CLI のインストール', 'Testim']);
  });

  it('日本語と組み合わせた検索では、入力したとおりの単語を多く含む項目を先に出す', () => {
    const withDescription = (description) =>
      page('概要', {
        description: `${description}。${'ほかの 機能 も 含めて 紹介します。'.repeat(10)}`,
      });
    const cases = [
      ['API でテストを作成', 'AI テストの作成', 'API のテストを一覧から作成する手順を説明します'],
      ['tab を設定', 'Tag の設定', 'Table の表示を一覧から設定する手順を説明します'],
      ['Testim test を設定', 'Testim の設定', 'Testim で Test の表示を設定する手順を説明します'],
      ['grid parallel を設定', 'Grid の設定', 'Grid で Parallel の数を設定する手順を説明します'],
      [
        'Testim Web test を設定',
        'Web, Webhook',
        'Testim と Web の Test の数を設定する手順を説明します',
      ],
      ['test を記録', 'Test, Tests, Testim', 'Test の表示を一覧から記録する手順を説明します'],
    ];

    for (const [query, title, description] of cases) {
      assert.deepEqual(titles([heading(title), withDescription(description)], query), [
        '概要',
        title,
      ]);
    }
  });

  it('日本語と組み合わせた検索では、どこかにある単語の、つづりの近い単語だけを含む項目を出さない', () => {
    const docs = [heading('Grid の IP'), heading('テスト用 IPA')];

    assert.deepEqual(titles(docs, 'IPA の準備'), ['テスト用 IPA']);
  });

  it('日本語と組み合わせても、どこにもない単語は、つづりの近い単語で見つかる', () => {
    const docs = [heading('Testim の使い方'), page('Testim', { description: 'connect の使い方' })];

    assert.equal(titles(docs, 'testim conect の使い方')[0], 'Testim');
    assert.equal(titles([...docs, heading('Slack の設定')], 'slak の使い方')[0], 'Slack の設定');
  });

  it('日本語と組み合わせても、5 文字以上の英単語は、どこかにあっても、つづりの近い単語で見つかる', () => {
    const docs = [
      ...headingsWith('ステップ'),
      heading('API Action ステップの追加'),
      page('検証', { description: 'Custom actions の一覧' }),
    ];

    assert.equal(titles(docs, 'actions ステップ')[0], 'API Action ステップの追加');
    for (const [query, title] of [
      ['steps の条件', 'Never run step'],
      ['rest の条件', 'REST API'],
    ]) {
      const names = ['失敗した Steps', 'Never run step', 'REST API', 'Test Data'];
      assert.ok(
        titles(
          names.map((name) => heading(name)),
          query
        ).includes(title),
        query
      );
      assert.ok(
        !titles(
          names.map((name) => heading(name)),
          query
        ).includes('Test Data'),
        query
      );
    }
  });

  it('一致する単語がどこにもなければ、助詞が付いたまとまりで探す', () => {
    const docs = [
      heading('Smart Locators の設定'),
      heading('Testim Labs について'),
      heading('テストについて学ぶ'),
    ];
    const labsDocs = [...docs, heading('CLI について')];

    assert.deepEqual(titles(docs, 'TestimLabs について'), ['Testim Labs について']);
    for (const query of ['Labs について', 'Labz について']) {
      assert.deepEqual(titles(labsDocs, query), ['Testim Labs について'], query);
    }
    assert.deepEqual(titles(docs, 'TestimLabs の'), []);
  });

  it('2 つの検索語が同じ単語に一致した項目は、珍しいほうの検索語に一致したとみなす', () => {
    const cases = [
      ['Test の設定', 'Testim で使います'],
      ['設定の変更', 'Testim の Test を設定します'],
      ['設定 Test 一覧', 'Test の手順です'],
    ];

    for (const [title, description] of cases) {
      const docs = [
        ...headingsWith('Test'),
        ...headingsWith('Testim', 5),
        ...headingsWith('設定', 20),
        heading(title, { description }),
        heading('Testim の設定', { description: 'Testim で使います' }),
      ];

      assert.equal(titles(docs, 'Testim test 設定')[0], 'Testim の設定', title);
    }
  });

  it('一致しなかった英単語の珍しさは加えない', () => {
    const docs = [
      ...headingsWith('Test', 10),
      ...headingsWith('Testim', 10),
      ...headingsWith('設定', 10),
      heading('設定 Test', { description: 'Test の手順です' }),
      heading('Testim の設定'),
    ];

    assert.equal(titles(docs, 'Testim test 設定')[0], 'Testim の設定');
  });

  it('日本語と組み合わせた検索でも、少ない項目にある英単語を含む項目を先に出す', () => {
    const docs = [
      ...['A', 'B', 'C'].map((name) => heading(`Testim の機能 ${name}`)),
      heading('Testim の統合'),
      heading('qTest'),
    ];

    assert.equal(titles(docs, 'Testim qTest 統合')[0], 'qTest');
  });

  it('入力の途中の単語も、一致した単語に入れる', () => {
    const docs = [
      heading('Grid'),
      page('テストの並列実行', { description: 'Selenium Grid で Parallels を使います' }),
      heading('Parallel'),
    ];

    for (const query of ['grid paral', 'grid parallel']) {
      assert.equal(titles(docs, query)[0], 'テストの並列実行');
    }
  });

  it('検索語が日本語とつながった題名より、単語として含む題名を先に出す', () => {
    const docs = [heading('labIdオプション'), heading('Sealights labId')];

    assert.deepEqual(titles(docs, 'labid'), ['Sealights labId', 'labIdオプション']);
  });

  it('少ない項目にある単語を、日本語の検索ほど優先しない', () => {
    const description = 'Run your tests in parallel';
    const docs = [
      ...['1', '2', '3', '4'].map((name) => heading(`Test ${name}`)),
      page('Test Grid', { description }),
      page('Parallel', { description: 'Run tests on a remote grid with many browsers' }),
      page('Run tests', { description }),
    ];

    assert.equal(titles(docs, 'run tests grid')[0], 'Run tests');
  });

  it('検索語の一部を続けて含む題名や、すべての単語を含む題名を、日本語の検索ほど優先しない', () => {
    const fromCli = { description: 'Run tests from the CLI' };

    assert.equal(
      titles(
        [
          heading('Run tests', fromCli),
          heading('Tests in the CLI', { description: 'Tests run in parallel' }),
          heading('Run in parallel', fromCli),
        ],
        'CLI run tests'
      )[0],
      'Tests in the CLI'
    );
    assert.equal(
      titles([heading('CLI tests to run'), heading('Run tests', fromCli)], 'run CLI tests')[0],
      'Run tests'
    );
  });

  it('同じ単語を含む題名は、短い題名を先に出す', () => {
    const docs = [
      heading('Web の設定 一覧 表示'),
      heading('要素の表示を待つ（Web）'),
      heading('Web プラン'),
    ];

    assert.deepEqual(titles(docs, 'Web Plans'), [
      'Web プラン',
      '要素の表示を待つ（Web）',
      'Web の設定 一覧 表示',
    ]);
  });

  it('検索語と同じ題名の見出しより、題名、説明文、キーワードで一致するページを先に出す', () => {
    const docs = [
      heading('FAQ'),
      page('よくある質問（FAQ）', { description: 'Testim の FAQ', keywords: ['FAQ'] }),
    ];

    assert.deepEqual(titles(docs, 'FAQ'), ['よくある質問（FAQ）', 'FAQ']);
  });

  it('検索語を題名に含む項目を、説明文に含むだけの項目より先に出す', () => {
    const rest = page('REST', { description: 'API' });

    for (const title of [
      'アプリケーション管理用の API の概要',
      'アプリケーション管理用の API の概要',
    ]) {
      assert.deepEqual(titles([rest, heading(title)], 'api'), [title, 'REST']);
    }
  });

  it('記号を含む検索語でも見つかる', () => {
    assert.deepEqual(titles([heading('C++ の設定'), heading('CLI')], 'C++'), ['C++ の設定']);
  });

  it('記号だけの検索語では何も出さない', () => {
    assert.deepEqual(titles(docs, '--'), []);
  });

  it('単語の途中には一致させない', () => {
    assert.deepEqual(titles([heading('latest version'), heading('test')], 'test'), ['test']);
    assert.deepEqual(
      titles([heading('Viewport settings'), heading('Settings of port')], 'port settings'),
      ['Settings of port', 'Viewport settings']
    );
  });
});

describe('空白と記号で区切った語の一致', () => {
  /** 「へようこそ」はひらがなだけなので単語とはみなされず、並べ方の規則では「Testim」だけの長い題名として後になる。 */
  const docs = [
    ...headingsWith('Testim', 10),
    ...['Salesforce', 'モバイルテスト', 'グリッドとブラウザ'].map((name) =>
      heading(`Testim for ${name}${name === 'Salesforce' ? ' ' : 'の世界 '}へようこそ`)
    ),
  ];
  const positions = (docs, query, options) =>
    titles(docs, query, options).flatMap((title, index) =>
      title.endsWith('へようこそ') ? [index + 1] : []
    );

  it('区切った語が一致する順の n 番目の項目を、遅くとも 3n - 1 番目に出す', () => {
    assert.deepEqual(positions(docs, 'Testim へようこそ'), [2, 5, 8]);
  });

  it('選んだカテゴリの項目だけで順番を数える', () => {
    const otherDocs = Array.from({ length: 5 }, (_, index) =>
      heading(`Testim ${index} へようこそ`, { category: '設定' })
    );

    assert.deepEqual(
      positions([...otherDocs, ...docs], 'Testim へようこそ', { category: 'ガイド' }),
      [2, 5, 8]
    );
  });

  it('空白で区切った助詞も、混ぜる順番を決めるときに使う', () => {
    const target = 'Mobile と Testim の 比較';
    const docs = [
      ...['設定', '確認', '一覧', '更新'].map((word) => heading(`Testim Mobile ${word}`)),
      heading(target),
    ];

    assert.equal(titles(docs, 'Testim Mobile').indexOf(target), 4);
    assert.equal(titles(docs, 'Testim Mobile の').indexOf(target), 1);
  });

  it('日本語の検索語に含まれる英単語も、混ぜる順番を決めるときに使う', () => {
    const docs = [...headingsWith('ローカルテストを CLI で実行', 12), heading('CLI の管理')];

    assert.equal(titles(docs, 'CLI テスト').indexOf('CLI の管理'), 1);
  });

  it('先頭の項目は変えない', () => {
    const [first] = titles(docs, 'Testim へようこそ');
    assert.match(first, /^Testim の項目/);
  });

  it('検索語の単語を 1 つも含まない項目は混ぜない', () => {
    const docs = [heading('Appium への移行'), heading('editor からの実行')];

    assert.deepEqual(titles(docs, 'Notion からの移行'), ['Appium への移行']);
  });
});

describe('単語の一致だけでは漏れる項目', () => {
  it('打ち間違えた語が別の単語の一部と同じでも、つづりの近い語で見つかる', () => {
    const docs = [heading('テストリトライの設定'), heading('テストリスト'), heading('要素の検証')];

    assert.deepEqual(titles(docs, 'テストリト'), ['テストリトライの設定', 'テストリスト']);
  });

  it('項目にある単語では、つづりが近いだけの項目を出さない', () => {
    const docs = ['リストの表示', 'ホスト', 'テストの停止'].map((title) => heading(title));

    assert.deepEqual(titles(docs, 'リスト'), ['リストの表示']);
    assert.deepEqual(titles(docs, 'リスト メモ'), ['リストの表示']);
    assert.deepEqual(titles([heading('ログの有効化'), heading('無効化')], '有効化'), [
      'ログの有効化',
    ]);
  });

  it('打ち間違えた語につづりが近いだけの項目を、検索語の単語を含む項目より先に出さない', () => {
    const docs = [...headingsWith('自動テストリトライ', 5), heading('テストリスト')];
    const results = titles(docs, 'テストリト メモ');

    assert.match(results[0], /^自動テストリトライ/);
    assert.ok(results.includes('テストリスト'));
  });

  it('どこにもない短い単語につづりが近いだけの項目を、検索語の単語を含む項目より先に出さない', () => {
    const docs = [
      ...['テスト結果の確認', 'テストの依存関係', 'テストの一覧', 'テストの停止'],
      'Salesforce フロー',
    ].map((title) => heading(title));
    const results = titles(docs, 'スロー テスト');

    assert.match(results[0], /^テスト/);
    assert.ok(results.includes('Salesforce フロー'));
    for (const query of ['スロー', 'スローとは']) {
      assert.deepEqual(titles(docs, query), ['Salesforce フロー'], query);
    }
    assert.ok(titles(docs, 'テストのスロー').includes('Salesforce フロー'));
  });

  it('検索語の単語と、つづりの近い単語の両方を含む項目を先に出す', () => {
    const docs = ['テスト結果', 'テストの一覧', 'テスト デバッグ の停止', 'デバッグ 概要'].map(
      (title) => heading(title)
    );
    const results = titles(docs, 'テストのデバック');

    assert.equal(results[0], 'テスト デバッグ の停止');
    assert.equal(results.at(-1), 'デバッグ 概要');
  });

  it('途中で切れた説明文に残ったカタカナ 1 文字を、単語とみなさない', () => {
    const docs = [
      heading('ダッシュボード', { description: '情報を表示するプ' }),
      heading('プルリクエスト'),
      heading('レビュー'),
      heading('モード'),
    ];

    assert.deepEqual(titles(docs, 'プレビュー'), ['レビュー']);
    assert.deepEqual(titles(docs, 'プレビューモード'), ['モード']);
  });

  it('「はじめ方」のように内容を表す単語がないまとまりは、「方」ではなく、つづりの近い語で探す', () => {
    const docs = [heading('検索の使い方'), heading('はじめに'), heading('ガイドの一覧')];

    assert.deepEqual(titles(docs, 'はじめ方'), ['はじめに']);
    assert.deepEqual(titles(docs, 'はじめ方 ガイド'), ['ガイドの一覧', 'はじめに']);
  });

  it('ひらがなだけのまとまりや、助詞で始まるまとまりにだけ近い項目は出さない', () => {
    const docs = [heading('Testim の設定'), heading('CLI について'), heading('editor からの実行')];

    assert.deepEqual(titles(docs, 'Testim について'), ['Testim の設定']);
    assert.deepEqual(titles(docs, 'Testim からの移行'), ['Testim の設定']);
    assert.deepEqual(titles([...docs, heading('まとめ')], 'Testim まとめて'), ['Testim の設定']);
    assert.deepEqual(
      titles([heading('値の抽出'), heading('Testim から GitHub を開く')], '列から 値を抽出'),
      ['値の抽出']
    );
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

  it('選んだカテゴリにないカタカナ語がほかのカテゴリにあれば、似た単語を出さない', () => {
    const docs = [
      heading('アカウント', { category: 'ガイド' }),
      heading('カウントの検証', { category: '設定' }),
    ];

    assert.deepEqual(titles(docs, 'アカウント', { category: '設定' }), []);
    assert.deepEqual(titles(docs, 'アカウンド', { category: '設定' }), []);
  });

  it('選んだカテゴリにない単語がほかのカテゴリにあれば、助詞が付いたまとまりで探さない', () => {
    const docs = [
      heading('Appium への移行', { category: 'ガイド' }),
      heading('editor からの実行', { category: '設定' }),
    ];

    assert.deepEqual(titles(docs, 'Notion からの移行', { category: '設定' }), []);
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
    assert.deepEqual(titles(docs, '使い方 学ぶ', { segmenter: NO_SEGMENTER }), [
      'Testim の使い方を学ぶ',
    ]);
    assert.deepEqual(titles(docs, 'REST API', { segmenter: NO_SEGMENTER }), [
      'Testim REST API',
      'REST client',
    ]);
  });

  it('続けて書いた漢字の複合語は、そのまま含む項目があっても、間に助詞が入った項目で見つかる', () => {
    const docs = [
      page('テスト内検索', { description: '検索制限を説明します' }),
      heading('検索の制限'),
      heading('競合を検出して解決する'),
    ];

    for (const segmenter of [undefined, NO_SEGMENTER]) {
      assert.deepEqual(titles(docs, '検索制限', { segmenter }).sort(), [
        'テスト内検索',
        '検索の制限',
      ]);
      assert.deepEqual(titles(docs, '競合解決', { segmenter }), ['競合を検出して解決する']);
    }
  });

  it('分けられない複合語は、そのまま含む項目を出す', () => {
    const docs = [heading('テストデータファイルの管理'), heading('テストのファイル')];

    assert.deepEqual(titles(docs, 'テストデータファイル', { segmenter: NO_SEGMENTER }), [
      'テストデータファイルの管理',
    ]);
  });

  it('文で検索しても、助詞の違いを無視して見つかる', () => {
    assert.deepEqual(
      titles([heading('テストデータファイルの管理'), heading('設定')], 'ファイルを管理', {
        segmenter: NO_SEGMENTER,
      }),
      ['テストデータファイルの管理']
    );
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

  it('隣り合う 2 語が続けて一致しても、間の助詞は強調しない', () => {
    assert.equal(highlight('テストを保存しました', 'テストを保存する'), '[テスト]を[保存]しました');
  });

  it('長音で区切られた単語も、長音まで強調する', () => {
    assert.equal(
      highlight('フィルタービューの保存', 'フィルタービューを保存'),
      '[フィルタービュー]の[保存]'
    );
    assert.equal(highlight('パラメーターのみ', 'パラメータのみ'), '[パラメーターのみ]');
    assert.equal(
      highlight('ブラウザでテストを実行', 'ブラウザーでテスト'),
      '[ブラウザでテスト]を実行'
    );
  });

  it('検索語をそのまま含む箇所は、助詞も含めて 1 つにまとめる', () => {
    assert.equal(
      highlight('編集したテストを保存する', 'テストを保存'),
      '編集した[テストを保存]する'
    );
  });

  it('検索語が何か所にあっても、すべて強調する', () => {
    assert.equal(
      highlight('バグレポートをバグトラッカーに接続する', 'バグ'),
      '[バグ]レポートを[バグ]トラッカーに接続する'
    );
  });

  it('空白で区切った検索語は、語ごとにそのまま含む箇所を強調する', () => {
    assert.equal(highlight('Web テストの記録方法', 'Web 記録方法'), '[Web] テストの[記録方法]');
    assert.equal(highlight('デバッグする方法', 'デバッグ 方法'), '[デバッグ]する[方法]');
    assert.equal(
      highlight('Testim の使い方を学ぶ', '使い方 の Testim'),
      '[Testim] の[使い方]を学ぶ'
    );
  });

  it('カタカナ語に付いた漢字 1 文字も強調する', () => {
    assert.equal(highlight('CLI ステップの例', 'ステップ例'), 'CLI [ステップ]の[例]');
  });

  it('隣り合う単語は 1 つにまとめる', () => {
    assert.equal(highlight('テスト管理の概要', 'テスト管理'), '[テスト管理]の概要');
  });

  it('1 文字違いで見つかった単語を強調する', () => {
    assert.equal(highlight('ファイルのアップロード', 'アプロード'), 'ファイルの[アップロード]');
    assert.equal(highlight('ファイルのアップロード', 'アップロド'), 'ファイルの[アップロード]');
  });

  it('助詞が付いたまとまりで見つかった項目は、まとまりが助詞だけでなければ、助詞を強調しない', () => {
    assert.equal(highlight('editor からの実行', 'Notion からの移行'), 'editor からの[実行]');
    assert.equal(
      highlight('Testim Labs について', 'TestimLabs について'),
      'Testim Labs [について]'
    );
  });

  it('つづりが近いまとまりで見つかった項目は、まとまりの中の最も長い単語を強調する', () => {
    const [result] = createSearchEngine([heading('「〜回ループ」の設定')]).search('グループ', null);

    assert.equal(marked(result.title, result.terms), '「〜回[ループ]」の設定');
  });

  it('英単語が日本語とつながった題名でも、入力した英単語を強調する', () => {
    const docs = [heading('Test Editorでモバイルテストを実行する手順')];

    for (const query of ['Editor', 'Edit']) {
      const [result] = createSearchEngine(docs).search(query, null);
      assert.equal(
        marked(result.title, result.terms),
        'Test [Editor]でモバイルテストを実行する手順',
        query
      );
    }
  });

  it('語末の長音も含めて強調する', () => {
    assert.equal(highlight('フォルダーの追加', 'フォルダ 追加'), '[フォルダー]の[追加]');
  });

  it('単語の途中まで入力した箇所も強調する', () => {
    assert.equal(highlight('モバイルテスト入門', 'モバイルテス'), '[モバイルテス]ト入門');
    assert.equal(highlight('まず要素を選ぶ', 'ま'), '[ま]ず要素を選ぶ');
  });

  it('英単語の先頭だけを入力しても、単語の全体を強調する', () => {
    assert.equal(highlight('Testim Automate の設定', 'auto'), 'Testim [Automate] の設定');
    assert.equal(highlight('Testim Automate の設定', 'auto 設定'), 'Testim [Automate] の[設定]');
  });

  it('カタカナ語の一部だけが同じ箇所は強調しない', () => {
    assert.equal(
      highlight('ライブラリのオーバーライド', 'オーバーライド'),
      'ライブラリの[オーバーライド]'
    );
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

  it('空白や記号の有無が違う箇所も強調する', () => {
    assert.equal(highlight('仮想 iOS デバイスの接続', '仮想iOSデバ'), '[仮想 iOS デバ]イスの接続');
    assert.equal(
      highlight('カスタム（Web）テスト', 'カスタムwebテ'),
      '[カスタム]（[Web]）[テ]スト'
    );
    assert.equal(highlight('新規 REST-API の概要', 'rest apiの概'), '新規 [REST-API の概]要');
    assert.equal(marked('A PI の設定', ['apiの']), 'A PI の設定');
  });

  it('検索語の記号を正規表現として扱わない', () => {
    assert.equal(highlight('C++ の設定', 'C++の設定'), '[C++ の設定]');
  });

  it('漢字 1 文字の語は、漢字が続く単語の途中を強調しない', () => {
    assert.equal(highlight('実行後に行を数える', '行'), '実行後に[行]を数える');
    assert.equal(highlight('行の実行', '行'), '[行]の実行');
    assert.equal(highlight('操作と作成', '作り方'), '操作と[作]成');
    assert.equal(highlight('行の後に実行', '行 '), '[行]の後に実行');
    assert.equal(highlight('実行の詳細', '行の詳細'), '実行の[詳細]');
    assert.equal(highlight('MySQL の検証', 'SQL の検証'), 'MySQL の[検証]');
  });

  it('漢字が 2 文字以上ある複合動詞は、漢字の後でも 1 つにまとめて強調する', () => {
    assert.equal(highlight('ユーザー間切り替え', '切り替え'), 'ユーザー間[切り替え]');
    assert.equal(highlight('選択要素の再割り当て', '割り当て'), '選択要素の再[割り当て]');
    assert.equal(highlight('選択要素の再割り当て', '要素 割り当て'), '選択[要素]の再[割り当て]');
    assert.equal(highlight('ブランチの切り替え', 'ユーザー間切り替え'), 'ブランチの[切り替え]');
    assert.equal(highlight('自動で切り替え', '自動切り替え'), '[自動]で[切り替え]');
  });

  it('検索語の前後の記号も強調する', () => {
    assert.equal(highlight('Validations（検証）', 'Validations（検証）'), '[Validations（検証）]');
    assert.equal(
      highlight('数値の検証（正の整数のみ）', '（正の整数のみ）'),
      '数値の検証[（正の整数のみ）]'
    );
    assert.equal(highlight('Agent（WDA）エラー', '（WDA）エラー'), 'Agent[（WDA）エラー]');
    assert.equal(highlight('「保存」の手順', '「保存」'), '[「保存」]の手順');
    assert.equal(highlight('CLI — テストの作成', '— テストの作成 '), 'CLI [— テストの作成]');
    assert.equal(highlight('「保存」、「削除」', '保存」'), '「[保存」]、「削除」');
    assert.equal(highlight('検証 (正の値)', '(正の値)'), '検証 [(正の値)]');
    assert.equal(highlight('保存、削除', '保存 '), '[保存]、削除');
    assert.equal(highlight('保存 の手順', '保存 '), '[保存] の手順');
    assert.equal(
      highlight('テストを実行する（Web）', 'テストを実行する。'),
      '[テストを実行する]（Web）'
    );
    assert.equal(highlight('属性の検証（モバイル）', '「検証」'), '属性の[検証]（モバイル）');
  });

  it('英語は大文字と小文字を区別せず、単語ごとに強調する', () => {
    assert.equal(highlight('Testim REST API', 'rest api'), 'Testim [REST] [API]');
    assert.equal(highlight('Rapid API', 'api'), 'Rapid [API]');
    assert.equal(highlight('Editor画面', 'editor'), '[Editor]画面');
    assert.equal(highlight('管理用のAPIの概要', 'API の概要'), '管理用の[APIの概要]');
    assert.equal(highlight('AI と Airtable', 'API'), '[AI] と Airtable');
  });

  it('一致がなければ元の文字列を 1 つで返す', () => {
    assert.deepEqual(splitByMatch('設定ファイル', ['api']), [
      { text: '設定ファイル', isMatch: false },
    ]);
    assert.deepEqual(splitByMatch('', ['api']), []);
  });
});

describe('古いブラウザ', () => {
  it('Safari 16.3 以前で検索ダイアログが動くように、正規表現の後読みを使わない', async () => {
    const directory = new URL('../../src/components/search/', import.meta.url);
    const files = await readdir(directory);
    assert.ok(files.includes('searchEngine.ts'));
    for (const file of files) {
      assert.doesNotMatch(await readFile(new URL(file, directory), 'utf8'), /\(\?<[=!]/, file);
    }
  });
});
