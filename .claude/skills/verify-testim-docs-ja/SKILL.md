---
name: verify-testim-docs-ja
description: |
  testim-docs-ja（Astro 製の Testim 日本語ドキュメントサイト）を実際に起動し、ヘッドレス
  ブラウザーで利用者と同じ操作をして、スクリーンショットと ARIA ツリーを証跡に残すスキル。
  src/ の UI・レイアウト・検索・ルーティング、astro.config.mjs、remark/rehype プラグイン、
  global.css、ドキュメント Markdown の表示を変えた後に、画面で動作を証明するときに使う。
  翻訳パリティや Python パイプラインの検証は対象外（npm run lint / test / check:parity を使う）。
  トリガー: "/verify-testim-docs-ja", "画面で確認", "動作確認", "表示を検証", "サイトを起動して確認"
---

# verify-testim-docs-ja

対象は公開ドキュメントサイトの Web UI。操作はすべてヘルパー 1 本で行う。
コマンドはリポジトリ（worktree）のルートで実行する。

```bash
V=.claude/skills/verify-testim-docs-ja/scripts/verify.mjs
```

シェル変数は Bash ツールの呼び出しをまたいで残らない。呼び出しごとに定義する。

| コマンド                          | 役割                                                                     |
| --------------------------------- | ------------------------------------------------------------------------ |
| `$V launch [--mode preview\|dev]` | ビルド（必要時のみ）、サーバー起動、readiness 確認、ブラウザー起動       |
| `$V doctor`                       | 読み取り専用の健全性チェック。1 つでも NG なら exit 1                    |
| `$V pw <args>`                    | Playwright 同梱の `playwright cli` を自分のセッションで実行              |
| `$V expect "<JS 式>"`             | ページ内の式が `true` になるまで最大 5 秒待つ。`PASS` / `FAIL`（exit 1） |
| `$V get <path> ["<行>"...]`       | リダイレクトを追わない GET。応答に指定した行がなければ exit 1            |
| `$V proof <feature> <label>`      | 画面、ARIA ツリー、URL、commit を保存。ページのエラーがあれば exit 1     |
| `$V cleanup`                      | この run のブラウザーとサーバーだけを停止。証跡は残す                    |

`--as=<session>` を先頭に付けると（例: `$V --as=search pw ...`）、独立したブラウザーを使う。
セッションは `pw goto` で開く。開いていないセッションへのほかの操作は失敗する。

## Launch

初回だけ依存を入れる。env ファイル、DB、seed データ、認証は要らない。

```bash
npm ci
npx playwright install chromium
```

```bash
$V launch                # 本番相当の静的ビルド（既定）
$V launch --mode dev     # astro dev
```

`READY http://127.0.0.1:<port> (...)` が出たら使える。READY は、代表ページが 200 を返し、
`/api/search.json` のページ数が `src/content/docs` の Markdown 数と一致し、ブラウザーが
開いたことを意味する。

どちらのモードを使うか:

| 確認したいこと                                             | モード  |
| ---------------------------------------------------------- | ------- |
| UI・検索・描画の最終確認、404、robots.txt、sitemap         | preview |
| 旧 URL のリダイレクト（301）、セキュリティヘッダー         | dev     |
| Markdown や CSS を編集しながら見る（保存すれば反映される） | dev     |

- preview は `dist/` が現在のソースと一致していればビルドを省く。ビルドは約 40 秒。
- preview は起動後の編集を反映しない。編集したら `cleanup` → `launch`。
- dev も、`src/lib/` と `astro.config.mjs` の編集は `cleanup` → `launch` で反映する。起動したままでは
  古い描画が残ることがあるため、`proof` と `doctor` が失敗する。
- ビルドは `astro build` のみで型チェックをしない。型は `npm run check` で別に確認する。
- 既定 port は 4331（`--port` で変更可）。使用中なら Astro が次の port に移るので、
  URL は必ず READY 行から読む。

### 並走

- worktree が別なら同時に起動できる。`dist/` と `.astro/` は checkout ごとに独立している。
- 同じ checkout では 1 インスタンスだけ。別の `astro dev` / `astro preview` が動いていると
  launch は拒否する。自分が起動したものでなければ止めない（利用者の作業中サーバーである可能性が
  高い）。別の worktree を使うか、利用者に確認する。

## Doctor

```bash
$V doctor
```

