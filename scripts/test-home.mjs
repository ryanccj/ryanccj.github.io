import { spawnSync } from 'node:child_process'
import { mkdtemp, readdir, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(__dirname, '..')
const homeLibDir = path.join(repoRoot, 'lib', 'home')

async function collectTestFiles(dir) {
  const entries = await readdir(dir, { withFileTypes: true })
  const files = []
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      files.push(...(await collectTestFiles(fullPath)))
    } else if (entry.isFile() && entry.name.endsWith('.test.ts')) {
      files.push(fullPath)
    }
  }
  return files.sort()
}

async function main() {
  const testFiles = await collectTestFiles(homeLibDir)
  if (testFiles.length === 0) {
    console.error('No test files found under lib/home/')
    process.exit(1)
  }

  const tempDir = await mkdtemp(path.join(os.tmpdir(), 'blog-home-tests-'))
  try {
    const compiledFiles = []
    for (const testFile of testFiles) {
      const relPath = path.relative(homeLibDir, testFile)
      const outName = relPath.replace(/\.test\.ts$/, '.test.mjs').replaceAll(path.sep, '__')
      const outfile = path.join(tempDir, outName)

      await build({
        entryPoints: [testFile],
        outfile,
        bundle: true,
        format: 'esm',
        platform: 'node',
        target: 'node20',
        sourcemap: 'inline',
        external: ['node:*'],
        alias: {
          '@/lib': path.join(repoRoot, 'lib'),
          '@/components': path.join(repoRoot, 'components'),
          '@/data': path.join(repoRoot, 'data'),
        },
      })

      compiledFiles.push(outfile)
    }

    const result = spawnSync(process.execPath, ['--test', ...compiledFiles], {
      stdio: 'inherit',
      cwd: repoRoot,
    })

    process.exitCode = result.status ?? 1
  } finally {
    await rm(tempDir, { recursive: true, force: true })
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
