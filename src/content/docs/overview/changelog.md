---
title: 変更履歴
description: Testim の新機能、改善、廃止予定をまとめた変更履歴です。
category: Changelog
order: 501
updated: '2026-12-14'
sourceUrl: 'https://docs.tricentis.com/testim/content/overview/changelog.htm'
hideToc: true
keywords:
  - 変更履歴
  - 新機能
  - リリースノート
  - アップデート
---

Testim の最新情報をご覧ください。

### CLI からのプロジェクト管理

**追加** — 2026 年 12 月

Testim コマンドラインインターフェース（CLI）で、テストの実行に加えて、プロジェクトとテストを管理できるようになりました。パイプラインやスクリプトから、ブランチ、テスト、スイート、テストプラン、実行、結果、モバイルアプリを操作できます。詳細については、[CLI からプロジェクトを管理する](/docs/cli/manage-projects-from-the-cli)を参照してください。

### Sealights テストステージ統合 {#sealights-test-stage-integration}

**改善** — 2025 年 6 月

Sealights 統合に、CLI と Scheduler の両方でカスタムチームステージ名のサポートを追加しました。コマンドで `--sealights-test-stage [sealights-test-stage-name]` を使用してカスタムテストステージ名を指定できます。または、Scheduler 設定画面でカスタムテストステージ名を入力するだけです。

### Hidden Parameters が Resources に移動

**改善** — 2025 年 4 月

今後、Hidden Parameters は新しい **Resources** タブで確認・管理できます。この移動には Hidden Parameters を管理するための新しい機能も含まれており、テストの作成がよりシンプルになります。

### Secrets

**追加** — 2025 年 4 月

**Testim** に **Secrets** を導入しました。自動テストで機密値を簡単かつ安全に管理する方法です。

### マージ制御の強化 {#enhanced-merge-control}

**改善** — 2025 年 2 月

ブランチマージ機能を改善し、マージ対象をより細かく制御できるようにしました。マージブランチダイアログで、追加・変更されたテスト一覧の上部にチェックボックスを追加しました。このチェックボックスにより、ワンクリックですべてのテストを選択・選択解除できます。

### Fasten Your Seatbelts! Web テスト記録プロセスの最適化

**改善** — 2025 年 2 月

**要約** — 大規模で複雑なアプリケーションやテストをお使いの方には、大きな改善です！Web テスト記録プロセスを最適化しました。選択的かつ条件付きの DOM クローニングを実装し、不要な重複を回避してツリー変更を効率的に処理することで、複雑なアプリケーションでもパフォーマンスが向上しています。

### Labels の AND/OR オペランド

**改善** — 2025 年 2 月

Labels に基づいてリストをフィルタリングする際、フィルターとして使用するオペランドを選択できるようになりました。

## アーカイブ

**2024**

### PDF 実行レポートの生成（Generate PDF run report） {#generate-pdf-run-report}

**追加** — 2024 年 12 月

テスト実行の PDF レポートを生成できます。

### Testim Mobile の Enhanced Mode {#enhanced-mode-for-testim-mobile}

**追加** — 2024 年 11 月

Testim Mobile テスト用の Enhanced Mode を追加しました。

### Testim テストを Playwright コードとしてエクスポート

2024 年 9 月

Testim テストを Playwright コードとしてエクスポートできます。

### テストのクローン

2024 年 9 月

テストをクローンして再利用・変更できます。

### テスト入力後のキーボード非表示

2024 年 3 月

モバイルテストでテスト入力後にキーボードを非表示にする機能です。

**2023**

### Tricentis qTest および TestRail の Testim Mobile 向け統合

2023 年 12 月

qTest および TestRail の統合が Testim Mobile で利用可能になりました。

### テストステップ追加の合理化

2023 年 12 月

テストステップの追加プロセスを合理化しました。

### Virtual Mobile Grid のゼロフットプリントオーサリング

2023 年 11 月

Virtual Mobile Grid でゼロフットプリントオーサリングが可能になりました。

### Help Assistant

2023 年 11 月

新しい Help Assistant 機能を追加しました。

### コードレスメール検証

2023 年 11 月

テストでコードレスメール検証が利用可能になりました。

### 2023 年 10 月のアップデート

2023 年 11 月

各種アップデートと改善を実施しました。

### Testim Mobile の Virtual Mobile Grid {#virtual-mobile-grid-for-testim-mobile}

2023 年 10 月

