# ナビゲーション

利用者がトップページからドキュメントに入り、サイドバー（デスクトップ）またはカテゴリ選択
（モバイル）で別のページへ移動する機能。

## Sub-features

- `nav-home`: トップページからドキュメントに入る。
- `nav-sidebar`: サイドバーで移動し、現在のページが強調される。
- `nav-external`: 外部リンクが外部サイトだとわかり、英語サイトと同じ位置にある。
- `nav-scroll`: ページを移動してもサイドバーのスクロール位置が保たれる。
- `nav-mobile`: 狭い画面ではカテゴリ選択で移動する。

## How to get to it (user POV)

- トップページの `ドキュメントを読む` ボタン。
- トップページの `Documentation` カード。
- 幅 1024px 以上では左側のサイドバー。
- 幅 1024px 未満ではヘッダーの `カテゴリナビゲーション`。
- ヘッダーのロゴでトップページに戻る。

## Driving it with verify.mjs

Preconditions:

- 追加の前提はない。

```bash
v() { .claude/skills/verify-testim-docs-ja/scripts/verify.mjs --as=navigation "$@" || exit 1; }
```

- **トップページのボタンから入る。** `Testim 概要` が開く。

```bash
v pw goto /
v proof navigation home
v pw click "getByRole('link', { name: 'ドキュメントを読む' })"
v expect "location.pathname === '/docs/overview/testim-overview' && document.querySelector('main h1').innerText === 'Testim 概要'"
v expect "document.title.startsWith('Testim 概要 ')"
```

- **ロゴで戻り、カードから入る。** 同じページが開く。

```bash
v pw click "getByRole('banner').getByRole('link')"
v expect "location.pathname === '/'"
v pw click "getByRole('link', { name: 'Documentation' })"
v expect "location.pathname === '/docs/overview/testim-overview'"
```

- **サイドバーで移動する。** 移動先が開き、その項目だけが現在のページになる。

```bash
v pw click "getByRole('navigation', { name: 'ドキュメントナビゲーション' }).getByRole('link', { name: 'Web とモバイルテスト', exact: true })"
v expect "location.pathname === '/docs/overview/testim-overview/testim-automate' && document.querySelector('main h1').innerText === 'Web とモバイルテスト'"
v expect "(() => { const current = [...document.querySelectorAll('nav [aria-current=page]')]; return current.length === 1 && current[0].innerText === 'Web とモバイルテスト'; })()"
```

- **外部リンクを確かめる。** `Testim で AI を使用する` のすぐ後にあり、新しいタブで開く。

```bash
v expect "(() => { const link = document.querySelector('nav a[href=\"https://security.tricentis.com/\"]'); return link.innerText.includes('外部サイト') && link.target === '_blank' && link.closest('li').previousElementSibling.innerText === 'Testim で AI を使用する'; })()"
v expect "document.querySelector('#mobile-doc-nav option[value=\"https://security.tricentis.com/\"]').text === 'Tricentis AI policies（外部サイト）'"
```

- **スクロール位置を保つ。** サイドバーを下げて見えている項目を開いても、先頭に戻らない。

```bash
v pw mousemove 150 500
v pw mousewheel 0 1500
v expect "document.getElementById('doc-sidebar-scroll').scrollTop > 1000"
v pw click "getByRole('navigation', { name: 'ドキュメントナビゲーション' }).getByRole('link', { name: 'テスト内検索', exact: true })"
v expect "location.pathname === '/docs/editing-tests/search-within-a-test' && document.getElementById('doc-sidebar-scroll').scrollTop > 1000"
v proof navigation desktop
```

- **モバイルで移動する。** サイドバーが隠れ、横にはみ出さず、カテゴリ選択で移動できる。

```bash
v pw resize 390 844
v expect "document.getElementById('doc-sidebar-scroll').offsetParent === null && document.documentElement.scrollWidth <= innerWidth"
v pw select "getByRole('combobox', { name: 'カテゴリナビゲーション' })" "/docs/administration/api-access"
v expect "location.pathname === '/docs/administration/api-access' && document.querySelector('main h1').innerText === 'Testim REST API'"
v proof navigation mobile
v pw resize 1440 900
```

## Gotchas

- サイドバーのリンクは `ドキュメントナビゲーション` の中に絞って探す。同じ文言が本文や目次にもある。
- 部分一致で複数の項目に当たるため、`exact: true` を付ける。
- `カテゴリナビゲーション` はデスクトップでも DOM に存在する。表示の有無は `offsetParent` で判定する。
- 選択肢の値は `/docs/<slug>`、外部リンクは URL。表示名ではなく値で選ぶ。
- 外部リンクは `snapshots/en/sidebar.json` から作る。リンク先は開かない。
- 並び順とカテゴリ名は `docs/SIDEBAR_URLS.md` に従う。順序を変えたら、該当部分を
  `v pw --raw snapshot` で読んで突き合わせる。
