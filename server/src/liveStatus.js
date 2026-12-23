import fs from 'node:fs'
import path from 'node:path'
import { readJson, writeJsonAtomic } from './atomicJson.js'

export function createLiveStatus({ dataDir }) {
  const file = path.join(dataDir, 'liveStatus.json')

  function cleanStages(stages) {
    return (Array.isArray(stages) ? stages : [])
      .map((item) => ({ text: String(item?.text || '').trim() }))
      .filter((item) => item.text)
  }

  return {
    read() {
      if (!fs.existsSync(file)) return null
      const value = readJson(file, null)
      if (!value || (value.status !== 'starting' && value.status !== 'live')) return null
      const stages = cleanStages(value.stages)
      return {
        status: value.status,
        hostName: typeof value.hostName === 'string' ? value.hostName : '',
        stage: typeof value.stage === 'string' && value.stage ? value.stage : (stages.at(-1)?.text || ''),
        stages,
      }
    },
    save({ status, hostName, stage, stages }) {
      if (status !== 'starting' && status !== 'live') return this.read()
      const nextStages = cleanStages(stages)
      writeJsonAtomic(file, {
        status,
        hostName: typeof hostName === 'string' ? hostName : '',
        stage: typeof stage === 'string' && stage ? stage : (nextStages.at(-1)?.text || ''),
        stages: nextStages,
      })
      return this.read()
    },
    clear() {
      fs.rmSync(file, { force: true })
    },
  }
}
