// Run with `npm test`: transpiles src/gpu.ts in memory and checks the GPU line parser.
const assert = require('assert')
const fs = require('fs')
const path = require('path')
const ts = require('typescript')

const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'gpu.ts'), 'utf8')
const js = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2019 } }).outputText
const mod = { exports: {} }
new Function('module', 'exports', js)(mod, mod.exports)
const { parseGpuLine, formatMiB } = mod.exports

// Real outputs captured from an NVIDIA server and an AMD amdgpu host.
assert.deepStrictEqual(parseGpuLine('x\nTABBY-GPU 1 0.0 161 16311 34 NVIDIA GeForce RTX 5060 Ti\n'), {
    count: 1, util: 0, memUsed: 161, memTotal: 16311, temp: 34, name: 'NVIDIA GeForce RTX 5060 Ti',
})
assert.deepStrictEqual(parseGpuLine('TABBY-GPU 2 55.5 2048 49152 71 AMD Radeon\r\n'), {
    count: 2, util: 55.5, memUsed: 2048, memTotal: 49152, temp: 71, name: 'AMD Radeon',
})
// No GPU on the host: count 0, no name.
assert.strictEqual(parseGpuLine('TABBY-GPU 0 0 0 0 0\n').count, 0)
// nvidia-smi present but timed out: no value, the cache keeps the previous one.
assert.strictEqual(parseGpuLine('TABBY-GPU-ERR\n'), null)
// Line still streaming in: not parsed yet.
assert.strictEqual(parseGpuLine('TABBY-GPU 1 12.0 100 200 4'), null)
assert.strictEqual(parseGpuLine('TABBY-STATS-START 1 2 3 4 5\n'), null)
// Util is clamped to 100.
assert.strictEqual(parseGpuLine('TABBY-GPU 1 140 1 2 3 x\n').util, 100)

assert.strictEqual(formatMiB(161), '161M')
assert.strictEqual(formatMiB(2048), '2.0G')
assert.strictEqual(formatMiB(16311), '16G')

console.log('gpu tests passed')
