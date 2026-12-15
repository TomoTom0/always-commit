import { test, expect } from 'vitest';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { alcom, alcomOrThrow, gitInit, shOrThrow } from './helpers';

// GitHub の squash-merge が作る commit と同じ構造:
//   subject = PR title、本文 = commit 一覧（`* <commit subject>` の箇条書き）。
//   PR branch に alcom の snapshot commit が残っていた場合、本文に `* --alcom-- ...` 行が含まれる。
const PR_TITLE = 'feat: secret/non-secret config split (TASK-263/264) (#62)';
const PR_BODY = [
    '* --alcom-- 261113-132850',
    '',
    '* feat: real work',
    '',
    'Co-authored-by: Sandbox <sandbox@example.com>',
].join('\n');

// marker を含む message の commit は生の git commit で作らず plumbing で作る
// （commit-tree / update-ref は hook を通らないため、実行環境の commit-msg hook に依存しない）
function commitTree(cwd: string, tree: string, parent: string, messages: string[]): string {
    const messageArgs = messages.flatMap(message => ['-m', message]);
    return shOrThrow('git', ['commit-tree', tree, '-p', parent, ...messageArgs], { cwd }).stdout.trim();
}

function advanceHead(cwd: string, commit: string): void {
    shOrThrow('git', ['update-ref', 'HEAD', commit], { cwd });
}

async function initRepo(prefix: string): Promise<string> {
    const tmpDir = await mkdtemp(join(tmpdir(), prefix));
    gitInit(tmpDir);
    await writeFile(join(tmpDir, 'base.txt'), 'base\n');
    shOrThrow('git', ['add', '-A'], { cwd: tmpDir });
    shOrThrow('git', ['commit', '-m', 'chore: initial'], { cwd: tmpDir });
    return tmpDir;
}

function headHash(cwd: string): string {
    return shOrThrow('git', ['rev-parse', 'HEAD'], { cwd }).stdout.trim();
}

function parentHash(cwd: string): string {
    return shOrThrow('git', ['rev-parse', 'HEAD^'], { cwd }).stdout.trim();
}

function headTree(cwd: string): string {
    return shOrThrow('git', ['rev-parse', 'HEAD^{tree}'], { cwd }).stdout.trim();
}

// 親を 1 つだけ持つ（= GitHub の squash-merge と同じ親構造）commit を現在の working tree の内容で作る
async function createSquashMergeLikeCommit(cwd: string): Promise<string> {
    await writeFile(join(cwd, 'pr62.txt'), 'pr62\n');
    shOrThrow('git', ['add', '-A'], { cwd });
    const tree = shOrThrow('git', ['write-tree'], { cwd }).stdout.trim();
    const commit = commitTree(cwd, tree, headHash(cwd), [PR_TITLE, PR_BODY]);
    advanceHead(cwd, commit);
    return commit;
}

test('squash-merge commit with --alcom-- lines in its body is not treated as a snapshot', async () => {
    const tmpDir = await initRepo('alcom-squash-body-');
    try {
        await createSquashMergeLikeCommit(tmpDir);

        const log = alcomOrThrow(['log'], tmpDir);
        expect(log.stdout.trim()).toBe('');

        const status = alcomOrThrow(['status', '--short'], tmpDir);
        expect(status.stdout.trim()).toBe('No changes.');

        const finishDry = alcomOrThrow(['-d', 'finish', 'feat: new work'], tmpDir);
        expect(finishDry.stdout).toContain('Would commit changes with message');
        expect(finishDry.stdout).not.toContain('Would squash');

        const undoDry = alcom(['-d', 'undo'], tmpDir);
        expect(undoDry.code).not.toBe(0);
        expect(undoDry.stderr).toContain('No snapshots to undo');
    } finally {
        await rm(tmpDir, { recursive: true, force: true });
    }
});

