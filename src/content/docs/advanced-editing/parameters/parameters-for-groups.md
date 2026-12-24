---
title: グループのパラメーター
description: グループへパラメーターを渡して再利用性を高める方法
category: 高度な編集
order: 5042
updated: '2025-09-22'
sourceUrl: 'https://docs.tricentis.com/testim/content/advanced-editing/parameters/parameters-for-groups.htm'
keywords:
  - Testim
  - グループ
  - パラメーター
  - 再利用
  - スコープ
  - ローカルスコープ
  - 共有ステップ
  - テスト自動化
---

[グループ](/docs/editing-tests/groups) にはパラメーター（テストステップへ値を渡すための変数）を含められます。ログインの例なら、ユーザー名やパスワードをパラメーター化して、registered_user／guest など異なる組み合わせを切り替えられます。

グループが複数テストで共有されている場合、グループのパラメーターは各テストで参照でき、テストごとに値だけを設定すれば再利用できます。グループへの追加方法は、[ステッププロパティパネルのパラメーター](/docs/advanced-editing/parameters/parameters-in-custom-javascript-steps) と同様です。まず[グループを作成](/docs/editing-tests/groups)し、パラメーターを追加して、グループ内の対象ステップに割り当て、値を設定します。

## パラメーターのスコープ

グループで定義したパラメーターは、そのグループ内で有効です。共有グループなら、同じ共有グループを使う複数テストにまたがって参照できます。\
グループで作成したパラメーターは「ローカルスコープ」とみなされ、同スコープまたはより狭いスコープの同名パラメーターで上書き可能です（例: テストスコープの値はローカルスコープで上書き可能）。

:::warning{title="共有パラメーター"}
共有グループ／共有ステップでは、パラメーター定義は共有されますが、値は共有されません。共有元からの削除は全使用箇所に波及し、元に戻せません。
:::

## グループにパラメーターを追加する

**グループにパラメーターを追加するには:**

1. [グループ](/docs/editing-tests/groups) の手順でグループを作成します（例: Login group）。
2. グループの**プロパティを表示**アイコンをクリックします。
3. **Params** 横の **+** をクリックし、**JS** を選択します。

![JS パラメーターの追加](/images/parameters/parameters-for-groups/8e504bc-paramsjs.PNG)

4. **編集**アイコンからパラメーター名を設定します（"param" を置き換え）。

![パラメーター名の編集](/images/parameters/parameters-for-groups/0d72468-edit.png)

パラメーター名の下の欄に値を入力します。文字列はクォートで囲みます（例: 'guest'）。この値はこのテスト内のみで有効です。

5. 追加のパラメーターも同様に設定します（ステップ 4 を繰り返します）。

![パラメーター設定例](/images/parameters/parameters-for-groups/4c19442-example.PNG)

6. **保存** → **OK** をクリックします。

## グループ内の各ステップに割り当てる

**グループ内ステップへパラメーターを割り当てるには:**

1. グループステップをダブルクリックして内部のステップを表示します。

:::warning{title="注意"}
共有グループの場合、変更が関連テストに適用される旨の確認が表示されます。
:::

2. パラメーターを割り当てたいステップを選択し、**プロパティを表示**をクリックします。例として **Set text** ステップに `username` を割り当てます。
3. **プロパティ**パネルの **Text to assign** を、静的値からパラメーター名（例: username）に変更します。

![パラメーターの割り当て](/images/parameters/parameters-for-groups/a5856f1-texttoassign.png)

4. ステップ 1〜3 を繰り返して、他のステップにもパラメーターを割り当てます。例として **Set password** ステップに `password` を割り当てます。
5. **保存** → **OK** をクリックします。

これで完了です。\
グループ本体を変更せずに、値だけを変えて他テストで再利用できます。

## パラメーター付きグループを再利用する

**再利用手順:**

1. [グループの再利用](/docs/editing-tests/groups) の手順で別テストに追加します。関連ステップへの割り当ては維持され、値のみ未設定の状態です。

![グループの追加](/images/parameters/parameters-for-groups/c3bace7-addinglogingroup.PNG)

2. グループの **Show Properties** アイコン（歯車）をクリックします。

パラメーターは存在しますが、値は未設定です。

![未設定のパラメーター](/images/parameters/parameters-for-groups/5ccad01-notassigned.png)

3. **Assign Now** ドロップダウンメニューから **JS** を選択します。
4. 空のフィールドに適切な値を入力します。文字列はクォートで囲みます。
5. 追加のパラメーターについても**ステップ 3〜4** を繰り返します。
6. **保存** → **OK**。
