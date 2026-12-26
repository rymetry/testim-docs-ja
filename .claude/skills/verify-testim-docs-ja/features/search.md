# 検索

利用者がキーワードでページと見出しを探し、カテゴリで絞り込み、選んだ場所へ移動する機能。

## Sub-features

- `search-open`: 3 つの入口から検索ダイアログを開く。
- `search-close`: Escape と×ボタンで閉じ、フォーカスを検索ボタンへ戻す。本文のスクロールも戻る。
- `search-mouse`: 結果をクリックして開く。
- `search-match`: 一致したページと見出しを、件数と強調表示付きで並べる。
- `search-filter`: カテゴリで絞り込む。
- `search-keyboard`: 矢印キーと Enter だけで結果を選ぶ。
- `search-heading`: 見出しの結果から該当箇所へ直接移動する。
- `search-empty`: 一致がないことを読み込み中やエラーと区別して示す。

## How to get to it (user POV)

- ドキュメントページのヘッダーにある `検索` ボタン（表示は「ドキュメントを検索」）。
- `⌘K`（macOS）。
- `Ctrl+K`。

トップページ（`/`）には検索がない。

## Driving it with verify.mjs

Preconditions:

- `doctor` の「検索インデックスの件数が一致」が `OK`。

```bash
v() { .claude/skills/verify-testim-docs-ja/scripts/verify.mjs --as=search "$@" || exit 1; }
v pw goto /docs/overview/testim-overview
```

- **ボタンで開く。** ダイアログが開き、入力欄にフォーカスが移る。

```bash
v pw click "getByRole('button', { name: '検索' })"
v expect "document.activeElement?.getAttribute('aria-label') === '検索クエリ'"
```

- **Escape で閉じる。** ダイアログが消え、フォーカスが検索ボタンに戻る。

```bash
v pw press Escape
v expect "document.querySelector('[role=dialog]') === null && document.activeElement?.getAttribute('aria-label') === '検索'"
```

- **閉じた後に本文をスクロールする。** ダイアログのスクロール固定が解け、ホイールで本文が動く。

```bash
v pw mousemove 720 600
v pw mousewheel 0 400
v expect "scrollY > 0"
```

- **×ボタンで閉じる。** 結果は Escape と同じ。

```bash
v pw click "getByRole('button', { name: '検索' })"
v pw click "getByRole('button', { name: '検索を閉じる' })"
v expect "document.querySelector('[role=dialog]') === null && document.activeElement?.getAttribute('aria-label') === '検索'"
```

- **ショートカットで開く。** `⌘K` と `Ctrl+K` のどちらでも同じダイアログが開く。

```bash
v pw press Meta+k
v expect "document.querySelector('[role=dialog]')?.getAttribute('aria-label') === 'ドキュメント検索'"
v pw press Escape
v expect "document.querySelector('[role=dialog]') === null"
v pw press Control+k
v expect "document.querySelector('[role=dialog]')?.getAttribute('aria-label') === 'ドキュメント検索'"
```

- **一致する結果を見る。** 先頭に `Testim REST API` が選択状態で並び、件数が出る。

```bash
v pw fill "getByRole('combobox', { name: '検索クエリ' })" "REST API"
v expect "document.querySelector('[role=option][aria-selected=true]')?.innerText.includes('Testim REST API')"
v expect "document.querySelector('[role=option][aria-selected=true] mark')?.textContent === 'REST'"
v expect "/件中 20件を表示$/.test(document.querySelector('[role=dialog] [aria-live=polite]')?.textContent)"
v proof search results
```

- **日本語で探す。** 見出しの途中にある単語で見つかる。入力した文字列をそのまま含む箇所は助詞も
  含めて 1 つに、それ以外は一致した単語だけが強調される。

```bash
v pw fill "getByRole('combobox', { name: '検索クエリ' })" "使い方"
v expect "[...document.querySelectorAll('[role=option]')].some((option) => option.innerText.includes('Testim の使い方を学ぶ'))"
v expect "[...document.querySelectorAll('[role=option] mark')].every((mark) => mark.textContent === '使い方')"
v pw fill "getByRole('combobox', { name: '検索クエリ' })" "テストを保存する"
v expect "[...document.querySelectorAll('[role=option]')].some((option) => option.innerText.includes('ステップ 5: テストを保存する'))"
v expect "[...document.querySelectorAll('[role=option] mark')].every((mark) => /テスト|保存/.test(mark.textContent))"
v proof search japanese
v pw fill "getByRole('combobox', { name: '検索クエリ' })" "REST API"
```

- **カテゴリで絞り込む。** 表示されるカテゴリ名が `管理者機能` だけになり、`すべて` で元に戻る。

