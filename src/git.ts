import simpleGit, { type SimpleGit } from 'simple-git';
import { spawn } from 'child_process';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

let gitInstance: SimpleGit | null = null;

function getGitInstance(): SimpleGit {
    if (!gitInstance) {
        const agentRoot = process.env.CODING_AGENT_ROOT;
        if (agentRoot) {
            if (!existsSync(join(agentRoot, '.git'))) {
                throw new Error(`CODING_AGENT_ROOT is set but .git not found: ${agentRoot}`);
            }
            gitInstance = simpleGit(agentRoot);
        } else {
            gitInstance = simpleGit(process.cwd());
        }
    }
    return gitInstance;
}

const git: SimpleGit = new Proxy({} as SimpleGit, {
    get(_target, prop) {
        const instance = getGitInstance();
        const value = Reflect.get(instance, prop);
        return typeof value === 'function' ? value.bind(instance) : value;
    }
});

export const EMPTY_TREE = '4b825dc642cb6eb9a060e54bf8d69288fbee4904';

export async function commitAll(message: string, allowEmpty: boolean = false): Promise<string> {
    await git.add(['-A']);
    const options: any = allowEmpty ? { '--allow-empty': null } : {};
    if (await isCommitSigningEnabled()) {
        options['-S'] = null;
    }
    const result = await git.commit(message, undefined, options);
    return result.commit;
}

export async function isCommitSigningEnabled(): Promise<boolean> {
    try {
        const result = await git.raw(['config', '--bool', 'commit.gpgsign']);
        return result.trim() === 'true';
    } catch {
        return false;
    }
}

export async function hasChanges(): Promise<boolean> {
    const status = await git.status();
    return status.files.length > 0;
}

export async function resetHard(hash: string): Promise<void> {
    await git.reset(['--hard', hash]);
}

export async function resetMixed(hash: string): Promise<void> {
    await git.reset(['--mixed', hash]);
}

export async function stageAll(): Promise<void> {
    await git.add(['-A']);
}

export async function writeTree(): Promise<string> {
    const result = await git.raw(['write-tree']);
    return result.trim();
}

export async function getCurrentHead(): Promise<string> {
    const result = await git.revparse(['HEAD']);
    return result.trim();
}

export async function getParentHash(hash: string): Promise<string> {
    const result = await git.revparse([`${hash}^`]);
    return result.trim();
}

export async function isRootCommit(hash: string): Promise<boolean> {
    try {
        await git.revparse([`${hash}^`]);
        return false; // Has a parent, not a root commit
    } catch {
        return true; // No parent, is a root commit
    }
}

export interface CommitInfo {
    hash: string;
    parentHash: string;
    message: string;
    treeHash: string;
    date: string;
}

export async function getCommits(baseHash: string, headHash: string = 'HEAD'): Promise<CommitInfo[]> {
    // We need tree hash too. simple-git log might not give it by default.
    // Let's use raw log for precision.

    // If baseHash is the empty tree (used for root commits), get all commits from HEAD
    const range = baseHash === EMPTY_TREE ? headHash : `${baseHash}..${headHash}`;

    const rawLog = await git.raw([
        'log',
        '--pretty=format:%H|%P|%T|%cd|%s',
        '--date=format:%Y-%m-%d %H:%M:%S',
        range,
        '--reverse' // Oldest first
    ]);

    return parseGitLog(rawLog);
}

export async function commitTree(treeHash: string, parentHash: string, message: string): Promise<string> {
    const args = ['commit-tree', treeHash, '-p', parentHash, '-m', message];
    if (await isCommitSigningEnabled()) {
        args.push('-S');
    }
    const result = await git.raw(args);
    return result.trim();
}

export async function commitTreeOrphan(treeHash: string, message: string): Promise<string> {
    const args = ['commit-tree', treeHash, '-m', message];
    if (await isCommitSigningEnabled()) {
        args.push('-S');
    }
    const result = await git.raw(args);
    return result.trim();
}

export async function getTreeHash(ref: string = 'HEAD'): Promise<string> {
    const result = await git.raw(['rev-parse', `${ref}^{tree}`]);
    return result.trim();
}

export async function updateRef(ref: string, commitHash: string): Promise<void> {
    await git.raw(['update-ref', ref, commitHash]);
}

export async function getCurrentBranch(): Promise<string> {
    const result = await git.revparse(['--abbrev-ref', 'HEAD']);
    return result.trim();
}
export async function getLog(maxCount: number = 100): Promise<CommitInfo[]> {
    const rawLog = await git.raw([
        'log',
        '--pretty=format:%H|%P|%T|%cd|%s',
        '--date=format:%Y-%m-%d %H:%M:%S',
        `-n ${maxCount}`
    ]);

    return parseGitLog(rawLog);
}

