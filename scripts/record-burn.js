import fs from 'node:fs'
import path from 'node:path'
import { createRecordingCatalog } from '../server/src/recordingCatalog.js'
import { convertFinishedFlvs, markFinishedRecordings } from '../server/src/recordMp4.js'

function arg(name, fallback = '') {
  const index = process.argv.indexOf(name)
  return index >= 0 ? String(process.argv[index + 1] || '') : fallback
}

function fail(message) {
  console.error(message)
  process.exit(1)
}

const dir = arg('--dir')
const onlyId = arg('--id')
if (!dir) fail('需要 --dir')
if (!fs.existsSync(dir)) fail(`目录不存在 ${dir}`)

const catalog = createRecordingCatalog({
  recordDir: dir,
  choicesFile: path.join(dir, 'recordingChoices.json'),
})
const avatarDir = path.join(dir, 'avatars')
const skipIds = onlyId
  ? catalog.list().map((item) => item.id).filter((id) => id !== onlyId && id.replace(/\.[^.]+$/, '') !== onlyId.replace(/\.[^.]+$/, ''))
  : []

const converted = await convertFinishedFlvs({ recordDir: dir, catalog, skipIds, avatarDir })
const marked = await markFinishedRecordings({ recordDir: dir, catalog, skipIds, avatarDir })
const pending = catalog.pendingBurns()
  .filter((item) => !onlyId || item.id === onlyId || item.id.replace(/\.[^.]+$/, '') === onlyId.replace(/\.[^.]+$/, ''))
if (pending.length) fail(`烧录未完成 ${pending.map((item) => item.id).join('、')}`)
console.log(`burned ${converted + marked}`)
