import { randomUUID } from 'node:crypto'
import { tms } from 'tencentcloud-sdk-nodejs-tms'

function withTimeout(promise, timeoutMs) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), timeoutMs)
    promise.then(
      (value) => { clearTimeout(timer); resolve(value) },
      (error) => { clearTimeout(timer); reject(error) },
    )
  })
}

export function createTencentModerator({ loadConfig, ready, moderateText, timeoutMs = 3000 }) {
  return {
    async review(text, dataId = '') {
      if (!ready()) return { allow: true }
      try {
        const config = loadConfig()
        const result = await withTimeout(moderateText({
          Content: Buffer.from(String(text || ''), 'utf8').toString('base64'),
          BizType: config.bizType,
          Type: 'TEXT',
          SourceLanguage: 'zh',
          DataId: dataId || randomUUID(),
        }, config), timeoutMs)
        if (result?.Suggestion === 'Pass') return { allow: true }
        if (result?.Suggestion === 'Block' || result?.Suggestion === 'Review') return { allow: false }
        return { allow: true }
      } catch {
        return { allow: true }
      }
    },
  }
}

export function createTencentModeratorFromStore(store) {
  return createTencentModerator({
    loadConfig: () => store.loadTms(),
    ready: () => store.tmsReady(),
    moderateText: async (payload, config) => {
      const client = new tms.v20201229.Client({
        credential: { secretId: config.secretId, secretKey: config.secretKey },
        region: config.region || 'ap-guangzhou',
        profile: { httpProfile: { endpoint: 'tms.tencentcloudapi.com', reqTimeout: 3 } },
      })
      return client.TextModeration(payload)
    },
  })
}
