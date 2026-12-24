# Testim ドキュメント日本語版 - 翻訳ガイド

このガイドでは、Testim 公式ドキュメント（https://docs.tricentis.com/testim/）から新しいページを日本語翻訳して追加する手順を説明します。

翻訳作業では、公式サイトの表示に加えて `docs/SIDEBAR_URLS.md` をこのリポジトリ内の正本として扱ってください。カテゴリ順、ページ順、翻訳対象の有無は、まずこのファイルを基準に確認します。

**重要**: `sourceUrl` の英語記事は「参照用」ではなく、日本語ページの正本です。要約ページへ作り替えず、原文の本文、手順、callout、コンテンツ画像を欠落なく反映してください。

## ⚖️ 翻訳の構造契約（最上位規約、2026-04-16 強化）

> このセクションは **翻訳作業の最上位規約** です。用語統一表・トラブルシューティング・一括処理時の注意事項よりも優先します。

翻訳ニュアンス（自然さ、丁寧語、語順等）は **原文の構造を変えずに** 文内で実現してください。JA ドキュメントは EN 原文の構造をそのまま写した日本語版として整備するのが本プロジェクトの **最終ゴール** です。

### 絶対禁止（MUST NOT）

- ❌ EN 原文の 1 段落を JA で 2 段落に分けて説明する
- ❌ EN 原文にない補助 callout を JA で追加する
- ❌ EN 原文の番号リストを JA で箇条書きに変換する（またはその逆）
- ❌ EN 原文の callout タイプを JA で別タイプに変更する（`note` → `tip` 等）
- ❌ EN 原文の 1 callout を JA で複数 callout に分割する
- ❌ EN 原文にない「日本語読者向け補足」「親切な注記」「IME 情報」等の追加
- ❌ EN 原文の段落の順序を JA で入れ替える
- ❌ Testim 機能名・画面名・ボタン名を日本語化する（英語のまま維持）

### 必ず守る（MUST）

