import { spawnSync, type SpawnSyncOptions } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const helpersDir = dirname(fileURLToPath(import.meta.url));
export const ROOT = join(helpersDir, '..');
export const ALCOM_TS = join(ROOT, 'src', 'index.ts');
export const TSX = join(ROOT, 'node_modules', '.bin', 'tsx');

// test から起動する子 process の git に固定する、最小の global config (追跡される fixture)。
// 実行者の ~/.gitconfig (core.hooksPath、commit.gpgsign 等) や system の gitconfig を継承させない。
// 実 repo の commit / push には関係しない (test から起動する子 process だけの話)。
export const GITCONFIG_MINIMAL = join(helpersDir, 'fixtures', 'gitconfig-minimal');

/**
 * test から子 process を起動するときの env。
 * process.env と呼び出し側が渡した env を引き継いだうえで、隔離の 2 変数を最後に上書きする
 * (呼び出し側が誤って実行者の設定を渡しても隔離が勝つ)。
 * sh() を通らずに spawnSync 等を直接呼ぶときも、この戻り値を env に渡すこと。
 */
export function isolatedEnv(extra: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
    return {
        ...process.env,
        ...extra,
        GIT_CONFIG_GLOBAL: GITCONFIG_MINIMAL,
        GIT_CONFIG_NOSYSTEM: '1',
    };
}

export interface RunResult {
    stdout: string;
    stderr: string;
    code: number;
}

export function sh(cmd: string, args: string[], options: SpawnSyncOptions & { cwd: string }): RunResult {
    const result = spawnSync(cmd, args, { encoding: 'utf-8', ...options, env: isolatedEnv(options.env) });
    return {
        stdout: typeof result.stdout === 'string' ? result.stdout : '',
        stderr: typeof result.stderr === 'string' ? result.stderr : '',
        code: result.status ?? 1,
    };
}

export function shOrThrow(cmd: string, args: string[], options: SpawnSyncOptions & { cwd: string }): RunResult {
    const r = sh(cmd, args, options);
    if (r.code !== 0) {
        throw new Error(`${cmd} ${args.join(' ')} failed (code ${r.code}):\n${r.stderr}\n${r.stdout}`);
    }
    return r;
}

export function alcom(args: string[], cwd: string): RunResult {
    return sh(TSX, [ALCOM_TS, ...args], { cwd });
}

export function alcomOrThrow(args: string[], cwd: string): RunResult {
    return shOrThrow(TSX, [ALCOM_TS, ...args], { cwd });
}

export function gitInit(cwd: string): void {
    shOrThrow('git', ['init'], { cwd });
    shOrThrow('git', ['config', 'user.name', 'Test User'], { cwd });
    shOrThrow('git', ['config', 'user.email', 'test@example.com'], { cwd });
}
