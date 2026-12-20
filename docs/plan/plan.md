# Phase Plan — always-commit

## 目的

LLM コーディングセッション中の一時 Git スナップショットを管理する CLI（save / undo / redo / finish）。Claude Code の hook と連携し、npm で公開されている。

## この文書の位置づけ

この文書はプロジェクトの全 Phase（過去・現在・将来）を管理する記録である。各 Phase に状態・完了条件・根拠または残件を持ち、Phase の前進に合わせて更新する。Phase 構成はいずれも既存の履歴・文書からの再構成である（プロジェクト自身による Phase 定義の記録は無い）。

## Phase 1（再構成）: 初期設計と中核実装

- 状態: 完了
- 完了条件: save / undo / finish の中核仕様と実装が揃うこと
- 根拠: docs/design/init.md（中核仕様。変更不要と明記）、初期実装の履歴

## Phase 2（再構成）: npm 公開と Claude Code 連携

- 状態: 完了
- 完了条件: npm に公開され、Claude Code 連携（setup / docs コマンド、UserPromptSubmit hook による `alcom save --auto`）が使えること
- 根拠: docs/usage/agent-integration.md（hook 連携の定義）、npm 公開済みのパッケージ

## Phase 3（再構成）: リリース済み製品としての反復改善

- 状態: 進行中
- 完了条件: 継続的な改善フェーズであり、完了は版ごとのリリースで区切る。当面の節目の条件は、v1.2.4 リリース後の後始末が終わること — リリース PR #38 へのレビュー対応分（PR #39）が dev に取り込まれ、ローカル dev がリリース済み main と再同期していること
- 根拠（到達点）: tmp/RELEASE-REPORT.md — v1.2.4 はタグ push・GitHub リリース公開まで完了し、タグ対象 tree でテスト16ファイル／64件全件合格を確認済み。docs/changelog/unreleased.md は全節空（次版の変更はまだ積まれていない）
- 残件: PR #39 の dev 取り込み、ローカル dev と origin/main（v1.2.4 リリース済み）の再同期。その後の改善候補の棚卸しと次版の範囲確定は本 Phase 内で継続する

## 根拠（参照したプロジェクト文書）

- README.md / CLAUDE.md
- docs/design/init.md
- docs/usage/agent-integration.md
- docs/changelog/（unreleased と各版）
- tmp/RELEASE-REPORT.md
- PR #38（v1.2.4 リリース）、PR #39（レビュー対応）
