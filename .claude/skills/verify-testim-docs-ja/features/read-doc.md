# ドキュメント閲覧

利用者が翻訳ページを読み、目次や共有されたリンクで目的の見出しへ移動する機能。Markdown を
編集したときの表示確認もこの手順で行う。

## Sub-features

- `doc-render`: callout、コード、表、画像が記法の文字列ではなく整形されて表示される。
- `doc-toc`: 目次から見出しへ移動する。
- `doc-anchor`: 見出し付き URL を直接開くと、その見出しが見える位置に表示される。
- `doc-any-page`: 編集した任意のページを確認する。

## How to get to it (user POV)

- 検索またはナビゲーションでページを開く（各機能ファイルを参照）。
- `/docs/<カテゴリ>/<ページ>` の URL を直接開く。
- `/docs/<カテゴリ>/<ページ>#<見出し>` の URL を直接開く。
- 幅 1280px 以上で表示される右側の目次を使う。

## Driving it with verify.mjs

Preconditions:

- 追加の前提はない。Markdown を編集しながら確認する場合は `launch --mode dev`。

```bash
v() { .claude/skills/verify-testim-docs-ja/scripts/verify.mjs --as=read-doc "$@" || exit 1; }
```

- **記法が整形されることを見る。** callout とコードの要素があり、`:::` や `{#id}` が本文に漏れていない。

```bash
v pw goto /docs/advanced-editing/validations/custom-code
v expect "document.querySelectorAll('.docs-prose .callout').length > 0 && document.querySelectorAll('.docs-prose .expressive-code').length > 0"
v expect "/(^|\n):::/.test(document.querySelector('main').innerText) === false && document.querySelector('main').innerText.includes('{#') === false"
v pw hover ".docs-prose .expressive-code >> nth=0"
v proof read-doc code
```

- **callout を種類ごとに見る。** 5 種類それぞれで、アイコン、見出し、本文、背景色が PNG に写る。

```bash
v pw goto /docs/advanced-editing/validations/validate-full-page-visualization
for kind in info note tip warning; do
  v pw hover ".docs-prose .callout-$kind >> nth=0"
  v proof read-doc "callout-$kind"
done
v pw goto /docs/administration/api-access
v pw hover ".docs-prose .callout-danger >> nth=0"
v proof read-doc callout-danger
```

- **表と画像を見る。** Markdown の表が横スクロール枠に入り、画像がすべて読み込まれる。

```bash
v pw goto /docs/recording-tests/how-to-record-a-test
v expect "document.querySelectorAll('.docs-prose .overflow-x-auto > table').length > 0"
v pw hover ".docs-prose .overflow-x-auto > table >> nth=0"
v proof read-doc table
v expect "(() => { const images = [...document.querySelectorAll('.docs-prose img')]; return images.length > 0 && images.every((image) => image.complete && image.naturalWidth > 0); })()"
```

- **目次から移動する。** URL に hash が付き、見出しが固定ヘッダーの下、画面内に入る。

```bash
v pw click "getByRole('navigation', { name: 'ページ内ナビゲーション' }).getByRole('link', { name: 'テスト構成の調整' })"
v expect "decodeURIComponent(location.hash) === '#テスト構成の調整'"
v expect "(() => { const top = document.getElementById('テスト構成の調整').getBoundingClientRect().top; return top >= document.querySelector('header').getBoundingClientRect().bottom && top < innerHeight; })()"
v proof read-doc toc-jump
```

- **見出し付き URL を直接開く。** 見出しが固定ヘッダーに隠れずに表示される。

```bash
v pw goto "/docs/advanced-editing/api-testing#using-parameters"
v expect "document.querySelector('h2#using-parameters')?.innerText === 'パラメーターの使用'"
v expect "(() => { const top = document.querySelector('h2#using-parameters').getBoundingClientRect().top; return top >= document.querySelector('header').getBoundingClientRect().bottom && top < innerHeight; })()"
v proof read-doc anchor
```

- **編集したページを確認する。** `PAGE` を編集したファイルの slug（`src/content/docs/` からの相対パス、
  拡張子なし）に、`PHRASE` を編集で加えた語句に変える。編集後の語句が表示され、記法の漏れ、画像の欠落、
  モバイル幅でのはみ出しがない。

```bash
PAGE=overview/testim-overview
PHRASE='主に 3 つのユースケースに対応しています'
v pw goto "/docs/$PAGE"
v expect "document.querySelector('main').innerText.includes('$PHRASE')"
v expect "document.querySelector('main h1') !== null && document.querySelector('nav [aria-current=page]') !== null"
v expect "/(^|\n):::/.test(document.querySelector('main').innerText) === false && document.querySelector('main').innerText.includes('{#') === false"
v expect "[...document.querySelectorAll('.docs-prose img')].every((image) => image.complete && image.naturalWidth > 0)"
v pw hover "main >> text=$PHRASE >> nth=0"
v proof read-doc edited-page
v pw resize 390 844
v expect "document.documentElement.scrollWidth <= innerWidth"
v pw hover "main >> text=$PHRASE >> nth=0"
v proof read-doc edited-page-mobile
v pw resize 1440 900
```

## Gotchas

- コードブロックに `:::` や `{#` を例として載せたページでは、漏れの検査が誤検出する。PNG で確かめる。
- 生 HTML の `<table>` は横スクロール枠に入らない。枠の検査は Markdown の表がある
  `how-to-record-a-test` で行う。
- `proof` が撮るのは表示中の範囲だけ。対象が画面外なら、先に `v pw hover` で画面内に入れる。
- 目次の青い強調はマウスのホバーで、現在位置を示すものではない。
- 目次は `##` と `###` だけを載せる。`hideToc: true` のページ（変更履歴）には目次がない。
- 見出し ID は日本語のまま。`location.hash` は `decodeURIComponent` してから比べる。
- `PHRASE` は 1 つの段落に収まる、引用符やリンクを含まない語句にする。編集前からある語句では、
  古い表示を見ていても成功してしまう。
- 編集したページの画像の検査は、画像が 1 枚もなくても成功する。画像を足したときは PNG で確かめる。
- dev では保存から反映まで数秒かかる。保存の直後に開いたページは、古い表示のまま更新されないことがある。
  `PHRASE` の `expect` が失敗したら、`goto` からもう一度だけやり直す。
- preview には編集が反映されず、`proof` が失敗する。`cleanup` → `launch` でビルドし直す。
