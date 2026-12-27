import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// The 'obsidian' package ships types only; the app provides the module at
// runtime. Tests run the plugin against a small stub instead.
export default defineConfig({
    resolve: {
        alias: {
            obsidian: fileURLToPath(new URL('./tests/stubs/obsidian.ts', import.meta.url))
        }
    },
    test: {
        include: ['tests/**/*.test.ts']
    }
});