Virtual Mobile Grid が Testim Mobile で利用可能になりました。

### Testim Mobile の機械学習ロケーター

2023 年 10 月

Testim Mobile 向けの機械学習ロケーターを追加しました。

### Tricentis Test Management for Jira 統合 — テストの一括作成とマッピング

2023 年 9 月

Tricentis Test Management for Jira でテストの一括作成とマッピングが可能になりました。

### ローカルエディター実行の表示

2023 年 8 月

ローカルエディター実行を表示できるようになりました。

### アプリケーション管理用パブリック REST API

2023 年 8 月

アプリケーション管理用のパブリック REST API を追加しました。

### Tricentis Device Cloud と Testim Mobile の統合

2023 年 8 月

Tricentis Device Cloud と Testim Mobile の統合を追加しました。

### IDE ライクなテストデバッグ

2023 年 7 月

IDE ライクなテストデバッグ体験を追加しました。

### Testim Mobile のグリッド上クイック実行

2023 年 7 月

Testim Mobile でグリッド上のクイック実行が可能になりました。

### Testim Mobile の Scheduler とテストプラン

2023 年 7 月

Testim Mobile で Scheduler とテストプランが利用可能になりました。

### テストレベルの Click Native 制御

2023 年 7 月

テストレベルでの Click Native 制御を追加しました。

### Testim Mobile の新しい統合と設定

2023 年 6 月

Testim Mobile 向けの新しい統合と設定を追加しました。

### Testim Mobile — Execute Driver Script ステップ

2023 年 6 月

Testim Mobile で Execute Driver Script ステップが利用可能になりました。

### エディター内検索

2023 年 5 月

エディター内検索機能を追加しました。

### ブランチのマージと Windows 11 オプション

2023 年 5 月

ブランチのマージ機能と Windows 11 オプションを追加しました。

### Testim Mobile の新機能とアップデート

2023 年 5 月

Testim Mobile 向けの新機能とアップデートを追加しました。

### アプリ内機能アナウンスメント

2023 年 5 月

アプリ内機能アナウンスメントを追加しました。

### リサイズ可能なプロパティパネル

2023 年 4 月

プロパティパネルのリサイズが可能になりました。

### Tricentis Test Management (TTM) for Jira との統合

2023 年 4 月

Tricentis Test Management (TTM) for Jira との統合を追加しました。

### セルフサービスのサブスクリプション使用量

2023 年 4 月

セルフサービスでサブスクリプション使用量を確認できるようになりました。

### ローカルエディター起動の Web 実行はカウント対象外

2023 年 3 月

ローカルエディターから起動した Web 実行はクォータのカウント対象外になりました。

### Testim Mobile — iOS および Android アプリサポート

2023 年 2 月

Testim Mobile で iOS および Android アプリのサポートを追加しました。

### Hooks Visualization

2023 年 2 月

Hooks Visualization 機能を追加しました。

**2022**

### IE 11 および Edge のサポート終了

**廃止** — 2022 年 10 月

2020 年 8 月に Microsoft が Edge Legacy ブラウザーのサポート終了を発表し、2021 年 3 月 9 日に終了しました。また、Internet Explorer (IE) 11 も 2022 年 6 月 15 日にサポートが終了しました。

### Testim Startup Promotion

2022 年 10 月

スタートアップ（従業員 20 名未満）が Pro 機能を無料で利用できる Testim Startup Promotion の新規申請を終了しました。既存の Startup プランユーザーには現時点で影響はありません。

### Testim for Salesforce の販売終了（End of Marketing） {#testim-for-salesforce-end-of-marketing}

2022 年 10 月

Testim for Salesforce の販売終了のお知らせです。

### 複数ユーザーの削除

**追加** — 2022 年 9 月

複数のユーザーを一括で削除できるようになりました。

### Scheduler の Test Plans

2022 年 9 月

Scheduler で Test Plans が利用可能になりました。

### フィルタービューの保存

2022 年 9 月

フィルタービューを保存できるようになりました。

### エディターでのカット＆ペースト

2022 年 8 月

エディターでカット＆ペーストが可能になりました。

### API ステップのフォームデータ

**追加** — 2022 年 8 月

API ステップでフォームデータが利用可能になりました。

### コンテキストヘルプガイド

**追加** — 2022 年 7 月

コンテキストヘルプガイド機能を追加しました。

### 結果の一括タグ付け

**追加** — 2022 年 6 月

結果の一括タグ付けが可能になりました。
