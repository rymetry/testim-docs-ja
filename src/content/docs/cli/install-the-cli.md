---
title: CLI のインストール
description: npm パッケージとして提供される Testim CLI をインストールする方法と、最新バージョンに更新する方法を説明します。
category: Testim CLI
order: 13003
updated: '2026-12-14'
sourceUrl: 'https://docs.tricentis.com/testim/content/cli/install-the-cli.htm'
keywords:
  - Testim CLI
  - CLI インストール
  - npm
  - Node.js
  - アップデート
  - testim connect
---

Testim コマンドラインインターフェース（CLI）は、Node.js 上で動作する npm パッケージとして提供されています。このトピックでは、[CLI からテストを実行](/docs/running-tests/the-command-line-cli)できるように、CLI をインストールする方法を説明します。

## 始める前に

CLI は Node.js 上で動作するため、Node.js をインストールしておく必要があります。Testim は、[LTS およびサポート対象の Node.js バージョン](https://github.com/nodejs/Release/blob/main/README.md)をすべてサポートしています。コンポーネントのバージョンと後方互換性については、[CLI 前提条件](/docs/settings/cli-prerequisites)を参照してください。

## パッケージのインストール

Testim パッケージをインストールまたは最新バージョンに更新するには、以下のコマンドを実行します。

```shell
npm install -g @testim/testim-cli && testim connect
```