挙動がおかしいと思ったら、原因を探る前に実行する。起動したサーバー、代表ページ、
検索インデックスの件数、描画の鮮度、ブラウザーを調べる。
NG が出たインスタンスの結果は証拠にしない。`cleanup` → `launch` でやり直す。

## Drive

1. [features/README.md](features/README.md) で、変更に関係する機能を選ぶ。
2. 機能ファイルのコードブロックを上から順に実行する。どれもそのまま動き、最初の失敗で exit 1 になる。
3. 地図にない画面は、下の部品で操作を組み立てる。

```bash
$V pw goto /docs/overview/testim-overview          # "/" 始まりは起動中の URL に解決される
$V pw click "getByRole('button', { name: '検索' })"
$V pw fill "getByRole('combobox', { name: '検索クエリ' })" "REST API"
$V pw press Enter
$V pw resize 390 844                               # モバイル幅（lg = 1024px 未満で切り替わる）
$V pw --raw snapshot "getByRole('main')"           # ARIA ツリーを読む
$V expect "location.pathname === '/docs/administration/api-access'"
```

- 対象は role と日本語の accessible name で指定する。CSS クラスや座標は最後の手段。
- 状態の確認は `expect` で行う。固定 sleep は使わない。式の値は `true` でなければならないので、
  要素の有無は `!== null` のように比較で書く。
- 「ない」ことの `expect` は、その前に「ある」ことを `expect` で確かめる。
- `playwright cli` を直接呼ばない。操作に失敗しても exit 0 を返すため、失敗を見落とす。
  `$V pw` は失敗を exit 1 に変換し、操作と出力を transcript に記録する。
- 利用できる操作の一覧は `npx playwright cli --help`。
- `pw` の出力に出る `Console: 1 errors` は、遮断した計測の通信。合否は `proof` が判定する。

## Evidence

保存先は `.verify/evidence/<runId>/`（gitignore 済み）。launch と cleanup の出力に表示される。

| ファイル                                   | 内容                                                      |
| ------------------------------------------ | --------------------------------------------------------- |
| `<feature>/<label>.png`, `.aria.yml`       | 画面と ARIA ツリー                                        |
| `<feature>/<label>.json`                   | URL、viewport、mode、commit、未コミット変更の有無、エラー |
| `transcript.<session>.log`                 | 実行した全操作と応答                                      |
| `build.log`, `raw/`, `playwright-cli.json` | ビルドログ、`playwright cli` の自動出力、ブラウザーの設定 |

証明として認める条件:

- 利用者と同じ経路で操作する。`eval` で状態を書き換えたり、遷移先を直接開いて代用しない。
- 操作と、その結果の状態の両方を残す。最後の画面だけでは足りない。
- 画面に加えて URL・フォーカス・HTTP status など、見た目以外の結果も `expect` / `get` で確かめる。
- `proof` が成功している。前回の `proof` 以降に起きたコンソールエラーと未捕捉の例外が 1 件でもあるか、
  描画が現在のソースより古ければ失敗する。見るのは表示中のタブだけ。404 ページだけは `--expect-404` を付ける。
- PNG は自分で開いて見る。`expect` は重なりや崩れを検出しない。dev の PNG には画面下に Astro の
  開発ツールバーが写る。
- 機能ファイルに入口が複数あれば全部通す。通せなかった入口は、試したコマンドと理由を報告する。

外部通信で止めているのは Google Tag Manager / Analytics だけ。本番の計測に検証アクセスを
混ぜないためで、サイト自体はモックしていない。`playwright-cli.json` の `blockedOrigins` を
外さないこと。

## Cleanup

```bash
$V cleanup
```

- 失敗した run の後も必ず実行する。launch 自体が途中で失敗した場合は自動で片付く。launch を
  強制終了した場合も、`cleanup` が残りを片付ける。
- 止めるのは、この run が起動したサーバーとブラウザーだけ。`pkill`、`close-all`、`kill-all` は使わない。
- 証跡は消えない。`dist/` も次回の launch のために残す。
- worktree を削除すると証跡も消える。残したいものは先に取り出す。

## 対象外

- `BASIC_AUTH_ENABLED=true` の SSR + Basic 認証モード。`astro preview` は Vercel adapter の
  SSR に対応しておらず、このスキルは常に `false` で起動する。`.env` の値は使わない。
- 本番環境のキャッシュや Vercel の routing。`npm run test:e2e:production` を使う。
- 回帰テスト。`npm run test:e2e` が担う。ローカルでは :4321 の既存サーバーを再利用するので、
  利用者の dev サーバーが動いているとそれをテストしてしまう。
