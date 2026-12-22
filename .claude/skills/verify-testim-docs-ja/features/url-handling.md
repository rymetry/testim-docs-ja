# URL の扱い

利用者が存在しない URL を開いたときに、案内ページを表示してサイトへ戻れるようにする機能。
検索エンジン向けの robots.txt と sitemap も含む。旧 URL は [redirects.md](./redirects.md) で扱う。

## Sub-features

- `url-404`: 存在しない URL で 404 と案内ページを返し、トップページへ戻れる。
- `url-seo`: robots.txt と sitemap を返す。

## How to get to it (user POV)

- 存在しない URL を開く。
- `/robots.txt` と `/sitemap-index.xml` を開く。

## Driving it with verify.mjs

Preconditions:

- preview のインスタンス。

```bash
v() { .claude/skills/verify-testim-docs-ja/scripts/verify.mjs --as=url-handling "$@" || exit 1; }
```

- **存在しない URL を開く。** status が 404 で、案内ページが表示される。

```bash
v get /this-page-does-not-exist "status: 404"
v pw goto /this-page-does-not-exist
v expect "[...document.querySelectorAll('main h2')].some((heading) => heading.innerText === 'ページが見つかりません')"
v proof url-handling not-found --expect-404
```

- **トップページへ戻る。**

```bash
v pw click "getByRole('link', { name: 'トップページへ戻る' })"
v expect "location.pathname === '/'"
```

- **robots.txt と sitemap を見る。** robots.txt がクロールを許可して sitemap を示し、sitemap が
  本番の URL を載せる。

```bash
v pw goto /robots.txt
v expect "/^Allow: \/$/m.test(document.body.innerText) && /^Sitemap: https:.*\/sitemap-index\.xml$/m.test(document.body.innerText)"
v get /sitemap-index.xml "status: 200"
v pw goto /sitemap-0.xml
v expect "document.documentElement.textContent.includes('https://testim-docs-ja.vercel.app/docs/overview/testim-overview')"
```

## Gotchas

- dev には sitemap がない。この手順は preview で行う。
- 404 ページでは、ページ自体の 404 がコンソールエラーになる。`--expect-404` はその 1 件だけを許し、
  404 が返らなければ失敗する。ほかのページの `proof` には付けない。
