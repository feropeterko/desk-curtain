// SPDX-License-Identifier: GPL-2.0-or-later
// Minimal test runner: gjs -m tests/gjs/run.js
import System from 'system';

const files = ['stateMachine', 'windowSnapshot', 'config', 'protocol', 'cli', 'cursorPlacement', 'primaryMonitor']
    .map(n => `./test_${n}.js`);
let failed = 0, passed = 0;
for (const f of files) {
    let mod;
    try {
        mod = await import(f);
    } catch (e) {
        print(`ERROR loading ${f}: ${e}`);
        failed++;
        continue;
    }
    for (const [name, fn] of Object.entries(mod)) {
        if (!name.startsWith('test_')) continue;
        try {
            await fn();
            passed++;
        } catch (e) {
            failed++;
            print(`FAIL ${f} ${name}: ${e.message}\n${e.stack}`);
        }
    }
}
print(`gjs: ${passed} passed, ${failed} failed`);
System.exit(failed ? 1 : 0);
