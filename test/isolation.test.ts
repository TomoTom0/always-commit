import { beforeEach, afterEach, describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { ROOT, sh } from './helpers';

// test/helpers.ts (sh()) と vitest.config.ts (test.env) が GIT_CONFIG_GLOBAL に固定する、追跡される最小の global config。
// test が実行する git は、実行者の ~/.gitconfig (core.hooksPath、commit.gpgsign 等) を継承しない。
// 実 repo の commit / push には関係しない (test から起動する子 process だけの話)。
const FIXTURE = resolve(ROOT, 'test', 'fixtures', 'gitconfig-minimal');
const FIXTURE_USER_NAME = 'Sandbox User';

// 実行者の global 設定の代わりに差し込む sentinel。sh() を通した git からは見えないこと。
const SENTINEL_HOOKS_PATH = '/nonexistent/sentinel-hooks';
const SENTINEL_USER_NAME = 'SENTINEL_USER';

let originalGlobalConfig: string | undefined;

beforeEach(() => {
    originalGlobalConfig = process.env.GIT_CONFIG_GLOBAL;
});

afterEach(() => {
    // test の中で差し替えた GIT_CONFIG_GLOBAL は、成否によらず元に戻す
    if (originalGlobalConfig === undefined) {
        delete process.env.GIT_CONFIG_GLOBAL;
    } else {
        process.env.GIT_CONFIG_GLOBAL = originalGlobalConfig;
    }
});

async function writeSentinel(dir: string): Promise<string> {
    const sentinel = join(dir, 'sentinel-gitconfig');
    await writeFile(sentinel, [
        '[core]',
        `\thooksPath = ${SENTINEL_HOOKS_PATH}`,
        '[commit]',
        '\tgpgsign = true',
        '[user]',
        `\tname = ${SENTINEL_USER_NAME}`,
        '',
    ].join('\n'));
    process.env.GIT_CONFIG_GLOBAL = sentinel;
    return sentinel;
}

function globalGet(key: string, cwd: string) {
    return sh('git', ['config', '--global', '--get', key], { cwd });
}

describe('global gitconfig isolation', () => {
    it('points GIT_CONFIG_GLOBAL of child processes at the tracked fixture', () => {
        const r = sh('sh', ['-c', 'printf %s "$GIT_CONFIG_GLOBAL"'], { cwd: ROOT });
        expect(r.code).toBe(0);
        expect(r.stdout).not.toBe('');
        expect(r.stdout).toBe(FIXTURE);
        expect(existsSync(FIXTURE)).toBe(true);
    });

    it('passes GIT_CONFIG_NOSYSTEM=1 to child processes (system gitconfig is not inherited either)', () => {
        const r = sh('sh', ['-c', 'printf %s "$GIT_CONFIG_NOSYSTEM"'], { cwd: ROOT });
        expect(r.code).toBe(0);
        expect(r.stdout).toBe('1');
    });

    it('does not inherit the global config that GIT_CONFIG_GLOBAL of the test process points to', async () => {
        const tmpDir = await mkdtemp(join(tmpdir(), 'alcom-isolation-'));
        try {
            const sentinel = await writeSentinel(tmpDir);

            // 対照: sh() を通さずに起動すると sentinel が見える (= 差し替え自体は効いている)
            const control = spawnSync('git', ['config', '--global', '--get', 'user.name'], { cwd: tmpDir, encoding: 'utf-8' });
            expect(control.stdout.trim()).toBe(SENTINEL_USER_NAME);

            const hooksPath = globalGet('core.hooksPath', tmpDir);
            const gpgsign = globalGet('commit.gpgsign', tmpDir);
            const userName = globalGet('user.name', tmpDir);

            // core.hooksPath / commit.gpgsign は未設定 (exit 1・出力なし)。user.name は fixture の値
            expect(hooksPath.code).toBe(1);
            expect(hooksPath.stdout).toBe('');
            expect(gpgsign.code).toBe(1);
            expect(gpgsign.stdout).toBe('');
            expect(userName.code).toBe(0);
            expect(userName.stdout.trim()).toBe(FIXTURE_USER_NAME);

            for (const r of [hooksPath, gpgsign, userName]) {
                const output = r.stdout + r.stderr;
                expect(output).not.toContain(SENTINEL_HOOKS_PATH);
                expect(output).not.toContain(SENTINEL_USER_NAME);
                expect(output).not.toContain(sentinel);
            }
        } finally {
            await rm(tmpDir, { recursive: true, force: true });
        }
    });

    it('lets the isolation win over GIT_CONFIG_GLOBAL passed in options.env', async () => {
        const tmpDir = await mkdtemp(join(tmpdir(), 'alcom-isolation-'));
        try {
            const sentinel = await writeSentinel(tmpDir);
            const r = sh('git', ['config', '--global', '--get', 'user.name'], { cwd: tmpDir, env: { GIT_CONFIG_GLOBAL: sentinel } });
            expect(r.code).toBe(0);
            expect(r.stdout.trim()).toBe(FIXTURE_USER_NAME);
            expect(r.stdout + r.stderr).not.toContain(SENTINEL_USER_NAME);
        } finally {
            await rm(tmpDir, { recursive: true, force: true });
        }
    });

    it('keeps the other variables of process.env and options.env', () => {
        process.env.ALCOM_TEST_ENV_PROBE = 'from-process';
        try {
            const r = sh('sh', ['-c', 'printf %s "$ALCOM_TEST_ENV_PROBE/$ALCOM_TEST_ENV_OPTION"'], { cwd: ROOT, env: { ALCOM_TEST_ENV_OPTION: 'from-options' } });
            expect(r.code).toBe(0);
            expect(r.stdout).toBe('from-process/from-options');
        } finally {
            delete process.env.ALCOM_TEST_ENV_PROBE;
        }
    });

    // src/ を直 import する unit test は test process 自体の中で git を実行するため、
    // sh() を通らない経路も同じ値で固定されていること
    it('fixes the environment of the test process itself as well', () => {
        expect(process.env.GIT_CONFIG_GLOBAL).toBe(FIXTURE);
        expect(process.env.GIT_CONFIG_NOSYSTEM).toBe('1');
    });
});