- ✅ EN 原文の 1 段落を JA の 1 段落として訳し、その中で自然な語順にする
- ✅ Testim 用語は英語のまま維持する（[GLOSSARY.md](./GLOSSARY.md) 3-tier 分類 参照）
- ✅ 見出しレベル（H2/H3/H4）・番号リスト項目数・箇条書き項目数・callout 数を原文と一致させる
- ✅ 画像の配置順序・枚数を原文と一致させる
- ✅ 一般 IT 用語（simulator / repository / pipeline 等）は [§5.4 許容される一般 IT 用語](#54-許容される一般-it-用語英語維持) に従う

### 構造契約違反の検知

`npm run check:parity` で自動検出できる違反の例は次のとおりです:

| Issue type | 違反例 |
| --- | --- |
| `segment-missing` | EN 段落を JA で省略 / 翻訳欠落 |
| `segment-extra` | JA 独自段落追加 / 1 段落→2 段落分割 |
| `section-structure-mismatch` | リスト形式変換 / 段落のリスト化 |
| `heading-mismatch` | 見出しレベル変更 |
| `segment-untranslated` | Testim UI 用語以外の英語 prose 残留 |
| `segment-token-gap` | CLI flag / URL / 数値の欠落 |
| `code-block-content-mismatch` | コードブロック内のコマンド・フラグ・値の書き間違い |

**これらの issue は必ず「JA を EN に追従させる」方向で解消する。baseline で許容してはならない。** 詳細は [WRITING_GUIDE.md §Source-First 構造契約](./WRITING_GUIDE.md) と [PARITY_GUIDE.md パリティ維持ガイド](./PARITY_GUIDE.md) を参照。Wave 2 (P2-2) で確立済の具体的翻訳 pattern は [§5.5 Source-first 翻訳パターン](#55-source-first-翻訳パターンwave-2-確立) を参照。

callout タイプの変更は自動検出されない。原文と見比べて確認する。

## 1. 準備：公式サイトの構造を確認

### 1.1 サイドバーの確認

翻訳前に、公式サイトの左サイドバーと `docs/SIDEBAR_URLS.md` で以下を確認してください：

1. **カテゴリ名**（h2見出し）: 例「Overview」「Getting Started」「Salesforce Testing」など
2. **各ページのタイトルと順序**: カテゴリ内での表示順
3. **URL slug**: `https://docs.tricentis.com/testim/content/{category}/[この部分].htm`

### 1.2 翻訳対象の選定

- `docs/SIDEBAR_URLS.md` から翻訳したいページを選択
- URL slugをメモ
- カテゴリ名と表示順をメモ

## 2. ファイル作成

### 2.1 配置場所

既存のトピックフォルダにページを配置します。**フォルダ構造は EN サイトの URL パス構造にミラーしており、公開 URL に直接反映されます。**

たとえば `src/content/docs/overview/testim-overview.md` の公開 URL は `/docs/overview/testim-overview` になります。

配置例：

```text
src/content/docs/
├── overview/                        # → /docs/overview/...
│   ├── testim-overview.md           # → /docs/overview/testim-overview
│   └── testim-overview/
│       └── testim-automate.md       # → /docs/overview/testim-overview/testim-automate
├── recording-tests/                 # → /docs/recording-tests/...
│   ├── how-to-record-a-test.md
│   └── recording-a-mobile-test/
│       └── recording-a-local-mobile-test.md
├── editing-tests/                   # → /docs/editing-tests/...
│   ├── steps.md
│   └── editing-your-tests/
│       └── editing-a-steps-properties.md
└── advanced-editing/                # → /docs/advanced-editing/...
    └── validations/
        └── custom-code.md           # → /docs/advanced-editing/validations/custom-code
```

**フォルダ選択ルール**:

- EN サイトの URL パス構造 (`sourceUrl`) に合わせる
- フォルダ名は記事のトピック単位で判断し、カテゴリ名だけで決めない
- **公開 URL はフォルダ構造で決まるため、配置先を間違えると URL が変わる**

### 2.2 ファイル命名規則

**重要**: ファイル名は元のURL slugと完全に一致させること。

| URL                                                                                    | カテゴリフォルダ      | ファイル名                |
| -------------------------------------------------------------------------------------- | --------------------- | ------------------------- |
| `https://docs.tricentis.com/testim/content/overview/testim-overview/index.htm`         | `overview/`           | `testim-overview.md`      |
| `https://docs.tricentis.com/testim/content/recording-tests/how-to-record-a-test.htm`   | `recording-tests/`    | `how-to-record-a-test.md` |
| `https://docs.tricentis.com/testim/content/salesforce-testing/salesforce-overview.htm` | `salesforce-testing/` | `salesforce-overview.md`  |

この命名規則により、元のページとの対応関係が明確になり、更新時の追跡が容易になります。

### 2.3 ルーティングの重要事項

**このプロジェクトの公開 URL は、フォルダ構造を反映したパスベース形式です。**

```text
src/content/docs/overview/testim-overview.md
→ /docs/overview/testim-overview

src/content/docs/getting-started/setting-up-your-account.md
→ /docs/getting-started/setting-up-your-account
```

そのため、本文中の内部リンクも必ず `/docs/{folder}/{slug}` 形式にしてください。

- 正しい例: `/docs/overview/testim-overview`
- 誤った例: `/docs/testim-overview`（ベースネーム形式 — lint エラー）

## 3. Frontmatter 設定

各ファイルの先頭に以下の形式でメタデータを設定：

```yaml
---
title: '日本語タイトル'
description: '日本語説明文（SEO用、100文字以内。原文URLの貼り付けは不可）'
category: '既存カテゴリ名に合わせた日本語ラベル'
order: 1001
updated: 'YYYY-MM-DD'
sourceUrl: 'https://docs.tricentis.com/testim/content/overview/testim-overview/index.htm'
keywords:
  - キーワード1
  - キーワード2
  - キーワード3
---
```

補足:

- `description` には原文URLや「原文: ...」のようなプレースホルダを入れず、日本語の要約を記載します。長さなどの規則は [WRITING_GUIDE.md の frontmatter 必須ルール](./WRITING_GUIDE.md#-frontmatter-必須ルール) を正とします
- `sourceUrl` は原文追跡のため運用上必須です
- `keywords` は最大10件までを目安に、日本語の検索語を設定します

### 3.1 カテゴリ名の日本語化

公式サイトの英語カテゴリ名を日本語に翻訳します。**カテゴリ名は既存のラベルに厳密に合わせてください。** フォルダ名とは一致しない場合があります。

| 英語カテゴリ名     | 日本語カテゴリ名 | 代表フォルダ例                        |
| ------------------ | ---------------- | ------------------------------------- |
| Changelog          | Changelog        | `overview/`                           |
| Overview           | 概要             | `overview/`                           |
| Getting Started    | はじめに         | `getting-started/`                    |
| Recording Tests    | テストの記録     | `recording-tests/`                    |
| Editing Tests      | テスト編集       | `editing-tests/`                      |
| Advanced Editing   | 高度な編集       | `advanced-editing/`                   |
| Running Tests      | テスト実行       | `running-tests/`                      |
| Results            | テスト結果       | `results/`                            |
| Debugging Tests    | デバッグ         | `debugging-tests/`                    |
| Test Management    | テスト管理       | `test-management/`                    |
| Mobile Apps        | モバイルアプリ   | `mobile-apps/`                        |
| Device Management  | デバイス管理     | `device-management/`                  |
| Testim CLI         | Testim CLI       | `cli/`、`settings/`、`running-tests/` |
| Integrations       | 統合             | `integrations/`                       |
| Administration     | 管理者機能       | `administration/`                     |
| Testops            | TestOps          | `testops/`                            |
| Salesforce Testing | Salesforceテスト | `salesforce-testing/`                 |
| Testim Extension   | Testim拡張機能   | `testim-extension/`                   |
| Security           | セキュリティ     | `security/`                           |
| Guides             | ガイド           | `guides/`                             |
| Testim Labs        | Testim Labs      | `testim-labs/`                        |

**重要**: 新しいカテゴリを追加する場合は、既存の翻訳パターンに従って一貫性を保ってください。

### 3.2 表示順（order）の設定

**`docs/SIDEBAR_URLS.md` と同じ順序で設定してください。**

このプロジェクトでは、`order` は単純な 1, 2, 3 ではなく、セクションごとの数値帯で管理されています。既存ファイルの近い値に合わせて設定してください。

```yaml
# 例: 既存の実ファイル
# overview/testim-overview.md                → order: 1001
# getting-started/setting-up-your-account.md → order: 2001
# recording-tests/how-to-record-a-test.md    → order: 3001
# running-tests/scheduler.md                 → order: 6005
```

設定ルール:

- サイドバー順は `docs/SIDEBAR_URLS.md` に合わせる
- 既存記事を編集するときは、現在の `order` の数値帯を維持する
- 新規記事を追加するときは、同じセクション内の近い記事を見て未使用の値を割り当てる
- `order` は補助的な並び順でもあるため、重複や極端な飛び値は避ける

## 4. メディアファイルの処理

### 4.1 画像・動画URLの抽出

公式ページから画像と動画のURLを自動抽出するコマンド：

```bash
# 画像と動画の両方を抽出（完全版 - 漏れを防ぐ）
curl -s "https://docs.tricentis.com/testim/content/{category}/[page-slug].htm" | \
  grep -oE 'https://files\.readme\.io/[a-zA-Z0-9_-]+\.(png|jpg|jpeg|gif|webp|mp4|webm|mov)' | \
  sort -u
```

**重要**: `src=` や引用符を含めずに直接URLを抽出することで、imgタグ以外の場所（JavaScript内など）に埋め込まれた画像URLも漏れなく取得できます。

**実行例**:

```bash
# help-ai-assistantページのメディアを抽出
# ※ URL はページ構造により異なる場合があります。実際の URL は SIDEBAR_URLS.md で確認してください。
curl -s "https://docs.tricentis.com/testim/content/overview/testim-overview/help-ai-assistant.htm" | \
  grep -oE 'https://files\.readme\.io/[a-zA-Z0-9_-]+\.(png|jpg|jpeg|gif|webp|mp4|webm|mov)' | \
  sort -u

# 実行結果例（抽出されるURL数を確認）
# https://files.readme.io/1160e83-notice.png
# https://files.readme.io/166ab74-answer.png
# https://files.readme.io/fc6e714-image.png
# ...（全13個など）
```

**抽出後の確認**:

```bash
# 抽出した画像数を確認
curl -s "https://docs.tricentis.com/testim/content/{category}/[page-slug].htm" | \
  grep -oE 'https://files\.readme\.io/[a-zA-Z0-9_-]+\.(png|jpg|jpeg|gif|webp|mp4|webm|mov)' | \
  sort -u | wc -l
```

件数確認後は、**ダウンロード済み件数** と **Markdown 内で実際に参照している件数** も照合してください。ファイルが存在しても本文に埋め込まれていなければ未完了です。

**フィルタリング（必要に応じて）**:

抽出後、以下のような不要なファイルを除外してください：

- サイトロゴ: `ProductLogoMark`, `favicon`
- UIアイコン: `bullet.png`, `info2x.png`
- その他装飾画像

```bash
# コンテンツ画像のみを抽出（ロゴ・アイコン除外）
curl -s "https://docs.tricentis.com/testim/content/{category}/[page-slug].htm" | \
  grep -oE 'https://files\.readme\.io/[a-zA-Z0-9_-]+\.(png|jpg|jpeg|gif|webp|mp4|webm|mov)' | \
  grep -v -E '(ProductLogoMark|favicon|bullet|info2x)' | \
  sort -u
```

### 4.2 フォルダ作成とダウンロード

**重要**: 画像や動画が存在するページのみフォルダを作成してください。

```bash
# 1. フォルダ作成（メディアファイルがあるページのみ）
mkdir -p public/images/[category-folder]/[page-slug]

# 2. フォルダに移動
cd public/images/[category-folder]/[page-slug]

# 3. メディアファイルを一括ダウンロード（自動短縮版 - 推奨）
# 抽出したURLリストをファイルに保存
curl -s "https://docs.tricentis.com/testim/content/{category}/[page-slug].htm" | \
  grep -oE 'https://files\.readme\.io/[a-zA-Z0-9_-]+\.(png|jpg|jpeg|gif|webp|mp4|webm|mov)' | \
  grep -v -E '(ProductLogoMark|favicon|bullet|info2x)' | \
  sort -u > urls.txt

# URLリストから一括ダウンロード＆ファイル名短縮（7文字に）
while read url; do
  filename=$(basename "$url")

  # ダウンロード
  if ! curl -sO "$url"; then
    echo "⚠️  ダウンロード失敗: $url"
    continue
  fi

  # ハッシュが長い場合のみ短縮（64文字 → 7文字）
  # 例: 0b34acc112f11d6d7c724a0f...2024-09-09.png → 0b34acc-2024-09-09.png
  # 既に短い場合（e45eaec-Testim030.png）はそのまま
  if [[ "$filename" =~ ^([a-fA-F0-9]{7})[a-fA-F0-9]{50,}(-.*) ]]; then
    short_name="${BASH_REMATCH[1]}${BASH_REMATCH[2]}"
    if [ "$filename" != "$short_name" ]; then
      mv "$filename" "$short_name"
      echo "✓ 短縮: $short_name"
    fi
  else
    echo "✓ 保持: $filename"
  fi
done < urls.txt

# 一時ファイル削除
rm urls.txt

# ダウンロード結果確認
ls -lh
```

**手動ダウンロードの場合（非推奨）**:

```bash
# 画像を個別ダウンロード
curl -sO "https://files.readme.io/[long-hash]-[filename].png"

# ダウンロード後、ファイル名を短縮
mv [long-hash]-[filename].png [short-hash]-[filename].png
```

**ファイル名短縮ルール**:

ReadMe.ioの画像URL形式: `[64文字のハッシュ]-[実際のファイル名]`

短縮形式: `[最初の7文字]-[実際のファイル名]`

例:

- `0b34acc112f11d6d7c724a0f247fd2dee76fcd0587e874e40c9303545dccbbe5-2024-09-09_15-40-38.png`
- → `0b34acc-2024-09-09_15-40-38.png`

この7文字短縮により、Markdownでの記述が簡潔になり、管理しやすくなります。

**注意事項**:

- スクリプトは大文字小文字両方のハッシュ（`a-fA-F0-9`）に対応
- ハッシュが50文字以上の場合のみ短縮（既に短いファイルはそのまま）
- ダウンロード失敗時はスキップして次へ進む
- 短縮前後のファイル名が同じ場合は何もしない

**実例**:

```bash
# 概要カテゴリのhelp-ai-assistantページの画像をダウンロード
mkdir -p public/images/overview/help-ai-assistant
cd public/images/overview/help-ai-assistant

# URLを抽出してファイルに保存
curl -s "https://docs.tricentis.com/testim/content/overview/testim-overview/help-ai-assistant.htm" | \
  grep -oE 'https://files\.readme\.io/[a-zA-Z0-9_-]+\.(png|jpg|jpeg|gif|webp|mp4|webm|mov)' | \
  grep -v -E '(ProductLogoMark|favicon|bullet|info2x)' | \
  sort -u > urls.txt

# 一括ダウンロード＆短縮
while read url; do
  filename=$(basename "$url")
  if ! curl -sO "$url"; then
    echo "⚠️  ダウンロード失敗: $url"
    continue
  fi
  if [[ "$filename" =~ ^([a-fA-F0-9]{7})[a-fA-F0-9]{50,}(-.*) ]]; then
    short_name="${BASH_REMATCH[1]}${BASH_REMATCH[2]}"
    [ "$filename" != "$short_name" ] && mv "$filename" "$short_name"
  fi
done < urls.txt

# 一時ファイル削除
rm urls.txt

# 結果確認
ls -lh
# 1160e83-notice.png
# 166ab74-answer.png
# fc6e714-image.png
# ...
```

**推奨フォルダ構造**:

```text
public/images/
├── overview/                   # 概要カテゴリ
│   ├── testim-overview/       # ページごとのフォルダ
│   │   ├── image1.png
│   │   └── image2.jpg
│   ├── help-ai-assistant/
│   │   ├── notice.png
│   │   └── answer.png
│   └── enhanced-mode-mobile/
│       └── mobile-test-setup.png
├── recording-tests/            # テストの記録カテゴリ
│   ├── how-to-record-a-test/
│   │   └── demo-video.mp4
│   └── recording-a-mobile-test/
│       └── screenshot.png
└── testim-labs/                  # Testim Labsカテゴリ
    └── testim-labs/
        └── example.png
```

**命名規則**:

- カテゴリフォルダ: mdファイルのカテゴリフォルダと同じ名前（例: `overview/`, `recording-tests/`）
- ページフォルダ: URL slugと同じ名前（例: `testim-overview/`, `help-ai-assistant/`）

### 4.3 画像の配置位置を特定する

ダウンロードした画像を**どこに配置すべきか**を公式ページから確認します。

#### 方法1: ブラウザの開発者ツールを使用（推奨）

```bash
# 1. 公式ページをブラウザで開く
# 2. 開発者ツール（F12）を開く
# 3. Elements タブで画像を検索
# 4. 前後のテキストを確認して配置位置を特定
```

#### 方法2: HTMLソースから画像とその前後のテキストを抽出

```bash
# 画像URLとその前後50文字のテキストを表示
curl -s "https://docs.tricentis.com/testim/content/{category}/[page-slug].htm" | \
  grep -B 2 -A 2 "files.readme.io.*\.png" | \
  grep -v "^--$"

# より詳細な情報が必要な場合（前後200文字）
curl -s "https://docs.tricentis.com/testim/content/{category}/[page-slug].htm" | \
  sed 's/<img/\n<img/g' | \
  grep -A 1 -B 1 "files.readme.io.*\.png"
```

**画像配置の一般的なパターン**:

1. **手順の直後**: "ステップ3を完了すると..." → [画像]
2. **説明の前**: [画像] → "上図のように..."
3. **セクションの冒頭**: "## 機能概要" → [画像]
4. **箇条書きの直後**: "- 項目を選択します" → [画像]

**実例**:

```markdown
# 悪い例（位置が不明確）

![画像](/images/overview/page/image.png)

# 良い例（文脈と一致）

3. アイコンをクリックし、**ログイン**をクリックして開始します。

![Testim拡張機能アイコン](/images/getting-started/setting-up-your-account/e45eaec-Testim030.png)

## サインアップ
```

### 4.4 メディアファイルの埋め込み

#### 画像の埋め込み

Markdownで以下の形式で参照：

```markdown
![画像の説明（alt text）](/images/[category-folder]/[page-slug]/[filename].png)
```

**実例**:

```markdown
![Testim のダッシュボード](/images/overview/testim-overview/dashboard.png)

![テスト結果画面](/images/overview/testim-overview/result-summary.jpg)

![テスト記録画面](/images/recording-tests/how-to-record-a-test/recorder.png)
```

#### 動画の埋め込み

HTMLの`<video>`タグを使用：

```markdown
<video controls width="100%">
  <source src="/images/[category-folder]/[page-slug]/[filename].mp4" type="video/mp4">
  <source src="/images/[category-folder]/[page-slug]/[filename].webm" type="video/webm">
  お使いのブラウザは動画タグに対応していません。
</video>

_動画: テストの実行デモ_
```

**自動再生やループの例**:

```markdown
<video autoplay loop muted playsinline width="100%">
  <source src="/images/recording-tests/demo/interaction.mp4" type="video/mp4">
</video>
```

## 5. 翻訳ガイドライン

### 5.0 Source-First 構造ルール

翻訳時は原文の構造（見出し・リスト・テーブル・画像・段落）を維持してください。`check:parity` で自動検証されます。

構造契約の詳細（見出しマッピング、`:fa-arrow-right:` 処理、`<details>` 維持、JA のみセクション削除など）は `docs/WRITING_GUIDE.md` の「原文準拠ルール（Source-First 構造契約）」セクションを参照してください。

### 5.1 基本方針

1. **構造の維持**:
   - 原文の見出し階層と段落構造、並び順を厳守
2. **技術用語**:
   - 技術用語は正確に翻訳し、必要に応じて英語を併記
   - 既存の日本語UIで使用されている用語に統一
3. **Testim の機能名は英語維持**: Testim の機能名、製品名、画面名、固有ラベルは原則として英語のまま残します。機能名自体は翻訳せず、必要なら前後の説明文で日本語補足を加えます。
4. **リンク**: 内部リンクは日本語版ページへ、外部リンクは原文URLを維持
5. **自然な日本語**:
   - 直訳ではなく、日本人が理解しやすい表現にすること
   - 文体は「です・ます調」で統一
   - 原文の意図を正確に伝えることを最優先してください
   - 手順や指示は明確で分かりやすい日本語にしてください
   - よくある不自然な直訳パターンを避けること:
     - NG: 「〜にのみ開かれています」→ OK: 「〜でのみ利用できます」
     - NG: 「プロフェッショナルプラン」→ OK: 「Professional plan」（英語維持）
     - NG: 「無料ティア」→ OK: 「無料プラン」
     - NG: リンクに「クリックしてください」→ OK: 「ご確認ください」を優先
     - NG: 「3番目のパーティグリッド」→ OK: 「サードパーティグリッド」
     - NG: 「Pro プラン」→ OK: 「Professional plan」（英語維持、短縮形も正式名に統一）
     - NG: 「注：」で `:::note` → OK: 制限事項・注意喚起は「注意」で `:::warning`（タイトルの意味で callout タイプを決める）
     - NG: 「実行ラン画面」→ OK: 「実行結果一覧」（Execution Runs Screen の訳語統一）
     - NG: 「テストエディター」→ OK: 「Test Editor」（画面名は英語維持）

### 5.2 用語統一表

翻訳時は以下の用語を統一してください。

**新しいパターンを発見した場合の更新手順:**

1. 5.1 の NG/OK 例に不自然な直訳パターンを追加する
2. 下記の用語統一表に新しい用語を追加する
3. 変更を main にコミットする（`docs: TRANSLATION_GUIDE 用語追加`）

これにより、次回以降の翻訳で同じ問題が再発することを防ぎます。

| 英語                    | 日本語                      | 備考                                                 |
| ----------------------- | --------------------------- | ---------------------------------------------------- |
| Smart Locators          | Smart Locators              | 固有技術名は英語のまま                               |
| Testim Copilot          | Testim Copilot              | 製品名                                               |
| Testim Automate         | Testim Automate             | 製品名                                               |
| Auto Grouping           | Auto Grouping               | 機能名は英語のまま                                   |
| Scheduler               | Scheduler                   | 機能名は英語のまま                                   |
| Shared Steps            | Shared Steps                | 機能名は英語のまま                                   |
| TestOps                 | TestOps                     | 製品機能名                                           |
| Enhanced mode           | Enhanced mode               | 技術用語として英語のまま                             |
| VMG                     | VMG（仮想モバイルグリッド） | 初出時のみ補足                                       |
| codeless                | コードレス                  | カタカナ化                                           |
| test automation         | テスト自動化                | 一般的な訳語                                         |
| debugging               | デバッグ                    | カタカナ化                                           |
| test suite              | テストスイート              | カタカナ化                                           |
| test plan               | テストプラン                | カタカナ化。機能名・画面名の Test Plans は英語のまま |
| test case               | テストケース                | カタカナ化                                           |
| test step               | テストステップ              | カタカナ化                                           |
| CI/CD                   | CI/CD                       | 略語はそのまま                                       |
| dashboard               | ダッシュボード              | カタカナ化                                           |
| locator                 | ロケーター                  | カタカナ化                                           |
| Professional plan       | Professional plan           | プラン名は英語のまま                                 |
| free tier               | 無料プラン                  | 「無料ティア」は不自然                               |
| Pro feature             | Pro機能                     | 「Pro」は英語のまま                                  |
| Pro plan                | Professional plan           | 短縮形も正式名で英語維持                             |
| third party / 3rd party | サードパーティ              | カタカナ化。「3番目のパーティ」は不可                |
| Test Editor             | Test Editor                 | 画面名は英語維持。「テストエディター」は不可         |
| Mobile Test Editor      | Mobile Test Editor          | 画面名は英語維持。「モバイルテストエディター」は不可 |
| Execution Runs Screen   | 実行結果一覧                | 画面タイトル。「実行ラン画面」は不可                 |
| execution run(s)        | 実行                        | 個別インスタンス。文脈で区別                         |

### 5.3 特殊記法

Callout（`:::` ディレクティブ）、コードブロック、リスト、テーブルの記法は **`docs/WRITING_GUIDE.md`** を参照してください。

**重要**: 旧記法（`> 📘` 等の blockquote 形式）は使用禁止。必ず `:::` ディレクティブを使用すること。

### 5.4 許容される一般 IT 用語（英語維持）

Testim 固有名詞以外でも、以下の **一般 IT 用語** は英語のまま維持してよい。検知系 (`testim_parity.glossary_mask` + `docs/INVARIANT_TOKENS.md`) の narrow pattern で保護される。

**判定原則**:

- **Tier C は closed-list 運用**: 下記の §Tier C 例 表と [GLOSSARY.md](./GLOSSARY.md) Tier C / [INVARIANT_TOKENS.md](./INVARIANT_TOKENS.md) narrow pattern に **明示的に登録された用語のみ** が英語維持の対象。表にない用語は原則翻訳する
- 登録されていない用語を agent 判断で「業界共通語」として英語維持することは禁止 (Security loophole 対応)
- 一般名詞で日本語訳が広く定着している（例: サーバー / ブラウザー / エディター / ビルド / デプロイ）→ カタカナ化
- 迷ったら [GLOSSARY.md](./GLOSSARY.md) の Tier C section と [INVARIANT_TOKENS.md](./INVARIANT_TOKENS.md) narrow pattern を grep する。該当なければ **翻訳** がデフォルト

**Tier C 例**:

| カテゴリ | 英語維持 | カタカナ化 |
| --- | --- | --- |
| デバイス / モバイル | simulator / emulator / device | スマートフォン / タブレット |
| Web / ネットワーク | web / app / proxy / tunnel / endpoint | ブラウザー / サーバー |
| 認証 / セキュリティ | authentication / authorization / token / certificate | セッション |
| CI/CD | pipeline / repository / integration / middleware / callback | ビルド（日本語定着）/ デプロイ |
| 開発ツール | plugin / debugger / breakpoint / localhost / timeout / override | エディター（日本語定着） |
| 外部通知 | webhook / email / inbox / payload | — |

**運用ルール**:

- 新しい一般 IT 用語を英語維持したい場合は、[INVARIANT_TOKENS.md](./INVARIANT_TOKENS.md) の narrow pattern に追加する
- 文脈限定で pattern を narrow に保つ（広 alternation 禁止、pattern あたり語数 ≤ 6-8）
- 追加時は `scripts/python/tests/test_glossary_mask.py` に inventory guard test を追加する

**false-positive 事例**（M1 T4 で除外済）:

- `browser version` / `major version` / `Add action` / `Add validation` は compound general であり、GLOSSARY に登録しない（一般 IT 英文の silent false-negative 源になる）

### 5.5 Source-first 翻訳パターン（Wave 2 確立）

2026-04-17 時点の Wave 2 (P2-2) で確立済の翻訳パターン一覧。各 pattern は `scripts/python/tests/test_clean_page_fixtures.py` の `CLEAN_PAGE_SLUGS` 内 sentinel slug で zero-drift として pin 済。canonical reference は PARITY_GUIDE §Wave 2 実績 pattern catalog と各 sentinel slug のコメント。

本 subsection は **既に確定したパターンの codification** であり、新規 mechanical exception / §5.3.N carve-out の提案経路ではない。翻訳作業中に未知 pattern を見つけた場合は §Source-first 例外の canonical registry (WRITING_GUIDE 冒頭) に従って reviewer gate を経由する。

#### パターン 1: Arrow-fusion（矢印プレフィックス段落融合）

EN 原文の `<p>Context. →<strong>To X:</strong></p>` は **1 段落**。JA で context と `**Xするには:**` を 2 段落に分割すると `segment-extra` 発火。`。\n→ **Xするには:**` soft-break で融合する。

```text
EN 原文:
<p>Use loops to repeat actions. →<strong>To configure a loop:</strong></p>

❌ NG (JA で 2 段落分離):
ループを使用すると、同じアクションを繰り返せます。

**ループを設定するには:**

✅ OK (soft-break 融合):
ループを使用すると、同じアクションを繰り返せます。
→ **ループを設定するには:**
```

EN に `<br />` がある場合は `。  \n→ **Xするには:**` (trailing 2-space + newline) で hard break を保持する。判別は EN snapshot の `grep -oE '<br /> →|\. →'` で。

Canonical sentinel: `editing-tests/editing-your-tests/editing-target-element-properties`

この hard break は EN が同一ブロック内に `<br />` を持つ場合に限る。EN が list item の間に独立した段落を置いている場合は `\` を使わず、空行で分離する（`WRITING_GUIDE.md` の「リスト」参照）。

#### パターン 2: Flat-list split（単一リストの複数分割）

EN の単一 `<ol>` / `<ul>` に orphan `<p>` + `<img>` / `<div class="note">` が interleave する場合、JA 側でリストを複数に分割し、sibling 要素をリスト外に出す。番号は EN の `<li value="N">` に合わせて手動指定する。これは mechanical exception (plan §5.2 #1) であり JA 独自構造の追加ではない（kind-multiset fingerprint 上で検知器が許容する既知 pattern）。

Canonical sentinel: `advanced-editing/deep-link-mobile` (ol 版) / `editing-tests/generating-a-random-value` (ol/ul interleave 版)

#### パターン 3: ASCII punctuation mirror（trailing punctuation 維持）

UI-term `<li>Username.</li>` / `<li>Access key.</li>` / `<li>Project token.</li>` 等の trailing `.` を JA で欠落させると `scoreSegmentMatch` の same-language penalty により score 0 に落ち、segment-untranslated が誤発火する。ASCII-only の UI-term は trailing punctuation を verbatim mirror する。

```text
❌ NG (JA で trailing punctuation 欠落):
- Username
- Access key

✅ OK (EN 通りに trailing dot を保持):
- Username.
- Access key.
```

Canonical sentinel: `integrations/visual-validation/lambdatest_integration`

#### パターン 4: URL token verbatim mirror（URL 文字列そのまま維持）

EN の URL token は JA で canonical domain に置換しない (MadCap redirect 経由の domain も含めて verbatim mirror)。`tokensInvariant` が URL 文字列一致を要求するため、`testmuai.com` (MadCap redirect, HTTP/2 200 OK で生きている) を `lambdatest.com` に置換すると segment-token-gap が発火する。

Canonical sentinel: `integrations/visual-validation/lambdatest_integration`

#### パターン 5: Broken-table-row paragraph mirror（broken 行 artifact の mirror）

EN MadCap Flare が吐く `<table>` 外 orphan `<p>|...|</p>` (broken row artifact) は、JA でも backslash-escaped paragraph (`\| ... \|`) で段落として mirror する。テーブル内に取り込まない。

```text
EN 原文 (table 外 orphan paragraph):
<p>|Column A|Column B|High|</p>

✅ OK (JA 側 backslash-escaped paragraph):
\| Column A \| Column B \| 高 \|
```

Canonical sentinel: `salesforce-testing/create-a-salesforce-test/use-agentic-test-automation-for-salesforce`

#### パターン 6: HTML `<table>` cell `<br />` mirror（セル内改行の保持）

EN `<td>` が `<br />` + nested `<p>` で複数行を包む場合、JA で ` / ` などのセパレータ文字に置換せず `<br />` をそのまま維持する (extractHtmlTableCells 経路との整合)。

```text
❌ NG (JA で ` / ` セパレータ):
<td>Cmd+C / Ctrl+C</td>

✅ OK (EN 通りに <br /> を保持):
<td>Cmd+C<br />Ctrl+C</td>
```

Canonical sentinel: `advanced-editing/keyboard-shortcut-step`

#### パターン 7: JA parent-category link（bare `index.htm` は親カテゴリへのリンク）

EN MadCap Flare の bare `<a href="index.htm">` は、そのページの親カテゴリ index を指す。パリティ checker は親カテゴリへ解決するため、JA にも同じ位置に親カテゴリへのリンク（`/docs/<親カテゴリ>`）を置く。リンクを除去してはならない。壊れた `<a href="index.htm/#/">` は UD-024 で `index.htm` に補正され、同じ規則で解決される。

Canonical sentinel: `salesforce-testing/create-a-salesforce-test/use-agentic-test-automation-for-salesforce`

#### パターン 8: Generic-English-residue translation（一般英語語は翻訳）

Testim UI / vendor name (Grid / Editor / VPN / IP / CLI / SauceLabs / BrowserStack 等) は英語維持、一般英語語 (browser version / hover / geolocation / site-to-site / executive 等) は JA 化する。判定は GLOSSARY Tier A/B (Testim 固有) + Tier C (closed-list 一般 IT 英語維持語) の登録有無。未登録 generic 語を「業界共通語」として英語維持することは禁止 (§5.4 参照)。

```text
❌ NG (generic 語を英語維持):
Hover した状態で geolocation を site-to-site で共有します。

✅ OK (generic 語を JA 化、Testim / vendor name は英語維持):
ホバーした状態で位置情報をサイト間で共有します。
(ただし「Testim Grid」「SauceLabs」「BrowserStack」「VPN」「IP」「CLI」は英語維持)
```

Canonical sentinel: `integrations/grid-management`

## 6. ナビゲーション構造の確認

### 6.1 公式サイトとの一致を確認

翻訳後、左サイドバーが公式サイトと同じ構造・順序になっているか確認してください：

1. **カテゴリの順序**: 公式サイトと同じ順番でカテゴリが表示される
2. **ページの順序**: 各カテゴリ内で公式サイトと同じ順番でページが表示される
3. **カテゴリ名**: 日本語化されているが、意味が正しく伝わる

**確認方法**:

```bash
npm run dev
```

ブラウザで http://localhost:4321 を開き、左サイドバーを公式サイト（https://docs.tricentis.com/testim/）と見比べてください。

## 7. 実装確認コマンド

### 7.1 ビルド確認

```bash
npm run build
```

エラーが無いことを確認してください。

### 7.2 開発サーバー起動

```bash
npm run dev
```

ブラウザで `http://localhost:4321` にアクセスして表示を確認。

### 7.3 メディアファイル確認

```bash
# メディアファイル数を確認
find public/images -type f \( -name "*.png" -o -name "*.jpg" -o -name "*.mp4" \) | wc -l

# メディアファイル一覧を確認
find public/images -type f \( -name "*.png" -o -name "*.jpg" -o -name "*.mp4" \) | sort

# フォルダ構造を確認
find public/images -type d | sort
```

### 7.4 Markdown ファイル確認

```bash
# カテゴリごとのファイル確認
ls -la src/content/docs/[category-folder]/

# 全ファイル一覧
find src/content/docs -name "*.md" | sort
```

## 8. 完成物のチェックリスト

翻訳完了前に以下を確認してください：

- [ ] ファイル名が元のURL slugと一致している
- [ ] ファイルが適切なカテゴリフォルダに配置されている
- [ ] frontmatter の必須項目（title, description, category, updated, sourceUrl）がすべて記載されている（order, keywords はオプション）
- [ ] description が日本語の要約になっており、`原文: URL` のようなプレースホルダになっていない
- [ ] カテゴリ名が日本語化されており、他のページと統一されている
- [ ] orderが `docs/SIDEBAR_URLS.md` と既存の数値帯に整合している
- [ ] **公式ページから画像URLを全て抽出した（コマンド実行結果を確認）**
- [ ] **抽出した画像URLの数を確認した（`wc -l`コマンドで件数チェック）**
- [ ] **コンテンツ画像とロゴ・アイコンを区別してダウンロードした**
- [ ] **画像の配置位置を公式ページと照合して確認した（開発者ツールまたはHTMLソース）**
- [ ] **各画像が適切な文脈（手順、説明文など）に配置されている**
- [ ] メディアファイル（画像・動画）が適切に配置されている
- [ ] **ダウンロードした画像ファイル名が短縮形式（7文字ハッシュ）になっている**
- [ ] メディアファイルが正しく表示される（相対パスが正確）
- [ ] 日本語として自然な表現になっている
- [ ] 原文の構造（見出し階層、段落）が維持されている
- [ ] 内部リンクが日本語版ページを指している（可能な場合）
- [ ] 内部リンクがパスベース `/docs/{folder}/{slug}` 形式である
- [ ] 外部リンクが正しく機能する
- [ ] 新規追加・大規模改稿した Callout が `:::` 記法で書かれている
- [ ] コードブロックにtitle属性が付与されている（必要な場合）
- [ ] ビルドエラーが発生しない
- [ ] メディアファイルの無いページにフォルダを作成していない

## 9. トラブルシューティング

### 9.0 画像のダウンロード漏れ

**原因**: 画像URLの抽出コマンドが不完全、または手動選択でミス

**解決策**:

```bash
# 1. 公式ページから全画像URLを抽出（漏れなし版）
curl -s "https://docs.tricentis.com/testim/content/{category}/[page-slug].htm" | \
  grep -oE 'https://files\.readme\.io/[a-zA-Z0-9_-]+\.(png|jpg|jpeg|gif|webp)' | \
  sort -u

# 2. 抽出した画像数を確認
curl -s "https://docs.tricentis.com/testim/content/{category}/[page-slug].htm" | \
  grep -oE 'https://files\.readme\.io/[a-zA-Z0-9_-]+\.(png|jpg|jpeg|gif|webp)' | \
  sort -u | wc -l
# 例: 13個の画像が見つかった

# 3. ダウンロードした画像数を確認
ls -1 public/images/[category]/[page-slug]/*.png | wc -l
# 例: 5個だけダウンロードされている → 8個が漏れている！

# 4. 不足分を特定
# 抽出したURLリストとダウンロード済みファイルを比較
curl -s "https://docs.tricentis.com/testim/content/{category}/[page-slug].htm" | \
  grep -oE 'https://files\.readme\.io/[a-zA-Z0-9_-]+\.(png|jpg|jpeg|gif|webp)' | \
  grep -v -E '(ProductLogoMark|favicon|bullet|info2x)' | \
  sort -u > expected.txt

ls -1 public/images/[category]/[page-slug]/*.png | \
  xargs -n1 basename | \
  sed -E 's/^([a-f0-9]{7})-/\1[a-f0-9]*-/' > downloaded.txt

# 不足しているファイルを確認し、個別にダウンロード
```

**予防策**:

- URLの抽出時に `src=` や引用符を含めない（HTMLタグ以外の場所にある画像も検出）
- 抽出結果の件数を必ず確認
- ダウンロード後、件数を再度確認

### 9.1 メディアファイルが表示されない

**原因**: ファイルパスが間違っている

**解決策**:

```markdown
# ✅ 正しい形式（先頭に / あり、カテゴリフォルダを含む）

![説明](/images/overview/page-slug/filename.png)
<video src="/images/recording-tests/page-slug/video.mp4"></video>

# ❌ 間違った形式（先頭に / が無い、またはカテゴリフォルダが無い）

![説明](images/page-slug/filename.png)
![説明](/images/page-slug/filename.png)
<video src="images/page-slug/video.mp4"></video>
```

### 9.2 ビルドエラー

**原因**: frontmatterのYAML形式が不正

**解決策**: YAML構文チェッカーで確認

- インデントは半角スペース2つ
- 文字列は `'` で囲む（特に日本語やコロン含む場合）
- 配列は `-` で記述

```yaml
# ✅ 正しい例
category: '概要'
keywords:
  - テスト自動化
  - Testim

# ❌ 間違った例（日本語が囲まれていない）
category: 概要
```

### 9.3 サイドバーに表示されない

**原因**: categoryまたはorderが未設定、またはフォルダ構造が間違っている

**解決策**:

1. frontmatterに以下を必ず含める：

```yaml
category: 'カテゴリ名'
order: 1001
sourceUrl: 'https://docs.tricentis.com/testim/content/{category}/example-slug.htm'
```

2. ファイルが適切なフォルダに配置されているか確認：

```bash
# ファイルの場所を確認
find src/content/docs -name "[filename].md"
```

### 9.4 サイドバーの順序が公式サイトと異なる

**原因**: `docs/SIDEBAR_URLS.md` の並び、または既存ファイルの数値帯と整合していない

**解決策**:

1. `docs/SIDEBAR_URLS.md` で対象カテゴリ内の掲載順を確認する
2. 同じカテゴリの既存ファイルを見て、使われている `order` の数値帯を確認する
3. 対象ページの `order` を近い値へ調整する

### 9.5 動画が再生されない

**原因**: ファイル形式がブラウザでサポートされていない

**解決策**: 複数フォーマットを提供する

```markdown
<video controls width="100%">
  <source src="/images/demo/video.mp4" type="video/mp4">
  <source src="/images/demo/video.webm" type="video/webm">
  お使いのブラウザは動画タグに対応していません。
</video>
```

## 10. 一括処理時の注意事項

複数のページを一度に翻訳する場合、以下の点に注意してください。

### 10.1 処理順序

```bash
# 推奨順序
1. 全ページのURL slugリストを作成
2. カテゴリごとにグループ化
3. 各ページごとに以下を実行：
   a. 画像URL抽出 → 件数確認
   b. フォルダ作成
   c. 画像ダウンロード＆短縮
   d. 画像配置位置の確認（開発者ツール）
   e. Markdownファイル作成
   f. 画像埋め込み
   g. ビルド確認
```

### 10.2 一括スクリプトの例

```bash
#!/bin/bash
# 複数ページを一括処理するスクリプト例

# ページリスト（各ページの sourceUrl をそのまま使用）
# sourceUrl は frontmatter から取得: grep '^sourceUrl:' src/content/docs/{slug}.md
source_urls=(
  "https://docs.tricentis.com/testim/content/overview/testim-overview/index.htm"
  "https://docs.tricentis.com/testim/content/overview/testim-automate.htm"
  "https://docs.tricentis.com/testim/content/getting-started/setting-up-your-account.htm"
)

for source_url in "${source_urls[@]}"; do
  # sourceUrl からパスベース slug を導出
  slug=$(echo "$source_url" | sed -E 's|.*/content/||; s|/index\.htm$||; s|\.htm$||')

  echo "========================================="
  echo "処理中: $slug ($source_url)"
  echo "========================================="

  # 1. 画像URL抽出（sourceUrl をそのまま使用 — .htm / index.htm の区別を保持）
  urls=$(curl -s "$source_url" | \
    grep -oE 'https://files\.readme\.io/[a-zA-Z0-9_-]+\.(png|jpg|jpeg|gif|webp)' | \
    grep -v -E '(ProductLogoMark|favicon|bullet|info2x)' | \
    sort -u)

  count=$(echo "$urls" | grep -c "^")
  echo "画像数: $count"

  if [ "$count" -eq 0 ]; then
    echo "⚠️  画像なし - スキップ"
    continue
  fi

  # 2. フォルダ作成（slug のベースネーム部分を使用）
  basename_slug="${slug##*/}"
  parent_dir="${slug%/*}"
  img_dir="public/images/$parent_dir/$basename_slug"
  mkdir -p "$img_dir"
  cd "$img_dir"

  # 3. ダウンロード＆短縮
  echo "$urls" | while read url; do
    [ -z "$url" ] && continue
    filename=$(basename "$url")

    if ! curl -sO "$url"; then
      echo "⚠️  ダウンロード失敗: $url"
      continue
    fi

    if [[ "$filename" =~ ^([a-fA-F0-9]{7})[a-fA-F0-9]{50,}(-.*) ]]; then
      short_name="${BASH_REMATCH[1]}${BASH_REMATCH[2]}"
      [ "$filename" != "$short_name" ] && mv "$filename" "$short_name"
      echo "✓ $short_name"
    else
      echo "✓ $filename"
    fi
  done

  cd - > /dev/null
  echo ""

  # 4. 次のページへ
  echo "⏳ 次は開発者ツールで画像配置位置を確認してください"
  echo ""
done

echo "✅ 全ての画像ダウンロードが完了しました"
```

### 10.3 一括処理時のチェックポイント

各ページ処理後、必ず以下を確認してください：

```bash
# 1. 画像数の確認
echo "抽出: $(curl -s "https://docs.tricentis.com/testim/content/$category/$slug.htm" | \
  grep -oE 'https://files\.readme\.io/[a-zA-Z0-9_-]+\.png' | \
  grep -v -E '(ProductLogoMark|favicon|bullet|info2x)' | wc -l)"

echo "ダウンロード: $(ls -1 public/images/$category/$slug/*.png 2>/dev/null | wc -l)"

# 2. ファイル名の確認（全て7文字ハッシュになっているか）
ls -1 public/images/$category/$slug/*.png | \
  grep -v -E '^[a-fA-F0-9]{7}-' && echo "⚠️  長いハッシュあり"

# 3. 重複チェック
find public/images -name "*.png" | sort | uniq -d
```

### 10.4 中断・再開のベストプラクティス

```bash
# 処理済みページをログに記録
processed_pages="processed.log"

# 処理完了時にログへ追加
echo "$slug:$category:$(date +%Y-%m-%d)" >> "$processed_pages"

# 再開時に未処理のページのみ実行
if grep -q "^$slug:" "$processed_pages" 2>/dev/null; then
  echo "スキップ: $slug (処理済み)"
  continue
fi
```

## 11. 今後の拡張と運用

### 11.1 新しいページを追加する場合

1. 公式サイトから翻訳対象のURLとカテゴリを確認
2. `docs/SIDEBAR_URLS.md` に対象URLがあり、掲載位置が正しいことを確認
3. 近いトピックのフォルダを選び、必要なら新しいフォルダを作成
4. このガイドに従ってファイルを作成
5. orderを該当セクションの既存レンジに合わせて設定
6. メディアファイルがあれば抽出・ダウンロード
7. ビルドして動作確認

**新しいカテゴリを追加する場合**:

```bash
# 1. カテゴリフォルダを作成
mkdir -p src/content/docs/[new-category-folder]

# 2. 最初のページを作成
touch src/content/docs/[new-category-folder]/[page-slug].md

# 3. frontmatterで新しいカテゴリ名と sourceUrl を設定
# category: '新しいカテゴリ名'
# order: 1001
# sourceUrl: 'https://docs.tricentis.com/testim/content/{category}/[page-slug].htm'
```

### 10.2 既存ページを更新する場合

1. 公式サイトで更新内容を確認
2. 該当するmdファイルを編集
3. `updated` フィールドを英語原文の更新日に合わせる（JA 編集日ではない）
4. 新しいメディアファイルがあれば追加ダウンロード
5. 削除されたメディアファイルがあれば削除

```bash
# 更新日の変更例（英語原文の更新日に追従）
updated: '2026-04-01'
```

### 10.3 カテゴリ順序の調整

公式サイトでカテゴリの順序が変更された場合、まず `docs/SIDEBAR_URLS.md` を更新し、その後で必要な `order` を見直してください。

**ヒント**: カテゴリ全体のorderを一括確認

```bash
# 特定カテゴリのorder一覧を確認
grep -h "^order:" src/content/docs/[category-folder]/*.md | sort
```

### 10.4 翻訳の一貫性を保つ

- 新しい技術用語が出た場合は、セクション5.2の用語統一表に追加
- 既存の翻訳と表現を統一（特にUI要素や固有名詞）
- 不明な用語は既存ファイルを検索して確認

```bash
# 既存ファイルから用語を検索
grep -r "Smart Locators" src/content/docs/
```

## 11. 参考情報

### 11.1 関連ファイル

- `src/content.config.ts` - コンテンツのスキーマ定義（frontmatter検証）
- `src/lib/docs.ts` - ドキュメント取得とナビゲーション構築ロジック
- `docs/SIDEBAR_URLS.md` - 翻訳対象URL、カテゴリ順、ページ順の正本
- `src/components/navigation/NavSidebar.astro` - サイドバーコンポーネント
- `.github/copilot-instructions.md` - プロジェクト全体の指針
- `WRITING_GUIDE.md` - Markdown記法と拡張機能のガイド

### 11.2 公式リソース

- **Testim 公式ドキュメント**: https://docs.tricentis.com/testim/
- **Testim 公式サイト**: https://www.testim.io/
- **メディアCDN**: https://files.readme.io/

### 11.3 開発リソース

- **Astro ドキュメント**: https://docs.astro.build/
- **Markdown ガイド**: https://www.markdownguide.org/
- **Remark プラグイン**: https://github.com/remarkjs/remark

---

このガイドに従うことで、一貫性のある高品質な日本語ドキュメントページを追加・運用できます。

**質問や問題が発生した場合**:

1. このガイドのトラブルシューティングセクションを確認
2. `WRITING_GUIDE.md`で記法を確認
3. 既存の翻訳済みファイルを参考にする
4. プロジェクトのIssueを作成して相談