test('finish without save creates a regular commit on top of the squash-merge commit', async () => {
    const tmpDir = await initRepo('alcom-squash-body-finish-');
    try {
        const squash = await createSquashMergeLikeCommit(tmpDir);
        // PreToolUse の git switch guard と同じ条件（alcom log を先に実行して session を再構築する）
        alcomOrThrow(['log'], tmpDir);

        await writeFile(join(tmpDir, 'new_work.txt'), 'work\n');
        alcomOrThrow(['finish', 'feat: new work'], tmpDir);

        expect(parentHash(tmpDir)).toBe(squash);
        // 置き換わらずに元の commit message が履歴に残っていること
        const message = shOrThrow('git', ['log', '-1', '--pretty=%B', squash], { cwd: tmpDir }).stdout;
        expect(message).toContain(PR_TITLE);
        expect(message).toContain('* --alcom-- 261113-132850');
    } finally {
        await rm(tmpDir, { recursive: true, force: true });
    }
});

test('finish keeps the squash-merge commit as parent when snapshots sit on top of it', async () => {
    const tmpDir = await initRepo('alcom-squash-body-snapshots-');
    try {
        const squash = await createSquashMergeLikeCommit(tmpDir);

        await writeFile(join(tmpDir, 'snap1.txt'), '1\n');
        alcomOrThrow(['save', 'snap 1'], tmpDir);
        await writeFile(join(tmpDir, 'snap2.txt'), '2\n');
        alcomOrThrow(['save', 'snap 2'], tmpDir);

        // session を git 履歴から再構築する（alcom log は状態ファイルを組み直す）
        const log = alcomOrThrow(['log'], tmpDir);
        const logLines = log.stdout.trim().split('\n').filter(line => line.length > 0);
        expect(logLines).toHaveLength(2);
        expect(log.stdout).not.toContain(PR_TITLE);

        const finishDry = alcomOrThrow(['-d', 'finish', 'feat: done'], tmpDir);
        expect(finishDry.stdout).toContain(`Would squash ${squash}`);

        const diff = alcomOrThrow(['diff', '--name-only'], tmpDir);
        expect(diff.stdout).toContain('snap1.txt');
        expect(diff.stdout).toContain('snap2.txt');
        expect(diff.stdout).not.toContain('pr62.txt');

        const baseHash = alcomOrThrow(['base-hash'], tmpDir);
        expect(baseHash.stdout.trim()).toBe(squash);

        alcomOrThrow(['finish', 'feat: done'], tmpDir);
        expect(parentHash(tmpDir)).toBe(squash);
    } finally {
        await rm(tmpDir, { recursive: true, force: true });
    }
});

test('session rebuilt before the first save does not pull the squash-merge commit into the session', async () => {
    const tmpDir = await initRepo('alcom-squash-body-rebuilt-');
    try {
        const squash = await createSquashMergeLikeCommit(tmpDir);

        // clean な HEAD（squash-merge commit）で alcom log が先に走る
        alcomOrThrow(['log'], tmpDir);
        await writeFile(join(tmpDir, 'snap1.txt'), '1\n');
        alcomOrThrow(['save', 'snap 1'], tmpDir);

        alcomOrThrow(['finish', 'feat: done'], tmpDir);
        expect(parentHash(tmpDir)).toBe(squash);
    } finally {
        await rm(tmpDir, { recursive: true, force: true });
    }
});

test('marker at the start of a body line is not treated as a snapshot', async () => {
    const tmpDir = await initRepo('alcom-body-line-');
    try {
        // empty commit (tree は HEAD と同じ)。本文の行頭に marker がある通常の commit
        const commit = commitTree(tmpDir, headTree(tmpDir), headHash(tmpDir), [
            'docs: describe snapshot marker',
            'Example:\n\n--alcom-- 261113-132850\n',
        ]);
        advanceHead(tmpDir, commit);

        const log = alcomOrThrow(['log'], tmpDir);
        expect(log.stdout.trim()).toBe('');

        const finishDry = alcomOrThrow(['-d', 'finish', 'docs: follow-up'], tmpDir);
        expect(finishDry.stdout).toContain('Would commit changes with message');
        expect(finishDry.stdout).not.toContain('Would squash');
    } finally {
        await rm(tmpDir, { recursive: true, force: true });
    }
});

