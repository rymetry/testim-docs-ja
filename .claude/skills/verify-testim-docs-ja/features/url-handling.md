# URL の扱い

利用者が存在しない URL や古い URL を開いたときに、案内ページまたは移転先のページへ導く機能。
検索エンジン向けの robots.txt と sitemap も含む。

## Sub-features

- `url-404`: 存在しない URL で 404 と案内ページを返し、トップページへ戻れる。
- `url-seo`: robots.txt と sitemap を返す。
- `url-redirect`: 旧 URL から現在の URL へ 301 で移動する。
- `url-headers`: ページにセキュリティヘッダーが付く。

## How to get to it (user POV)

- 存在しない URL を開く。
- 旧 URL（`/docs/<ページ>` というカテゴリなしの形）のブックマークやリンクを開く。
- `/robots.txt` と `/sitemap-index.xml` を開く。

## Driving it with verify.mjs

Preconditions:

- 前半は preview、後半は dev のインスタンスが必要。同じ checkout では同時に起動できないので、
  `cleanup` してから起動し直す。

```bash
v() { .claude/skills/verify-testim-docs-ja/scripts/verify.mjs --as=url-handling "$@"; }
```

- **preview: 存在しない URL を開く。** status が 404 で、案内ページが表示される。

```bash
v get /this-page-does-not-exist | grep -- '-> 404'
v pw goto /this-page-does-not-exist
v expect "[...document.querySelectorAll('main h2')].some((heading) => heading.innerText === 'ページが見つかりません')"
v proof url-handling not-found
```

- **preview: トップページへ戻る。**

```bash
v pw click "getByRole('link', { name: 'トップページへ戻る' })"
v expect "location.pathname === '/'"
```

- **preview: robots.txt と sitemap を見る。** どちらも 200 を返す。

```bash
v get /robots.txt | grep -- '-> 200'
v get /sitemap-index.xml | grep -- '-> 200'
```

- **dev: 旧 URL を開く。** 301 で移転先を示し、ブラウザーでは移転先のページが開く。

```bash
v get /docs/changelog | grep -x 'location: /docs/overview/changelog'
v get /docs/api-access | grep -x 'location: /docs/administration/api-access'
v pw goto /docs/api-access
v expect "location.pathname === '/docs/administration/api-access' && document.querySelector('main h1').innerText === 'Testim REST API'"
v proof url-handling legacy-redirect
```

- **dev: セキュリティヘッダーを見る。**

```bash
v get / | grep -x 'x-frame-options: DENY'
```

## Gotchas

- モードを間違えると正しいサイトでも失敗する。preview はリダイレクトを 404 で返し、ヘッダーも
  付けない（本番では Vercel が処理する）。dev には sitemap がない。
- 404 ページの `proof` はコンソールエラーを 1 件報告する。ページ自体が 404 を返すためで、正常。
- dev が示すのは Astro の設定が正しいことまで。Vercel での実際の応答は
  `npm run test:e2e:production` で確認する。
- リダイレクトは起動時に Markdown の配置から作られる。ページを追加・移動したら dev も起動し直す。
- 同名のページが複数カテゴリにあると、カテゴリなしの旧 URL は作られず 404 になる。
