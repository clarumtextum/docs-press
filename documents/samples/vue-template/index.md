---
title: Vue テンプレートの対策の確認
---

# Vue テンプレートの対策の確認

VitePress は md を Vue のテンプレートとして扱う。次のものが、書いたとおりの文字として表示されることを確かめるためのサンプル（poc-plan.md の §4.6）。

## 地の文の二重の波かっこ

注文番号は {{ orderId }} に入る。計算の例は {{ 1 + 1 }}。閉じていないもの {{ も、波かっこ 1 つ { } も、そのまま表示する。

## 地の文のタグに見える文字列

型は <OrderId> で、要素は <order> と書く。閉じタグだけの </order> も、そのまま表示する。

<OrderId>

## インラインコード

`{{ orderId }}` と `<OrderId>`、Mermaid の六角形 `A{{六角形}}`。

## 見出しの中の {{ title }}

見出しにも書ける。

## 表の中

| 書き方 | 意味 |
|---|---|
| {{ orderId }} | 注文番号 |
| `{{ orderId }}` | 注文番号（コード） |
| <OrderId> | 型 |

## リンクの文字

[{{ orderId }} の説明](#地の文の二重の波かっこ)

## コードブロック

```text
{{ orderId }} <OrderId>
```

## HTML のタグ

HTML のタグは、HTML として表示する。<br>この行は改行のあとに続く。<strong>太字</strong>、<kbd>Ctrl</kbd>。

<details>
<summary>クリックで開く</summary>

中の {{ orderId }} もそのまま表示する。

</details>

<!-- HTML のコメントは表示しない -->
