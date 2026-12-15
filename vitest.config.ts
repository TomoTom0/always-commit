import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const configDir = dirname(fileURLToPath(import.meta.url));

export default defineConfig({
    test: {
        testTimeout: 60000,
        // src/ を直 import する unit test が test process の中で git を実行するため、
        // test/helpers.ts の sh() と同じ値を test process 自体の環境にも固定する
        env: {
            GIT_CONFIG_GLOBAL: join(configDir, 'test', 'fixtures', 'gitconfig-minimal'),
            GIT_CONFIG_NOSYSTEM: '1',
        },
    },
});
