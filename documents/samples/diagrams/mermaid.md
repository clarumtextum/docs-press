---
title: Mermaid
order: 1
---

# Mermaid

## フローチャート

`A{{六角形}}` は Vue の `{{ }}` と同じ文字を含む。

```mermaid
flowchart LR
  A{{六角形}} --> B[注文を受け付ける]
  B --> C{在庫はあるか}
  C -- ある --> D[在庫引当処理]
  C -- ない --> E[入荷待ち]
```

## 構文エラーのある図

この位置にエラーが表示され、前後の図とページは表示されること。

```mermaid
flowchart LR
  A --> 
  this is not mermaid -->>
```

## シーケンス図

```mermaid
sequenceDiagram
  participant 利用者
  participant API
  利用者->>API: POST /v1/orders
  API-->>利用者: 201 Created
```
