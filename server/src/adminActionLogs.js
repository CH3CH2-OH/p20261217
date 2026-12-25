import { readJson, writeJsonAtomic } from './atomicJson.js'

const LIMIT = 1000

const EXACT = {
  'PUT /api/admin/access': '更新 IP 白名单',
  'POST /api/admin/access/unlock': '解除登录锁定',
  'POST /api/admin/logout': '退出登录',
  'POST /api/admin/users': '新增管理员',
  'POST /api/live': '开播',
  'DELETE /api/live': '停播',
  'POST /api/live/control': '直播控制',
  'POST /api/admin/role-test': '开始角色试播',
  'DELETE /api/admin/role-test': '停止角色试播',
  'POST /api/admin/role-test/chat': '角色试播发言',
  'PUT /api/admin/products': '保存道具',
  'POST /api/admin/products/refresh': '刷新道具',
  'POST /api/admin/temp-live/preview': '预览临时直播',
  'POST /api/admin/temp-live': '保存临时直播',
  'PUT /api/admin/funloom': '保存登录参数',
  'POST /api/admin/burn/env/setup': '安装烧录环境',
  'POST /api/admin/burn/start': '开始烧录',
  'POST /api/admin/burn/pause': '暂停烧录',
  'POST /api/admin/burn/resume': '继续烧录',
  'POST /api/admin/burn/import': '导入烧录文件',
  'POST /api/admin/live-sessions/unlock': '解锁所有直播',
  'PUT /api/admin/schedule': '保存排期',
  'POST /api/admin/roles': '新建角色',
  'PUT /api/admin/account-keys': '保存账户密钥',
  'PUT /api/admin/tms': '保存内容安全设置',
  'PUT /api/admin/config': '保存收流设置',
}

function decodePart(value) {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

export function isAdminMutation(method, pathname) {
  if (!['POST', 'PUT', 'DELETE'].includes(method)) return false
  if (pathname === '/api/admin/login' || pathname === '/api/admin/action-logs') return false
  if (pathname.startsWith('/api/admin/')) return true
  if (pathname === '/api/live' && (method === 'POST' || method === 'DELETE')) return true
  return pathname === '/api/live/control' && method === 'POST'
}

export function describeAdminAction(method, pathname) {
  const exact = EXACT[`${method} ${pathname}`]
  if (exact) return { action: exact, detail: '' }

  const user = pathname.match(/^\/api\/admin\/users\/([^/]+)$/)
  if (user && method === 'PUT') return { action: '修改管理员密码', detail: decodePart(user[1]) }
  if (user && method === 'DELETE') return { action: '删除管理员', detail: decodePart(user[1]) }

  const reportMute = pathname.match(/^\/api\/admin\/reports\/([^/]+)\/mute$/)
  if (reportMute && method === 'POST') return { action: '处理举报禁言', detail: decodePart(reportMute[1]) }

  const muteItem = pathname.match(/^\/api\/admin\/mutes\/([^/]+)$/)
  if (muteItem && method === 'DELETE') return { action: '解除禁言', detail: decodePart(muteItem[1]) }

  const recording = pathname.match(/^\/api\/admin\/recordings\/([^/]+)$/)
  if (recording && method === 'PUT') return { action: '更新回放', detail: decodePart(recording[1]) }
  if (recording && method === 'DELETE') return { action: '删除回放', detail: decodePart(recording[1]) }

  const burned = pathname.match(/^\/api\/admin\/recordings\/burned\/([^/]+)$/)
  if (burned && method === 'POST') return { action: '标记回放已烧录', detail: decodePart(burned[1]) }

  const roleRecordings = pathname.match(/^\/api\/admin\/roles\/([^/]+)\/recordings$/)
  if (roleRecordings && method === 'POST') return { action: '上传角色回放', detail: decodePart(roleRecordings[1]) }

  const roleActivate = pathname.match(/^\/api\/admin\/roles\/([^/]+)\/activate$/)
  if (roleActivate && method === 'POST') return { action: '启用角色', detail: decodePart(roleActivate[1]) }

  const roleCopy = pathname.match(/^\/api\/admin\/roles\/([^/]+)\/copy$/)
  if (roleCopy && method === 'POST') return { action: '复制角色', detail: decodePart(roleCopy[1]) }

  const role = pathname.match(/^\/api\/admin\/roles\/([^/]+)$/)
  if (role && method === 'PUT') return { action: '保存角色', detail: decodePart(role[1]) }
  if (role && method === 'DELETE') return { action: '删除角色', detail: decodePart(role[1]) }

  return { action: `${method} ${pathname}`, detail: '' }
}

export function createAdminActionLogs({ file, limit = LIMIT, now = () => new Date().toISOString() }) {
  function read() {
    const raw = readJson(file, [])
    return Array.isArray(raw) ? raw : []
  }
  return {
    list() {
      return read()
    },
    record({ username, action, detail, ip, at }) {
      const logs = [{
        username: String(username || '').trim(),
        action: String(action || '').trim(),
        detail: String(detail || ''),
        ip: String(ip || ''),
        at: at || now(),
      }, ...read()].slice(0, limit)
      writeJsonAtomic(file, logs)
      return logs
    },
  }
}