function parseGitLog(rawLog: string): CommitInfo[] {
    if (!rawLog.trim()) return [];

    return rawLog.split('\n').map(line => {
        const [hash, parentHash, treeHash, date, ...messageParts] = line.split('|');
        return {
            hash: hash || '',
            parentHash: (parentHash || '').split(' ')[0] || '',
            treeHash: treeHash || '',
            date: date || '',
            message: messageParts.join('|')
        };
    });
}

export async function getGitRoot(): Promise<string> {
    const result = await git.revparse(['--show-toplevel']);
    return result.trim();
}

export async function checkCommitExists(hash: string): Promise<boolean> {
    try {
        await git.catFile(['-e', hash]);
        return true;
    } catch {
        return false;
    }
}

const ALCOM_MARKER = '--alcom--';
// findBaseCommit が 1 回の git log で読む commit 数。snapshot がこれを超えて連続する場合は page を送って続行する
const BASE_SCAN_PAGE_SIZE = 500;
const FIELD_SEPARATOR = '\x1f';

export function isAlcomCommit(message: string): boolean {
    // snapshot は常に subject 行が marker で始まる形で作られる（save を参照）。
    // subject の途中や本文に marker を含むだけの commit（例: GitHub の squash-merge が本文に
    // commit 一覧 `* --alcom-- ...` を載せる場合）は snapshot ではない。
    return message.startsWith(ALCOM_MARKER);
}

export async function findBaseCommit(): Promise<string> {
    try {
        const startHash = await getCurrentHead();
        let skip = 0;
        // HEAD から first-parent で遡り、subject 行が marker で始まらない最初の commit を base にする。
        // `git log --grep` は本文にもマッチするため使わない（isAlcomCommit と同じ判定に寄せる）。
        while (true) {
            const rawLog = await git.raw([
                'log',
                '--first-parent',
                `--format=%H${FIELD_SEPARATOR}%s`,
                `-n ${BASE_SCAN_PAGE_SIZE}`,
                `--skip=${skip}`,
                startHash,
            ]);
            const lines = rawLog.split('\n').filter(line => line.length > 0);
            if (lines.length === 0) return EMPTY_TREE; // すべての commit が snapshot
            for (const line of lines) {
                const separatorIndex = line.indexOf(FIELD_SEPARATOR);
                const hash = separatorIndex === -1 ? line : line.slice(0, separatorIndex);
                const subject = separatorIndex === -1 ? '' : line.slice(separatorIndex + 1);
                if (!isAlcomCommit(subject)) return hash;
            }
            skip += lines.length;
        }
    } catch {
        return EMPTY_TREE;
    }
}

export async function findLatestAlcomSession(): Promise<CommitInfo[]> {
    try {
        const base = await findBaseCommit();
        const headHash = await getCurrentHead();
        if (base === headHash) return [];
        return await getCommits(base, headHash);
    } catch {
        return [];
    }
}

export interface DiffEntry {
    path: string;
    added: number;
    deleted: number;
}

export async function getDiffStat(): Promise<DiffEntry[]> {
    const status = await git.status();
    if (status.files.length === 0) return [];

    // Use EMPTY_TREE when HEAD does not exist (e.g., before the first commit).
    const hasHead = await git.revparse(['HEAD']).then(() => true).catch(() => false);
    const rawDiff = await git.raw(['diff', '--numstat', hasHead ? 'HEAD' : EMPTY_TREE]);

    const entries = new Map<string, DiffEntry>();

    for (const line of rawDiff.trim().split('\n').filter(Boolean)) {
        const [addStr, delStr, filePath] = line.split('\t');
        const added = addStr === '-' ? 0 : parseInt(addStr, 10);
        const deleted = delStr === '-' ? 0 : parseInt(delStr, 10);
        const existing = entries.get(filePath);
        if (existing) {
            existing.added += added;
            existing.deleted += deleted;
        } else {
            entries.set(filePath, { path: filePath, added, deleted });
        }
    }

    // Untracked files won't appear in diff; read their line counts.
    const gitRoot = await getGitRoot();
    const untrackedFiles = [...status.not_added, ...status.created].filter(f => !entries.has(f));
    await Promise.all(untrackedFiles.map(async (f) => {
        let added = 0;
        try {
            const content = await readFile(join(gitRoot, f), 'utf-8');
            if (content.length > 0) {
                added = content.split('\n').length - (content.endsWith('\n') ? 1 : 0);
            }
        } catch { /* binary or unreadable — leave as 0 */ }
        entries.set(f, { path: f, added, deleted: 0 });
    }));

    return Array.from(entries.values());
}

export async function getDiffNameStatus(from: string, to: string): Promise<string[]> {
    const result = await git.raw(['diff', '--name-status', from, to]);
    return result.trim().split('\n').filter(Boolean);
}

export async function isAncestor(ancestor: string, descendant: string = 'HEAD'): Promise<boolean> {
    return new Promise((resolve, reject) => {
        const proc = spawn('git', ['merge-base', '--is-ancestor', ancestor, descendant], {
            stdio: 'ignore'
        });
        proc.on('error', reject);
        proc.on('close', (exitCode) => {
            resolve(exitCode === 0);
        });
    });
}
