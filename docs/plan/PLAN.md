# Phase Plan — always-commit

## 目的

LLM コーディングセッション中の一時 Git スナップショットを管理する CLI（save / undo / redo / finish）。Claude Code の hook と連携し、npm で公開済み（v1.2.4 リリース完了）。

## Phase 一覧

いずれも既存の履歴・文書からの再構成である。

| Phase | 内容 | 状態 |
|---|---|---|
| Phase 1（再構成） | 初期設計と中核実装 | 完了 |
| Phase 2（再構成） | npm 公開と Claude Code 連携 | 完了 |
| Phase 3（再構成） | リリース済み製品としての反復改善 | 進行中 |

## 現在の Phase

Phase 3 のうち「v1.2.4 リリース後の後始末」。

## 現在の Phase の完了条件

- リリース PR #38 へのレビュー対応分（PR #39）が dev に取り込まれていること
- ローカル dev とリリース済み main が再同期していること

## 次の Phase への残件

- 上記の取り込み・再同期の後に残る改善候補の棚卸しと、次版の範囲確定

## 根拠（参照したプロジェクト文書）

- README.md
- docs/changelog/（リリース履歴）
- docs/design/（初期設計）
- package.json（version 1.2.4）
- PR #38（リリース）、PR #39（レビュー対応）
