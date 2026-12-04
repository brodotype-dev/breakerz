/**
 * changelog-collate.ts — fold docs/changelog/*.md fragments into CHANGELOG.md.
 *
 * Branches write a fragment instead of editing CHANGELOG.md, because every
 * branch editing the top of one file means every pair of branches conflicts.
 * See docs/changelog/README.md.
 *
 *   npm run changelog:collate            # preview
 *   npm run changelog:collate -- --write # apply, and delete the fragments
 */

import { readdirSync, readFileSync, writeFileSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'

const DIR = 'docs/changelog'
const CHANGELOG = 'CHANGELOG.md'
const WRITE = process.argv.includes('--write')

/** Entries sit under this preamble; the marker names the newest one. */
const SEPARATOR = '\n---\n'
const LATEST = ' (latest)'

const dateOf = (body: string) => (body.match(/^##\s*(\d{4}-\d{2}-\d{2})/m) ?? [])[1] ?? ''

function main() {
  const files = readdirSync(DIR)
    .filter((f) => f.endsWith('.md') && f !== 'README.md')
    .map((f) => ({ file: f, body: readFileSync(join(DIR, f), 'utf8').trim() }))
    .filter((f) => f.body.length > 0)

  if (!files.length) {
    console.log('No fragments in docs/changelog/. Nothing to fold.')
    return
  }

  const bad = files.filter((f) => !/^##\s/m.test(f.body))
  if (bad.length) {
    console.error(`These fragments have no "## <date> — <title>" heading:\n` +
      bad.map((b) => `  ${b.file}`).join('\n'))
    process.exit(1)
  }

  // Newest first, matching the changelog's own order.
  files.sort((a, b) => dateOf(b.body).localeCompare(dateOf(a.body)) || a.file.localeCompare(b.file))

  const current = readFileSync(CHANGELOG, 'utf8')
  const cut = current.indexOf(SEPARATOR)
  if (cut === -1) {
    console.error(`${CHANGELOG} has no "---" separator after its preamble; not editing it.`)
    process.exit(1)
  }
  const head = current.slice(0, cut + SEPARATOR.length)
  // Exactly one entry may carry the marker, so clear it before re-placing it.
  const rest = current.slice(cut + SEPARATOR.length).replace(/^(##\s*\d{4}-\d{2}-\d{2})\s*\(latest\)/m, '$1')

  const folded = files
    .map((f, i) => (i === 0 ? f.body.replace(/^(##\s*\d{4}-\d{2}-\d{2})/m, `$1${LATEST}`) : f.body))
    .join('\n\n')

  console.log(`Folding ${files.length} fragment(s) into ${CHANGELOG}:`)
  for (const f of files) console.log(`  ${dateOf(f.body) || '(no date)'}  ${f.file}`)

  if (!WRITE) {
    console.log('\nPreview — nothing written. Re-run with: npm run changelog:collate -- --write')
    return
  }

  writeFileSync(CHANGELOG, `${head}\n${folded}\n${rest.startsWith('\n') ? '' : '\n'}${rest}`)
  for (const f of files) unlinkSync(join(DIR, f.file))
  console.log(`\nWrote ${CHANGELOG} and deleted ${files.length} fragment(s).`)
}

main()
