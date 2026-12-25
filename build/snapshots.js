// Large sync inputs are versioned independently of the Cloudflare output.
// The two coordinate inputs remain directly readable by offline map tooling.
'use strict'

const fs = require('node:fs')
const path = require('node:path')
const zlib = require('node:zlib')

const source = path.join(__dirname, '..', 'src', 'servers')
const packedNames = Object.freeze(['builder', 'craft', 'equipment', 'index', 'item-sources', 'map-spawns', 'quests']
  .map(key => key + '.json'))
const files = [...packedNames, 'coords.json', 'map-meta.json']
const maxOutputLength = 32 * 1024 * 1024

function readSnapshot(name, dir = source) {
  if (!files.includes(name)) throw Error('Unknown source snapshot: ' + name)
  const file = path.join(dir, name)
  return packedNames.includes(name)
    ? zlib.brotliDecompressSync(fs.readFileSync(file + '.br'), { maxOutputLength })
    : fs.readFileSync(file)
}

// No destination changes until all writes and backups are ready. A failed
// rename restores the old generation, including files that did not exist.
function publish(dir, pending) {
  fs.mkdirSync(dir, { recursive: true })
  const work = fs.mkdtempSync(path.join(dir, '.snapshot-'))
  const applied = []
  let clean = true
  try {
    for (const [name, bytes] of pending) {
      fs.writeFileSync(path.join(work, name), bytes, { flag: 'wx' })
      const dest = path.join(dir, name)
      const old = fs.lstatSync(dest, { throwIfNoEntry: false })
      if (!old) continue
      if (!old.isFile()) throw Error('Expected a regular file: ' + name)
      fs.copyFileSync(dest, path.join(work, name + '.old'))
    }
    for (const [name] of pending) {
      fs.renameSync(path.join(work, name), path.join(dir, name))
      applied.push(name)
    }
  } catch (error) {
    const failures = []
    for (const name of applied.reverse()) {
      const dest = path.join(dir, name), backup = path.join(work, name + '.old')
      try {
        if (fs.existsSync(backup)) fs.renameSync(backup, dest)
        else fs.unlinkSync(dest)
      } catch (failure) { failures.push(failure) }
    }
    if (failures.length) {
      clean = false
      throw new AggregateError([error, ...failures], 'Recover snapshots from ' + work)
    }
    throw error
  } finally {
    if (clean) fs.rmSync(work, { recursive: true, force: true })
  }
}

function packSnapshots(dir = source, outputs) {
  const pending = new Map()
  for (const name of outputs ? files : packedNames) {
    const input = outputs ? Buffer.from(JSON.stringify(outputs[name])) : fs.readFileSync(path.join(dir, name))
    if (outputs) pending.set(name, input)
    if (!packedNames.includes(name)) continue
    if (input.length > maxOutputLength) throw Error('Snapshot exceeds 32 MiB: ' + name)
    if (!outputs) JSON.parse(input)
    const bytes = zlib.brotliCompressSync(input, { params: {
      [zlib.constants.BROTLI_PARAM_MODE]: zlib.constants.BROTLI_MODE_TEXT,
      [zlib.constants.BROTLI_PARAM_QUALITY]: 7,
    } })
    if (!zlib.brotliDecompressSync(bytes, { maxOutputLength }).equals(input)) throw Error('Round-trip mismatch: ' + name)
    pending.set(name + '.br', bytes)
  }
  publish(dir, pending)
}

function exportSnapshots(dest = source, dir = source) {
  const missing = []
  for (const name of files) {
    const file = path.join(dest, name)
    const bytes = readSnapshot(name, dir)
    if (!fs.existsSync(file)) missing.push([file, bytes])
    else if (!fs.readFileSync(file).equals(bytes)) throw Error('Will not overwrite different file: ' + file)
  }
  fs.mkdirSync(dest, { recursive: true })
  for (const [file, bytes] of missing) fs.writeFileSync(file, bytes, { flag: 'wx' })
}

module.exports = { packedNames, readSnapshot, packSnapshots, exportSnapshots }

if (require.main === module) {
  if (process.argv[2] === 'pack') packSnapshots()
  else if (process.argv[2] === 'export') exportSnapshots(process.argv[3])
  else throw Error('Expected pack or export [destination]')
}
