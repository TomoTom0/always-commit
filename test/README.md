# テスト構成

## テストランナー

- **vitest** で実行
- 実行コマンド: `pnpm test`（`vitest run` 相当）
- 個別実行: `pnpm test test/<ファイル名>.test.ts`
- タイムアウト: `vitest.config.ts` の `testTimeout: 60000` で全テスト共通設定（WSL2等での `tsx` 起動コスト吸収）

## ディレクトリ構成

```
test/
├── README.md                                 # このファイル：テスト構成と更新方針
├── helpers.ts                                # 共通ヘルパー（spawnSync ベースのalcom実行・git操作・global gitconfigの隔離）
├── fixtures/
│   └── gitconfig-minimal                     # test用の最小global config（sh() が GIT_CONFIG_GLOBAL に固定する）
├── setup.test.ts                             # setup コマンド（src/setup.ts 直import）
├── state.test.ts                             # 状態管理（src/state.ts 直import）
├── git.test.ts                               # gitユーティリティ（src/git.ts 直import: isAlcomCommit など）
├── docs.test.ts                              # docs コマンド
├── isolation.test.ts                         # global gitconfig の隔離（helpers.ts と vitest.config.ts による固定を確認）
└── verify_*.test.ts                          # 統合テスト（CLI経由で src/index.ts をtsxで実行）
```

## 命名規則

| パターン | 分類 | 対象 |
|---|---|---|
| `<unit>.test.ts` | ユニットテスト | `src/` の各モジュールを直接importしてテスト |
| `verify_<feature>.test.ts` | 統合テスト（E2E） | 一時gitリポジトリを作り、`tsx src/index.ts` 経由で実際のCLI挙動を検証 |

## 重要なテスト対象（必須）

- **finish コマンドのコミット構成** (`verify_git_rm`, `verify_merge_commit`, `verify_finish_*`)
  - `git rm` によるファイル削除が最終コミットに反映されること
  - マージコミット・多数スナップショットの圧縮が正しいこと
- **save --auto** (`verify_auto_message`)
  - 差分統計からコミットメッセージが正しく生成されること
- **undo / redo** (`verify_redo`, `verify_undo_message`)
  - 操作順序・出力メッセージ・スタック管理が正しいこと
- **状態管理** (`state.test.ts`)
  - `baseCommit` の更新・`undoStack` の整合性
- **setup** (`setup.test.ts`)
  - hookスクリプト配置・settings.json更新
- **リカバリ** (`verify_recovery`, `verify_advanced_recovery`)
  - git履歴からのセッション復元
- **snapshot 判定** (`verify_squash_merge_body`, `git.test`)
  - subject 行が `--alcom--` で始まるコミットのみを snapshot として扱うこと（本文に `--alcom--` 行を含む squash-merge commit 等を誤検出しないこと）
- **global gitconfig の隔離** (`isolation.test`)
  - `sh()` が起動する子 process と test process 自身の `GIT_CONFIG_GLOBAL` が `test/fixtures/gitconfig-minimal` に固定されていること

## テストヘルパー (`helpers.ts`)

- `sh(cmd, args, { cwd })` / `shOrThrow(...)`: 汎用spawnSyncラッパー
- `alcom(args, cwd)` / `alcomOrThrow(...)`: `tsx src/index.ts` を実行
- `gitInit(cwd)`: 一時gitリポジトリを初期化（user.name/email含む）
- `isolatedEnv(extra?)`: test から子 process を起動するときの env（下記「global gitconfig の隔離」参照）
- `GITCONFIG_MINIMAL`: 隔離に使う `test/fixtures/gitconfig-minimal` の絶対 path

統合テストでは必ず `mkdtemp` 等で一時ディレクトリを作り、終了時に削除すること。

### global gitconfig の隔離

test が実行する git は、実行者の `~/.gitconfig`（`core.hooksPath`、`commit.gpgsign` など）も `/etc/gitconfig` も継承しない。実行環境に依存しない再現性のある test にするためのもので、hook の回避ではない。

- `sh()` は起動するすべての子 process に `isolatedEnv()` を渡す。`process.env` と呼び出し側が渡した `options.env` を引き継いだうえで、次の 2 変数を最後に上書きする（呼び出し側が誤して実行者の設定を渡しても隔離が勝つ）
  - `GIT_CONFIG_GLOBAL`: `test/fixtures/gitconfig-minimal`（`[user]` の name / email は架空値、`[init] defaultBranch` のみ。実行者の設定は書かない）
  - `GIT_CONFIG_NOSYSTEM`: `1`
- `src/` を直 import する unit test は test process 自身の中で git を実行する（`state.test.ts` の `addCommit` など）ため、`vitest.config.ts` の `test.env` に同じ 2 変数を置く
- `sh()` を通らずに `spawnSync` 等を直接呼ぶときは `env: isolatedEnv(...)` を渡す（`isolation.test.ts` の対照のみ、sentinel が見えることを確かめるために意図的に隔離なしで起動する）
- 実行時に外から `GIT_CONFIG_GLOBAL` を指定する必要は無い
- 実 repo の commit / push には関係しない（test から起動する子 process だけに効く）

## テスト更新が必要なタイミング

| 変更内容 | 必要なテスト |
|---|---|
| 新しいコマンド・オプション追加 | `verify_<feature>.test.ts` 新規作成、`docs.test.ts` のトピック確認 |
| finish/save/undo/redo の挙動変更 | 対応する `verify_*.test.ts` の更新・追加 |
| 状態ファイル（`state.ts`）の構造変更 | `state.test.ts` の更新 |
| `src/setup.ts` の変更 | `setup.test.ts` の更新 |
| リカバリ・baseCommit探索ロジックの変更 | `verify_recovery`, `verify_advanced_recovery`, `verify_squash_merge_body`, `git.test`, `state.test.ts` の確認 |
| エラーメッセージ・出力フォーマットの変更 | `verify_output_improvements.test.ts` の更新 |
| `sh()` や子 process の起動方法の変更、`vitest.config.ts` の `test.env` の変更 | `isolation.test.ts` の確認 |

## 注意事項

1. **並列実行対応**: テストは `tmpdir()` で一意なディレクトリを使い、固定パスの競合を避けること（PR #5 で指摘）
2. **Node.js 互換性**: Bun固有APIは使わず `node:*` 標準モジュール / `child_process` を使用（PR #6 で移行）
3. **実際のgit操作**: `simple-git` をmockせず、一時リポジトリで実際のgitコマンドを扱う（本番挙動との乖離を防ぐため）
4. **global gitconfig の隔離**: test から git（や CLI）を起動するときは `sh()` を通すか `isolatedEnv()` を渡し、実行者の `~/.gitconfig` と `/etc/gitconfig` を継承させないこと（`isolation.test.ts` が固定を確認する。実 repo の commit / push には関係しない）
