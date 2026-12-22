# 旧 URL のリダイレクト

利用者が古い URL のブックマークやリンクを開いたときに、移転先のページへ導く機能。ページに付く
セキュリティヘッダーも、同じ dev のインスタンスで確かめる。

## Sub-features

- `redirect-legacy`: 旧 URL から現在の URL へ 301 で移動する。
- `redirect-headers`: ページにセキュリティヘッダーが付く。

## How to get to it (user POV)

- 旧 URL（`/docs/<ページ>` というカテゴリなしの形）のブックマークやリンクを開く。

## Driving it with verify.mjs

Preconditions:

- ほかの機能ファイルをすべて終えている。最初のブロックが preview を止めて dev を起動するので、
  並列に実行すると、ほかの手順が途中で失敗する。

```bash
v() { .claude/skills/verify-testim-docs-ja/scripts/verify.mjs --as=redirects "$@"; }
v cleanup
v launch --mode dev
```

- **旧 URL を開く。** 301 で移転先を示し、ブラウザーでは移転先のページが開く。

```bash
v get /docs/changelog | grep -- '-> 301'
v get /docs/changelog | grep -x 'location: /docs/overview/changelog'
v get /docs/api-access | grep -- '-> 301'
v get /docs/api-access | grep -x 'location: /docs/administration/api-access'
v pw goto /docs/api-access
v expect "location.pathname === '/docs/administration/api-access' && document.querySelector('main h1').innerText === 'Testim REST API'"
v proof redirects legacy-url
```

- **セキュリティヘッダーを見る。**

```bash
v get / | grep -x 'x-frame-options: DENY'
v get / | grep -x 'x-content-type-options: nosniff'
v get / | grep -x 'referrer-policy: strict-origin-when-cross-origin'
```

## Gotchas

- preview ではリダイレクトが 404 になり、ヘッダーも付かない（本番では Vercel が処理する）。
- dev が示すのは Astro の設定が正しいことまで。Vercel での実際の応答は
  `npm run test:e2e:production` で確認する。
- リダイレクトは起動時に Markdown の配置から作られる。ページを追加・移動したら dev を起動し直す。
- 同名のページが複数カテゴリにあると、カテゴリなしの旧 URL は作られず 404 になる。