test('a commit whose subject merely contains the marker is not treated as a snapshot', async () => {
    const tmpDir = await initRepo('alcom-subject-contains-');
    try {
        const initial = headHash(tmpDir);
        const manual = commitTree(tmpDir, headTree(tmpDir), initial, ['docs: mention --alcom-- marker in subject']);
        advanceHead(tmpDir, manual);
        expect(manual).not.toBe(initial);

        // clean な HEAD: session ではない
        const log = alcomOrThrow(['log'], tmpDir);
        expect(log.stdout.trim()).toBe('');
        const finishDry = alcomOrThrow(['-d', 'finish', 'docs: follow-up'], tmpDir);
        expect(finishDry.stdout).toContain('Would commit changes with message');
        expect(finishDry.stdout).not.toContain('Would squash');

        // その上に snapshot を置いた場合: base はこの手動 commit
        await writeFile(join(tmpDir, 'snap1.txt'), '1\n');
        alcomOrThrow(['save', 'snap 1'], tmpDir);
        alcomOrThrow(['log'], tmpDir); // session を git 履歴から再構築する

        const squashDry = alcomOrThrow(['-d', 'finish', 'feat: done'], tmpDir);
        expect(squashDry.stdout).toContain(`Would squash ${manual}`);

        alcomOrThrow(['finish', 'feat: done', '--append'], tmpDir);
        expect(parentHash(tmpDir)).toBe(manual);
        const message = shOrThrow('git', ['log', '-1', '--pretty=%B'], { cwd: tmpDir }).stdout;
        expect(message).toContain('feat: done');
        expect(message).toContain('- snap 1');
        expect(message).not.toContain('docs: mention --alcom-- marker in subject');
    } finally {
        await rm(tmpDir, { recursive: true, force: true });
    }
});

test('more consecutive snapshots than one scan page still resolve the base', async () => {
    const tmpDir = await initRepo('alcom-many-snapshots-');
    try {
        const initial = headHash(tmpDir);
        // 1 page (500) を超える数の snapshot commit を plumbing で作る（save を 505 回呼ぶと遅いため）。
        // tree は初期 commit と同じで、親を 1 つずつつなぎ、最後に HEAD を 1 度だけ進める
        const tree = headTree(tmpDir);
        let parent = initial;
        for (let i = 0; i < 505; i++) {
            parent = commitTree(tmpDir, tree, parent, [`--alcom-- ${i}`]);
        }
        advanceHead(tmpDir, parent);

        const baseHash = alcomOrThrow(['base-hash'], tmpDir);
        expect(baseHash.stdout.trim()).toBe(initial);
    } finally {
        await rm(tmpDir, { recursive: true, force: true });
    }
});

test('a history made only of snapshots still resolves to the empty tree', async () => {
    const tmpDir = await mkdtemp(join(tmpdir(), 'alcom-only-snapshots-'));
    try {
        gitInit(tmpDir);
        await writeFile(join(tmpDir, 'file1.txt'), '1\n');
        alcomOrThrow(['save', 'first save'], tmpDir);
        await writeFile(join(tmpDir, 'file2.txt'), '2\n');
        alcomOrThrow(['save', 'second save'], tmpDir);
        await rm(join(tmpDir, '.git', 'always-commit.json'), { force: true });

        const baseHash = alcomOrThrow(['base-hash'], tmpDir);
        expect(baseHash.stdout.trim()).toBe('4b825dc642cb6eb9a060e54bf8d69288fbee4904');
    } finally {
        await rm(tmpDir, { recursive: true, force: true });
    }
});