```bash
v pw click "getByRole('group', { name: 'カテゴリフィルター' }).getByRole('button', { name: '管理者機能' })"
v expect "(() => { const badges = [...document.querySelectorAll('[role=option] .rounded-full')]; return badges.length > 0 && badges.every((badge) => badge.textContent === '管理者機能'); })()"
v pw click "getByRole('group', { name: 'カテゴリフィルター' }).getByRole('button', { name: 'すべて' })"
v expect "[...document.querySelectorAll('[role=option] .rounded-full')].some((badge) => badge.textContent !== '管理者機能')"
```

- **0 件の表示を見る。** 「検索結果が見つかりませんでした」が出る。

```bash
v pw fill "getByRole('combobox', { name: '検索クエリ' })" "zzzzqqqq"
v expect "document.querySelector('[role=dialog] [role=status]')?.innerText.includes('検索結果が見つかりませんでした')"
v proof search empty
```

- **キーボードで選ぶ。** 選択が 1 件下がって戻り、Enter で移動する。

```bash
v pw fill "getByRole('combobox', { name: '検索クエリ' })" "REST API"
v expect "document.querySelector('#search-result-0')?.innerText.includes('Testim REST API')"
v pw press ArrowDown
v expect "document.querySelector('#search-result-1')?.getAttribute('aria-selected') === 'true'"
v pw press ArrowUp
v expect "document.querySelector('#search-result-0')?.getAttribute('aria-selected') === 'true'"
v pw press Enter
v expect "location.pathname === '/docs/administration/api-access' && document.querySelector('main h1').innerText === 'Testim REST API'"
```

- **見出しを探して Enter で開く。** 見出しと同じ文を入れると、ページの行の下に並んだその見出しが
  最初から選ばれ、Enter でその見出しへ移動する。

```bash
v pw goto /docs/overview/testim-overview
v pw press Control+k
v pw fill "getByRole('combobox', { name: '検索クエリ' })" "テスト結果の確認"
v expect "document.querySelector('[role=option][aria-selected=true]')?.innerText.endsWith('テスト結果の確認')"
v proof search heading-selected
v pw press Enter
v expect "decodeURIComponent(location.hash) === '#テスト結果の確認'"
```

- **マウスで選ぶ。** ページの結果をクリックすると、そのページが開く。

```bash
v pw goto /docs/overview/testim-overview
v pw click "getByRole('button', { name: '検索' })"
v pw fill "getByRole('combobox', { name: '検索クエリ' })" "REST API"
v expect "document.querySelector('#search-result-0')?.innerText.includes('Testim REST API')"
v pw click "#search-result-0"
v expect "location.pathname === '/docs/administration/api-access'"
```

- **見出しの結果を開く。** 別のページから開くと、ダイアログが消え、URL に見出しの hash が付き、
  その見出しが固定ヘッダーの下、画面内に入る。

```bash
v pw goto /docs/overview/testim-overview
v pw press Control+k
v pw fill "getByRole('combobox', { name: '検索クエリ' })" "API キーの使用"
v pw click "getByRole('option', { name: 'Testim REST API # API キーの使用' })"
v expect "location.pathname === '/docs/administration/api-access' && decodeURIComponent(location.hash) === '#api-キーの使用'"
v expect "document.querySelector('[role=dialog]') === null"
v expect "(() => { const top = document.getElementById('api-キーの使用').getBoundingClientRect().top; return top >= document.querySelector('header').getBoundingClientRect().bottom && top < innerHeight; })()"
v proof search heading-result
```

- **開いているページの見出しを開く。** ページを読み込み直さずに移動するので、ダイアログが閉じ、見出しが画面内に入る。

```bash
v pw goto /docs/administration/api-access
v pw press Control+k
v pw fill "getByRole('combobox', { name: '検索クエリ' })" "API キーの使用"
v pw click "getByRole('option', { name: 'Testim REST API # API キーの使用' })"
v expect "decodeURIComponent(location.hash) === '#api-キーの使用'"
v expect "document.querySelector('[role=dialog]') === null"
v expect "(() => { const top = document.getElementById('api-キーの使用').getBoundingClientRect().top; return top >= document.querySelector('header').getBoundingClientRect().bottom && top < innerHeight; })()"
v proof search heading-same-page
```

## Gotchas

- ダイアログを開いている間、検索ボタンは DOM から消える。ボタンを押し直す前に閉じる。
- 既知の不具合が 1 件あり、手順に含めていない。直したら手順に加える。
  - 背景をクリックしても、ヘッダーの範囲以外では閉じない。
- 検索対象は title・description・keywords と見出しだけ。本文の語では一致しないので、本文を編集しても
  結果は変わらない。
- あいまい一致が効くため、短い語や実在語に近い語では 0 件にならない。0 件の確認には `zzzzqqqq` を使う。
- 絞り込むと 0 件になる組み合わせがある（例: `REST API` と `TestOps`）。不具合ではない。
- 表示は最大 20 件。件数表示の総数は翻訳の追加で変わるので、数値を固定で比較しない。
- 結果に対象ページがないときは、先に `doctor` で `dist/` の鮮度を確認する。
