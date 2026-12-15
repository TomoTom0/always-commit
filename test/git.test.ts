import { describe, it, expect } from 'vitest';
import { isAlcomCommit } from '../src/git';

describe('isAlcomCommit', () => {
    it('accepts subjects that start with the marker', () => {
        expect(isAlcomCommit('--alcom-- 261113-132850')).toBe(true);
        expect(isAlcomCommit('--alcom-- WIP: snapshot')).toBe(true);
        expect(isAlcomCommit('--alcom-- file.txt (+1/-0), other.txt (+2/-1)')).toBe(true);
    });

    it('rejects subjects that merely contain the marker', () => {
        expect(isAlcomCommit('docs: mention --alcom-- marker in subject')).toBe(false);
        expect(isAlcomCommit('feat: secret/non-secret config split (#62)')).toBe(false);
        expect(isAlcomCommit('')).toBe(false);
    });
});
