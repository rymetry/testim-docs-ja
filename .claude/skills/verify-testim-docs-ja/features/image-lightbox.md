# 画像の拡大表示

利用者が本文中の画像をクリックして、暗い背景の上に拡大した画像とキャプションを表示する機能。

## Sub-features

- `lightbox-open`: 画像をクリックすると、同じ画像が代替テキスト付きで拡大される。
- `lightbox-close`: ×ボタン、Escape、背景クリックのどれでも閉じる。

## How to get to it (user POV)

- ドキュメント本文の画像をクリックする。

## Driving it with verify.mjs

Preconditions:

- 追加の前提はない。

```bash
v() { .claude/skills/verify-testim-docs-ja/scripts/verify.mjs --as=lightbox "$@" || exit 1; }
v pw goto /docs/recording-tests/how-to-record-a-test
```

- **画像を開く。** クリックした画像と同じ画像が見える状態で表示され、キャプションが `New Test の作成` になる。

```bash
v pw click "getByRole('main').getByRole('img', { name: 'New Test の作成' })"
v expect "document.querySelector('.image-lightbox-backdrop.is-visible .image-lightbox-caption')?.textContent === 'New Test の作成'"
v expect "(() => { const enlarged = document.querySelector('.image-lightbox-body img'); const original = [...document.querySelectorAll('.docs-prose img')].find((image) => image.alt === 'New Test の作成'); return enlarged.naturalWidth > 0 && enlarged.src === original.currentSrc && enlarged.checkVisibility({ opacityProperty: true }); })()"
v proof image-lightbox open
```

- **×ボタンで閉じる。**

```bash
v pw click "getByRole('button', { name: '閉じる' })"
v expect "document.querySelector('.image-lightbox-backdrop.is-visible') === null"
```

- **Escape で閉じる。**

```bash
v pw click "getByRole('main').getByRole('img', { name: 'New Test の作成' })"
v expect "document.querySelector('.image-lightbox-backdrop.is-visible') !== null"
v pw press Escape
v expect "document.querySelector('.image-lightbox-backdrop.is-visible') === null"
```

- **背景をクリックして閉じる。** 画面の左上隅は背景になる。

```bash
v pw click "getByRole('main').getByRole('img', { name: 'New Test の作成' })"
v expect "document.querySelector('.image-lightbox-backdrop.is-visible') !== null"
v pw mousemove 5 5
v pw mousedown
v pw mouseup
v expect "document.querySelector('.image-lightbox-backdrop.is-visible') === null"
v proof image-lightbox closed
```

## Gotchas

- 画像は `getByRole('main')` の中に絞る。開いた後は、同じ名前の拡大画像が `main` の外にもう 1 枚ある。
- 拡大表示には `dialog` role がない。開閉は `is-visible` クラスで判定する。
- リンク付きの画像は拡大されずリンク先へ移動する仕様。現在の翻訳には該当する画像がないため、
  この経路は検証できない。
