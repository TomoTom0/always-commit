import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { isolatedEnv } from './helpers';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CLI = path.join(__dirname, '..', 'src', 'index.ts');
const TSX = path.join(__dirname, '..', 'node_modules', '.bin', 'tsx');

function runDocs(...args: string[]) {
    // docs command は git を実行しないが、sh() を通らずに直接起動する子 process にも隔離と同じ env を渡す
    return spawnSync(TSX, [CLI, 'docs', ...args], { encoding: 'utf-8', env: isolatedEnv() });
}

describe('docs command', () => {
    it('lists available topics when no argument given', () => {
        const result = runDocs();
        expect(result.status).toBe(0);
        expect(result.stdout).toContain('usage');
        expect(result.stdout).toContain('dev');
        expect(result.stdout).toContain('design');
    });

    it('shows usage documentation', () => {
        const result = runDocs('usage');
        expect(result.status).toBe(0);
        expect(result.stdout).toContain('always-commit');
        expect(result.stdout).toContain('save');
        expect(result.stdout).toContain('finish');
    });

    it('shows dev documentation', () => {
        const result = runDocs('dev');
        expect(result.status).toBe(0);
        expect(result.stdout).toContain('アーキテクチャ');
    });

    it('shows design documentation', () => {
        const result = runDocs('design');
        expect(result.status).toBe(0);
        expect(result.stdout).toContain('always-commit');
    });

    it('exits with error for unknown topic', () => {
        const result = runDocs('nonexistent-topic');
        expect(result.status).toBe(1);
        expect(result.stderr).toContain('Unknown topic');
    });
});
