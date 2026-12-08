# 次期バージョン（未リリース）

## New Features

（変更内容をここに記載）

## Bug Fixes

- commit 本文に `--alcom--` 行を含む通常のコミット（GitHub の squash-merge が commit 一覧を本文に載せる場合など）を session snapshot と誤検出し、`alcom finish` の squash 対象になったり `alcom status` / `alcom diff` に PR 分の変更が表示されたりする問題を修正。snapshot の判定を「subject 行が `--alcom--` で始まる」ことに変更 (#40)

## Changes

（変更内容をここに記載）

## Performance

（変更内容をここに記載）

## Refactoring

（変更内容をここに記載）

## Repository Management

（変更内容をここに記載）

## Internal Improvements

（変更内容をここに記載）

## Known Issues

（変更内容をここに記載）
