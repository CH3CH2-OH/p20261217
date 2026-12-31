import { api } from './api.js'
import { loadAdminMedia } from './adminMedia.js'
import { muteDurationCopy } from './muteCopy.js'
import { diamondLabel } from './giftCopy.js'
import { roleStatusText } from './roleStatus.js'
import { fitRolePhone, hideRoleTestProgress, pauseRoleTestRoom, resumeRoleTestRoom, showRoleTestProgress, startRoleTestRoom, stopRoleTestRoom } from './roleTestRoom.js'

const toast = document.querySelector<HTMLElement>('#toast')!
const basicForm = document.querySelector<HTMLFormElement>('#basic')!
const tmsForm = document.querySelector<HTMLFormElement>('#tms')!
const tmsSecretMask = document.querySelector<HTMLElement>('#tms-secret-mask')!
const funloomForm = document.querySelector<HTMLFormElement>('#funloom')!
const guhwooForm = document.querySelector<HTMLFormElement>('#guhwoo')!
const tabRoles = document.querySelector<HTMLButtonElement>('#tab-roles')!
const tabRoom = document.querySelector<HTMLButtonElement>('#tab-room')!
const tabBasic = document.querySelector<HTMLButtonElement>('#tab-basic')!
const tabLibrary = document.querySelector<HTMLButtonElement>('#tab-library')!
const tabBurn = document.querySelector<HTMLButtonElement>('#tab-burn')!
const tabProducts = document.querySelector<HTMLButtonElement>('#tab-products')!
const tabReports = document.querySelector<HTMLButtonElement>('#tab-reports')!
const tabUsers = document.querySelector<HTMLButtonElement>('#tab-users')!
const tabStats = document.querySelector<HTMLButtonElement>('#tab-stats')!
const tabAccounts = document.querySelector<HTMLButtonElement>('#tab-accounts')!
const panelRoles = document.querySelector<HTMLElement>('#panel-roles')!
const panelRoom = document.querySelector<HTMLElement>('#panel-room')!
const panelBasic = document.querySelector<HTMLElement>('#panel-basic')!
const panelLibrary = document.querySelector<HTMLElement>('#panel-library')!
const panelBurn = document.querySelector<HTMLElement>('#panel-burn')!
const panelProducts = document.querySelector<HTMLElement>('#panel-products')!
const panelReports = document.querySelector<HTMLElement>('#panel-reports')!
const panelUsers = document.querySelector<HTMLElement>('#panel-users')!
const panelStats = document.querySelector<HTMLElement>('#panel-stats')!
const panelAccounts = document.querySelector<HTMLElement>('#panel-accounts')!
const panels = { roles: panelRoles, room: panelRoom, basic: panelBasic, library: panelLibrary, burn: panelBurn, products: panelProducts, reports: panelReports, users: panelUsers, stats: panelStats, accounts: panelAccounts }
const tabs = { roles: tabRoles, room: tabRoom, basic: tabBasic, library: tabLibrary, burn: tabBurn, products: tabProducts, reports: tabReports, users: tabUsers, stats: tabStats, accounts: tabAccounts }
const viewerRows = document.querySelector<HTMLElement>('#viewer-rows')!
const viewerEmpty = document.querySelector<HTMLElement>('#viewer-empty')!
const statsForm = document.querySelector<HTMLFormElement>('#stats-form')!
const statsFrom = document.querySelector<HTMLInputElement>('#stats-from')!
const statsTo = document.querySelector<HTMLInputElement>('#stats-to')!
const statsError = document.querySelector<HTMLElement>('#stats-error')!
const statsUv = document.querySelector<HTMLElement>('#stats-uv')!
const statsDays = document.querySelector<HTMLElement>('#stats-days')!
const statsCurrent = document.querySelector<HTMLElement>('#stats-current')!
const statsCurrentBody = document.querySelector<HTMLElement>('#stats-current-body')!
const statsRounds = document.querySelector<HTMLElement>('#stats-rounds')!
const statsRoundsEmpty = document.querySelector<HTMLElement>('#stats-rounds-empty')!
const burnList = document.querySelector<HTMLElement>('#burn-list')!
const burnEmpty = document.querySelector<HTMLElement>('#burn-empty')!
const burnImport = document.querySelector<HTMLInputElement>('#burn-import')!
const burnSetup = document.querySelector<HTMLButtonElement>('#burn-setup')!
const burnSelectAll = document.querySelector<HTMLButtonElement>('#burn-select-all')!
const burnDeleteSelected = document.querySelector<HTMLButtonElement>('#burn-delete-selected')!
const burnEnv = document.querySelector<HTMLElement>('#burn-env')!
let burnPoll = 0
let burnEnvPoll = 0
let burnKey = ''
const adminLoginForm = document.querySelector<HTMLFormElement>('#admin-login')!
const adminLoginError = document.querySelector<HTMLElement>('#admin-login-error')!
const adminShell = document.querySelector<HTMLElement>('.shell')!
const adminLogout = document.querySelector<HTMLButtonElement>('#admin-logout')!
const accountCreate = document.querySelector<HTMLFormElement>('#account-create')!
const accountRows = document.querySelector<HTMLElement>('#account-rows')!
const loginLogEmpty = document.querySelector<HTMLElement>('#login-log-empty')!
const loginLogRows = document.querySelector<HTMLElement>('#login-log-rows')!
const actionLogDialog = document.querySelector<HTMLDialogElement>('#action-log-dialog')!
const actionLogEmpty = document.querySelector<HTMLElement>('#action-log-empty')!
const actionLogRows = document.querySelector<HTMLElement>('#action-log-rows')!
const actionLogClose = document.querySelector<HTMLButtonElement>('#action-log-close')!
const adminCurrentIp = document.querySelector<HTMLElement>('#admin-current-ip')!
const adminAllowForm = document.querySelector<HTMLFormElement>('#admin-allow-form')!
const adminAllowIp = document.querySelector<HTMLInputElement>('#admin-allow-ip')!
const adminAllowRows = document.querySelector<HTMLElement>('#admin-allow-rows')!
const adminLockedEmpty = document.querySelector<HTMLElement>('#admin-locked-empty')!
const adminLockedRows = document.querySelector<HTMLElement>('#admin-locked-rows')!
const ADMIN_SESSION = 'live.admin.session'
const ADMIN_USER = 'live.admin.user'
const reportRows = document.querySelector<HTMLElement>('#report-rows')!
const reportsEmpty = document.querySelector<HTMLElement>('#reports-empty')!
const muteRows = document.querySelector<HTMLElement>('#mute-rows')!
const mutesEmpty = document.querySelector<HTMLElement>('#mutes-empty')!
const tabReportList = document.querySelector<HTMLButtonElement>('#tab-report-list')!
const tabMutes = document.querySelector<HTMLButtonElement>('#tab-mutes')!
const panelReportList = document.querySelector<HTMLElement>('#panel-report-list')!
const panelMutes = document.querySelector<HTMLElement>('#panel-mutes')!
const roleCards = document.querySelector<HTMLElement>('#role-cards')!
const rolesEmpty = document.querySelector<HTMLElement>('#roles-empty')!
const roleOverview = document.querySelector<HTMLElement>('#role-overview')!
const roleEditor = document.querySelector<HTMLElement>('#role-editor')!
const newRole = document.querySelector<HTMLButtonElement>('#new-role')!
let editingRoleId = ''
let editorActive = false
type RoleReplay = { id: string, title: string, seconds: number, shown?: boolean, source?: string, startedAt?: string }
type RoleFace = { id?: string, name: string, image: string, opening: boolean, targets: string[], condition: string, maxRounds: string }
let editorReplays: RoleReplay[] = []
let editorFaces: RoleFace[] = []
let faceFileIndex = -1
let savedSnapshot = ''
let roleTestRunning = false
let roleTestSeq = 0
let roleTestPoll = 0
let roleTestLeaveTimer = 0
const productRows = document.querySelector<HTMLElement>('#product-rows')!
const productsEmpty = document.querySelector<HTMLElement>('#products-empty')!
const productsLoading = document.querySelector<HTMLElement>('#products-loading')!
const saveProducts = document.querySelector<HTMLButtonElement>('#save-products')!
const refreshProducts = document.querySelector<HTMLButtonElement>('#refresh-products')!
let productsLoaded = false
let toastTimer = 0

function showConfig(name: keyof typeof panels) {
  for (const key of Object.keys(panels) as Array<keyof typeof panels>) {
    panels[key].hidden = key !== name
    tabs[key].setAttribute('aria-selected', String(key === name))
  }
  syncRoleTestPresence()
}

function renderRoles(roles: { id: string, name: string, image: string, published: boolean, active: boolean }[]) {
  roleCards.replaceChildren()
  rolesEmpty.hidden = roles.length > 0
  for (const role of roles) {
    const card = document.createElement('article')
    card.className = 'role-card'
    const cover = document.createElement('div')
    cover.className = 'role-cover'
    if (role.image) {
      const img = document.createElement('img')
      img.alt = role.name
      cover.append(img)
      showAdminMedia(role.image).then((src) => { img.src = src }).catch(() => {})
    } else {
      cover.textContent = '待上传封面'
    }
    const name = document.createElement('h3')
    name.textContent = role.name
    const status = document.createElement('p')
    status.textContent = roleStatusText(role)
    const actions = document.createElement('div')
    actions.className = 'role-actions'
    for (const [action, label] of [['edit', '编辑'], ['copy', '复制'], ['delete', '删除']] as const) {
      const button = document.createElement('button')
      button.type = 'button'
      button.textContent = label
      button.dataset.action = action
      button.dataset.id = role.id
      button.dataset.name = role.name
      actions.append(button)
    }
    card.append(cover, name, status, actions)
    roleCards.append(card)
  }
}

async function loadRoles() {
  const body = await client().getRoles()
  const roles = body.roles || []
  renderRoles(roles)
  return roles
}
const libraryGroups = document.querySelector<HTMLElement>('#library-groups')!
const libraryEmpty = document.querySelector<HTMLElement>('#library-empty')!
const librarySelectAll = document.querySelector<HTMLButtonElement>('#library-select-all')!
const libraryDeleteSelected = document.querySelector<HTMLButtonElement>('#library-delete-selected')!
let libraryKey = ''

type LibraryClip = { id: string, startedAt: string, size: number, seconds?: number, shown: boolean, title?: string, source?: string }
type LibraryGroup = { id: string, name: string, kind: string, recordings: LibraryClip[] }

function stopReplayPreview(video: HTMLVideoElement) {
  video.pause()
  video.removeAttribute('src')
  video.load()
}

function replayPreview(id: string, className: string) {
  const thumb = document.createElement('button')
  thumb.type = 'button'
  thumb.className = className
  thumb.textContent = '▶'
  thumb.setAttribute('aria-label', '播放回放')
  thumb.addEventListener('click', (event) => {
    event.preventDefault()
    event.stopPropagation()
    for (const other of document.querySelectorAll<HTMLVideoElement>('video.library-thumb, video.replay-thumb')) {
      stopReplayPreview(other)
    }
    const preview = document.createElement('video')
    preview.className = className
    preview.controls = true
    preview.playsInline = true
    preview.preload = 'auto'
    showAdminMedia(`/api/admin/recordings/file/${encodeURIComponent(id)}`).then((src) => {
      preview.src = src
      preview.play().catch(() => {})
    }).catch(() => {})
    thumb.replaceWith(preview)
  })
  return thumb
}

function formatSavedVideo(video: { startedAt: string, size: number, seconds?: number, source?: string }) {
  const date = new Date(video.startedAt)
  const clock = `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
  const size = video.size < 1024 * 1024
    ? `${Math.max(1, Math.round(video.size / 1024))} KB`
    : `${(video.size / 1024 / 1024).toFixed(1)} MB`
  const length = video.seconds ? ` · ${Math.floor(video.seconds / 60)}:${String(video.seconds % 60).padStart(2, '0')}` : ''
  const source = video.source === 'upload' ? '上传' : '录制'
  return `${date.getMonth() + 1}月${date.getDate()}日 ${clock}${length} · ${size} · ${source}`
}

function libraryChecks() {
  return [...libraryGroups.querySelectorAll<HTMLInputElement>('input.library-select')]
}

function selectedLibraryIds() {
  return libraryChecks().filter((box) => box.checked).map((box) => box.dataset.id || '').filter(Boolean)
}

function syncLibrarySelection() {
  const boxes = libraryChecks()
  const selected = boxes.filter((box) => box.checked).length
  librarySelectAll.disabled = boxes.length === 0
  librarySelectAll.textContent = boxes.length > 0 && selected === boxes.length ? '取消全选' : '全选'
  libraryDeleteSelected.hidden = selected === 0
}

function renderLibrary(groups: LibraryGroup[]) {
  libraryKey = JSON.stringify(groups)
  libraryGroups.replaceChildren()
  const count = groups.reduce((sum, group) => sum + (group.recordings || []).length, 0)
  libraryEmpty.hidden = count > 0
  for (const group of groups) {
    const section = document.createElement('section')
    section.className = 'library-group'
    const heading = document.createElement('h3')
    heading.textContent = group.name || (group.kind === 'uncategorized' ? '未分类' : '已删除角色')
    section.append(heading)
    const cards = document.createElement('div')
    cards.className = 'library-cards'
    for (const video of group.recordings || []) {
      const item = document.createElement('article')
      item.className = 'library-card'
      const pick = document.createElement('label')
      pick.className = 'library-pick'
      const box = document.createElement('input')
      box.type = 'checkbox'
      box.className = 'library-select'
      box.dataset.id = video.id
      box.setAttribute('aria-label', '选择回放')
      pick.append(box)
      const preview = replayPreview(video.id, 'library-thumb')
      const label = document.createElement('h3')
      label.textContent = video.title || formatSavedVideo(video)
      const meta = document.createElement('p')
      meta.textContent = video.title ? formatSavedVideo(video) : (video.shown ? '已显示' : '未显示')
      const actions = document.createElement('div')
      actions.className = 'library-actions'
      const exportClip = document.createElement('button')
      exportClip.type = 'button'
      exportClip.dataset.action = 'export'
      exportClip.dataset.id = video.id
      exportClip.textContent = '导出'
      const remove = document.createElement('button')
      remove.type = 'button'
      remove.dataset.action = 'delete'
      remove.dataset.id = video.id
      remove.textContent = '删除'
      actions.append(exportClip, remove)
      item.append(pick, preview, label, meta, actions)
      cards.append(item)
    }
    section.append(cards)
    libraryGroups.append(section)
  }
  syncLibrarySelection()
}

async function downloadAdminFile(url: string, name: string) {
  const response = await fetch(url, {
    headers: { authorization: `Bearer ${sessionStorage.getItem('live.admin.session') || ''}` },
  })
  if (!response.ok) throw new Error('导出失败')
  const blob = new Blob([await response.arrayBuffer()], {
    type: response.headers.get('content-type') || 'application/octet-stream',
  })
  const link = document.createElement('a')
  const href = URL.createObjectURL(blob)
  link.href = href
  link.download = name
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(href), 1000)
}

async function exportLibraryClip(id: string) {
  const pack = await client().exportRecording(id)
  await downloadAdminFile(pack.zipUrl, pack.zipName || `${pack.folder || 'replay'}.zip`)
  const missing = Array.isArray(pack.missing) ? pack.missing : []
  if (missing.some((name: string) => String(name).endsWith('.overlay.json'))) showNote('这条缺烧录元数据')
  const avatars = missing.filter((name: string) => !String(name).endsWith('.overlay.json'))
  if (avatars.length) showNote(`缺头像 ${avatars.join('、')}`)
  if (!missing.length) showNote('已开始下载烧录文件夹')
}
burnImport.addEventListener('change', async () => {
  const files = [...(burnImport.files || [])]
  burnImport.value = ''
  if (!files.length) return
  if (files.some((file) => importKind(file.name) !== 'zip')) {
    showError(new Error('请导入回放库导出的压缩包'))
    return
  }
  try {
    let recognized = 0
    let missing = 0
    for (const file of files) {
      const result = await client().importBurnFile(file, importStem(file.name), 'zip')
      if (result.overlay) recognized += 1
      else missing += 1
    }
    await refreshBurn()
    if (recognized) showNote(`已导入压缩包，并已识别回放元数据`)
    if (missing) showNote('已导入压缩包，这条缺回放元数据')
  } catch (reason) {
    showError(reason)
  }
})
burnList.addEventListener('click', async (event) => {
  const button = (event.target as HTMLElement).closest('button')
  if (!button?.dataset.id || !button.dataset.action) return
  if (button.disabled) return
  try {
    if (button.dataset.action === 'start') {
      await client().startBurn(button.dataset.id)
      await refreshBurn()
      return
    }
    if (button.dataset.action === 'pause') {
      await client().pauseBurn(button.dataset.id)
      await refreshBurn()
      return
    }
    if (button.dataset.action === 'download') {
      if (!button.dataset.id.toLowerCase().endsWith('.mp4')) throw new Error('这条还没有烧好的 MP4')
      await downloadAdminFile(`/api/admin/recordings/file/${encodeURIComponent(button.dataset.id)}`, button.dataset.id.split('/').pop() || 'replay.mp4')
      return
    }
    if (button.dataset.action === 'delete' && !window.confirm('删除这个录像？')) return
    await client().deleteRecording(button.dataset.id)
    await refreshBurn()
    showNote('录像已删除')
  } catch (reason) {
    showError(reason)
  }
})

burnList.addEventListener('change', (event) => {
  if ((event.target as HTMLElement).classList.contains('burn-select')) syncBurnSelection()
})
burnSelectAll.addEventListener('click', () => {
  const boxes = burnChecks()
  const select = boxes.some((box) => !box.checked)
  for (const box of boxes) box.checked = select
  syncBurnSelection()
})
burnDeleteSelected.addEventListener('click', async () => {
  const ids = selectedBurnIds()
  if (!ids.length) return
  if (!window.confirm(`删除选中的 ${ids.length} 个录像？`)) return
  try {
    for (const id of ids) await client().deleteRecording(id)
    await refreshBurn()
    showNote('录像已删除')
  } catch (reason) {
    showError(reason)
    await refreshBurn().catch(() => {})
  }
})

libraryGroups.addEventListener('change', (event) => {
  if ((event.target as HTMLElement).classList.contains('library-select')) syncLibrarySelection()
})
librarySelectAll.addEventListener('click', () => {
  const boxes = libraryChecks()
  const select = boxes.some((box) => !box.checked)
  for (const box of boxes) box.checked = select
  syncLibrarySelection()
})
libraryDeleteSelected.addEventListener('click', async () => {
  const ids = selectedLibraryIds()
  if (!ids.length) return
  if (!window.confirm(`删除选中的 ${ids.length} 个录像？`)) return
  try {
    let groups: LibraryGroup[] = []
    for (const id of ids) {
      const body = await client().deleteRecording(id)
      groups = body.groups || groups
    }
    renderLibrary(groups)
    showNote('录像已删除')
  } catch (reason) {
    showError(reason)
    await refreshLibrary().catch(() => {})
  }
})
libraryGroups.addEventListener('click', async (event) => {
  const button = (event.target as HTMLElement).closest('button')
  if (!button?.dataset.id || !button.dataset.action) return
  try {
    if (button.dataset.action === 'export') {
      await exportLibraryClip(button.dataset.id)
      return
    }
    if (button.dataset.action !== 'delete' || !window.confirm('删除这个录像？')) return
    const body = await client().deleteRecording(button.dataset.id)
    renderLibrary(body.groups || [])
    showNote('录像已删除')
  } catch (reason) {
    showError(reason)
  }
})

async function refreshLibrary() {
  const body = await client().recordings()
  const groups = body.groups || []
  const key = JSON.stringify(groups)
  if (key === libraryKey) return
  renderLibrary(groups)
}

function applyBurnSwitch(schedule: RoomSchedule) {
  const box = basicForm.elements.namedItem('recordBurn') as HTMLInputElement
  box.disabled = schedule.recordBurnLocked === true
  box.checked = schedule.recordBurnLocked === true ? false : schedule.recordBurn === true
  tabBurn.hidden = schedule.recordBurnAllowed !== true
  if (tabBurn.hidden && !panelBurn.hidden) showConfig('basic')
}

function burnStatusText(status: string) {
  if (status === 'queued') return '排队'
  if (status === 'burning') return '烧录中'
  if (status === 'paused') return '已暂停'
  if (status === 'done') return '已完成'
  if (status === 'failed') return '失败'
  return '未烧录'
}

function burnChecks() {
  return [...burnList.querySelectorAll<HTMLInputElement>('input.burn-select')]
}

function selectedBurnIds() {
  return burnChecks().filter((box) => box.checked).map((box) => box.dataset.id || '').filter(Boolean)
}

function syncBurnSelection() {
  const boxes = burnChecks()
  const selected = boxes.filter((box) => box.checked).length
  burnSelectAll.disabled = boxes.length === 0
  burnSelectAll.textContent = boxes.length > 0 && selected === boxes.length ? '取消全选' : '全选'
  burnDeleteSelected.hidden = selected === 0
}

function renderBurn(items: { id: string, status: string, progress: number, layers: string[], overlay?: boolean, events?: number }[]) {
  const selected = new Set(selectedBurnIds())
  burnKey = JSON.stringify(items)
  burnList.replaceChildren()
  burnEmpty.hidden = items.length > 0
  const list = document.createElement('div')
  list.className = 'burn-list'
  for (const item of items) {
    const card = document.createElement('article')
    card.className = 'burn-card'
    const pick = document.createElement('label')
    pick.className = 'burn-pick'
    const box = document.createElement('input')
    box.type = 'checkbox'
    box.className = 'burn-select'
    box.dataset.id = item.id
    box.checked = selected.has(item.id)
    box.setAttribute('aria-label', '选择回放')
    pick.append(box)
    const title = document.createElement('h3')
    title.textContent = item.id
    const meta = document.createElement('p')
    meta.textContent = `${burnStatusText(item.status)} · ${item.progress || 0}%`
    const layers = document.createElement('p')
    layers.textContent = `烧录内容：${(item.layers || []).join('、')}`
    const metadata = document.createElement('p')
    metadata.textContent = item.overlay ? `回放元数据：已识别 ${item.events || 0} 条` : '回放元数据：缺回放元数据'
    const bar = document.createElement('div')
    bar.className = 'burn-progress'
    const fill = document.createElement('span')
    fill.style.width = `${Math.max(0, Math.min(100, item.progress || 0))}%`
    bar.append(fill)
    const actions = document.createElement('div')
    actions.className = 'burn-actions'
    if (item.status === 'burning' || item.status === 'queued') {
      const pause = document.createElement('button')
      pause.type = 'button'
      pause.dataset.action = 'pause'
      pause.dataset.id = item.id
      pause.textContent = '暂停'
      actions.append(pause)
    } else if (item.status !== 'done') {
      const start = document.createElement('button')
      start.type = 'button'
      start.dataset.action = 'start'
      start.dataset.id = item.id
      start.textContent = '开始'
      actions.append(start)
    }
    const download = document.createElement('button')
    download.type = 'button'
    download.dataset.action = 'download'
    download.dataset.id = item.id
    download.textContent = '下载 MP4'
    download.disabled = item.status !== 'done'
    const remove = document.createElement('button')
    remove.type = 'button'
    remove.dataset.action = 'delete'
    remove.dataset.id = item.id
    remove.textContent = '删除'
    actions.append(download, remove)
    card.append(pick, title, meta, layers, metadata, bar, actions)
    list.append(card)
  }
  burnList.append(list)
  syncBurnSelection()
}

async function refreshBurn() {
  const body = await client().getBurn()
  const items = body.items || []
  const key = JSON.stringify(items)
  if (key === burnKey) return
  renderBurn(items)
}

function startBurnPoll() {
  window.clearInterval(burnPoll)
  burnPoll = window.setInterval(() => {
    if (panelBurn.hidden) return
    refreshBurn().catch(() => {})
  }, 1000)
}

function burnStepText(step: string) {
  if (step === 'node') return '检查 Node'
  if (step === 'deps') return '安装依赖'
  if (step === 'ffmpeg') return '检查 ffmpeg'
  if (step === 'temp') return '检查 ffmpeg'
  if (step === 'nvidia') return '检查 NVIDIA 驱动'
  if (step === 'encoder') return '检查 NVIDIA 驱动'
  return ''
}

function paintBurnEnv(body: { ready?: boolean, installing?: boolean, step?: string, encoder?: string, error?: string, message?: string }) {
  burnSetup.disabled = body.installing === true
  burnSetup.textContent = body.installing ? '安装中' : '安装烧录环境'
  if (body.error) {
    burnEnv.hidden = false
    burnEnv.textContent = body.error
    return
  }
  if (body.installing) {
    burnEnv.hidden = false
    burnEnv.textContent = burnStepText(body.step || '')
    return
  }
  if (body.ready) {
    burnEnv.hidden = false
    const encoder = body.encoder === 'h264_nvenc' ? 'NVIDIA 硬件编码' : 'CPU 编码'
    burnEnv.textContent = `烧录环境已就绪，当前使用 ${encoder}`
    return
  }
  burnEnv.hidden = true
  burnEnv.textContent = ''
}

async function refreshBurnEnv() {
  paintBurnEnv(await client().getBurnEnv())
}

function startBurnEnvPoll() {
  window.clearInterval(burnEnvPoll)
  burnEnvPoll = window.setInterval(() => {
    if (panelBurn.hidden) return
    refreshBurnEnv().catch(() => {})
  }, 1000)
}

burnSetup.addEventListener('click', async () => {
  if (burnSetup.disabled) return
  try {
    paintBurnEnv(await client().setupBurnEnv())
    startBurnEnvPoll()
  } catch (reason) {
    showError(reason)
  }
})

function importKind(name: string) {
  const lower = name.toLowerCase()
  if (lower.endsWith('.zip')) return 'zip'
  if (lower.endsWith('.overlay.json')) return 'overlay'
  if (/\.(flv|mp4|webm|mov)$/.test(lower)) return 'video'
  return 'avatar'
}

function importStem(name: string) {
  return name.replace(/\.overlay\.json$/i, '').replace(/\.[^.]+$/, '')
}

tabRoles.addEventListener('click', () => {
  showConfig('roles')
  showRoleOverview()
  loadRoles().catch((reason) => showError(reason))
})
tabRoom.addEventListener('click', () => {
  showConfig('room')
  paintRoom().catch((reason) => showError(reason))
})
tabBasic.addEventListener('click', () => {
  showConfig('basic')
})
tabLibrary.addEventListener('click', () => {
  showConfig('library')
  refreshLibrary().catch((reason) => showError(reason))
})
tabBurn.addEventListener('click', () => {
  showConfig('burn')
  refreshBurn().catch((reason) => showError(reason))
  refreshBurnEnv().catch((reason) => showError(reason))
  startBurnPoll()
  startBurnEnvPoll()
})
tabProducts.addEventListener('click', () => {
  showConfig('products')
  if (productsLoaded) return
  loadProducts().catch((reason) => showError(reason instanceof Error ? reason : new Error('弹幕暂时无法加载')))
})
tabReports.addEventListener('click', () => {
  showConfig('reports')
  showReportPanel('list')
})
tabUsers.addEventListener('click', () => {
  showConfig('users')
  loadViewers().catch(showError)
})
tabStats.addEventListener('click', () => {
  showConfig('stats')
  statsError.hidden = true
  loadStats().catch(showError)
})
tabAccounts.addEventListener('click', () => {
  showConfig('accounts')
  loadAccounts().catch(showError)
})
tabReportList.addEventListener('click', () => showReportPanel('list'))
tabMutes.addEventListener('click', () => showReportPanel('mutes'))

function showReportPanel(name: 'list' | 'mutes') {
  panelReportList.hidden = name !== 'list'
  panelMutes.hidden = name !== 'mutes'
  tabReportList.setAttribute('aria-selected', String(name === 'list'))
  tabMutes.setAttribute('aria-selected', String(name === 'mutes'))
  if (name === 'list') loadReports().catch((reason) => showError(reason instanceof Error ? reason : new Error('举报暂时无法加载')))
  else loadMutes().catch((reason) => showError(reason instanceof Error ? reason : new Error('限制列表暂时无法加载')))
}

type ReportRow = {
  id: string
  status: string
  reporterName: string
  nickname: string
  reason: string
  text: string
  createdAt: number
  hostName: string
  handledTarget?: string
  handledMinutes?: number
  handledName?: string
}

function reportTime(value: number) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  const pad = (item: number) => String(item).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

function handledCopy(report: ReportRow) {
  if (report.status !== 'handled') return '待处理'
  const who = report.handledTarget === 'reporter' ? '举报者' : '被举报者'
  const name = report.handledName || ''
  const minutes = report.handledMinutes ? `${report.handledMinutes}分钟` : ''
  return `已限制${who}${name ? ` ${name}` : ''}发言${minutes ? ` ${minutes}` : ''}`
}

function renderReports(reports: ReportRow[]) {
  reportRows.replaceChildren()
  reportsEmpty.hidden = reports.length > 0
  for (const report of reports) {
    const card = document.createElement('article')
    card.className = 'report-card'
    card.dataset.id = report.id
    const fields = [
      ['举报者', report.reporterName || '玩家'],
      ['被举报者', report.nickname || '玩家'],
      ['举报原因', report.reason || ''],
      ['举报内容', report.text || ''],
      ['时间', reportTime(report.createdAt)],
      ['直播间主播', report.hostName || '未命名'],
      ['处理状态', handledCopy(report)],
    ]
    for (const [label, value] of fields) {
      const line = document.createElement('p')
      const title = document.createElement('strong')
      title.textContent = `${label}：`
      line.append(title, document.createTextNode(value))
      card.append(line)
    }
    const actions = document.createElement('div')
    actions.className = 'report-actions'
    const duration = document.createElement('select')
    duration.setAttribute('aria-label', '限制发言时长')
    for (const [minutes, label] of [['10', '10分钟'], ['30', '30分钟'], ['60', '1小时'], ['360', '6小时'], ['1440', '1天'], ['10080', '7天']] as const) {
      const option = document.createElement('option')
      option.value = minutes
      option.textContent = label
      duration.append(option)
    }
    const muteReporter = document.createElement('button')
    muteReporter.type = 'button'
    muteReporter.dataset.action = 'reporter'
    muteReporter.dataset.id = report.id
    muteReporter.textContent = '限制举报者发言'
    const muteReported = document.createElement('button')
    muteReported.type = 'button'
    muteReported.dataset.action = 'reported'
    muteReported.dataset.id = report.id
    muteReported.textContent = '限制被举报者发言'
    actions.append(duration, muteReporter, muteReported)
    card.append(actions)
    reportRows.append(card)
  }
}

async function loadReports() {
  const body = await client().getReports()
  renderReports(body.reports || [])
}

type MuteRow = { playerId: string, nickname: string, minutes: number, remainMs: number, reason: string }

function renderMutes(mutes: MuteRow[]) {
  muteRows.replaceChildren()
  mutesEmpty.hidden = mutes.length > 0
  for (const mute of mutes) {
    const card = document.createElement('article')
    card.className = 'report-card'
    const fields = [
      ['被限制用户', mute.nickname || '玩家'],
      ['时长', `${muteDurationCopy((mute.minutes || 1) * 60 * 1000)}（剩余 ${muteDurationCopy(mute.remainMs)}）`],
      ['原因', mute.reason || '因发言不当，被其他用户举报弹幕'],
    ]
    for (const [label, value] of fields) {
      const line = document.createElement('p')
      const title = document.createElement('strong')
      title.textContent = `${label}：`
      line.append(title, document.createTextNode(value))
      card.append(line)
    }
    const actions = document.createElement('div')
    actions.className = 'report-actions'
    const lift = document.createElement('button')
    lift.type = 'button'
    lift.dataset.playerId = mute.playerId
    lift.textContent = '解除限制'
    actions.append(lift)
    card.append(actions)
    muteRows.append(card)
  }
}

async function loadMutes() {
  mutesEmpty.hidden = true
  const body = await client().getMutes()
  renderMutes(body.mutes || [])
}

muteRows.addEventListener('click', async (event) => {
  const button = (event.target as HTMLElement).closest('button')
  if (!button?.dataset.playerId) return
  try {
    const body = await client().unmute(button.dataset.playerId)
    renderMutes(body.mutes || [])
    showNote('已解除限制')
  } catch (reason) {
    showError(reason)
  }
})

reportRows.addEventListener('click', async (event) => {
  const button = (event.target as HTMLElement).closest('button')
  if (!button?.dataset.id || !button.dataset.action) return
  const minutes = Number(button.closest('article')?.querySelector('select')?.value || 10)
  try {
    const body = await client().muteReport(button.dataset.id, { target: button.dataset.action, minutes })
    renderReports(body.reports || [])
    showNote(button.dataset.action === 'reporter' ? '已限制举报者发言' : '已限制被举报者发言')
  } catch (reason) {
    showError(reason)
  }
})

async function loadProducts(refresh = false) {
  productsLoading.hidden = false
  productsEmpty.hidden = true
  try {
    const body = refresh ? await client().refreshProducts() : await client().getProducts()
    fillProductRows(body.items || [])
    productsLoaded = true
    productsLoading.hidden = true
  } catch (reason) {
    productsLoading.hidden = true
    throw reason
  }
}

function fillProductRows(items: { itemId: string, name: string, exchangePrice: number, enabled?: boolean, seconds?: number }[]) {
  productRows.replaceChildren()
  productsEmpty.hidden = items.length > 0
  for (const item of items) {
    const card = document.createElement('article')
    card.className = 'product-card'
    card.dataset.itemId = item.itemId
    const name = document.createElement('h3')
    name.textContent = item.name
    const price = document.createElement('p')
    price.textContent = diamondLabel(item.exchangePrice)
    const enable = document.createElement('label')
    enable.className = 'product-enable'
    const shelf = document.createElement('input')
    shelf.type = 'checkbox'
    shelf.checked = item.enabled === true
    shelf.dataset.role = 'enabled'
    enable.append(shelf, document.createTextNode(' 启用'))
    const duration = document.createElement('label')
    duration.textContent = '时长（秒）'
    const seconds = document.createElement('input')
    seconds.type = 'number'
    seconds.min = '0'
    seconds.max = '86400'
    seconds.step = '1'
    seconds.value = String(Number.isInteger(item.seconds) ? item.seconds : 0)
    seconds.dataset.role = 'seconds'
    duration.append(seconds)
    card.append(name, price, enable, duration)
    productRows.append(card)
  }
}

refreshProducts.addEventListener('click', () => {
  loadProducts(true).catch((reason) => showError(reason instanceof Error ? reason : new Error('弹幕暂时无法加载')))
})
saveProducts.addEventListener('click', async () => {
  const items = Array.from(productRows.querySelectorAll<HTMLElement>('.product-card')).map((card) => ({
    itemId: card.dataset.itemId,
    enabled: (card.querySelector('[data-role="enabled"]') as HTMLInputElement).checked,
    seconds: Number((card.querySelector('[data-role="seconds"]') as HTMLInputElement).value),
  }))
  try {
    const body = await client().saveProducts({ items })
    fillProductRows(body.items || [])
    productsLoaded = true
    showNote('弹幕已保存')
  } catch (reason) {
    showError(reason instanceof Error ? reason : new Error('弹幕暂时无法加载'))
  }
})
const officialSecretMask = document.querySelector<HTMLElement>('#official-secret-mask')!
const testSecretMask = document.querySelector<HTMLElement>('#test-secret-mask')!
const officialKeyMask = document.querySelector<HTMLElement>('#official-key-mask')!
const testKeyMask = document.querySelector<HTMLElement>('#test-key-mask')!
const rtmpUrl = document.querySelector<HTMLElement>('#rtmp-url')!

function client() {
  return api('', () => sessionStorage.getItem('live.admin.session') || '')
}

const adminMediaCache = new Map<string, Promise<string>>()

function showAdminMedia(src: string) {
  const value = String(src || '')
  if (!value.startsWith('/api/admin/')) return Promise.resolve(value)
  const cached = adminMediaCache.get(value)
  if (cached) return cached
  const pending = loadAdminMedia(value, () => sessionStorage.getItem('live.admin.session') || '')
  adminMediaCache.set(value, pending)
  return pending
}

function currentAdminName() {
  return sessionStorage.getItem(ADMIN_USER) || ''
}

function showLogin() {
  adminLoginForm.hidden = false
  adminShell.hidden = true
}

function showAdminShell() {
  adminLoginForm.hidden = true
  adminShell.hidden = false
}

function clearAdminSession() {
  sessionStorage.removeItem(ADMIN_SESSION)
  sessionStorage.removeItem(ADMIN_USER)
}

function formatLoginTime(value: string) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleString()
}

async function loadLoginLogs() {
  const body = await client().listLoginLogs()
  // GET /api/admin/login-logs
  const logs = body.logs || []
  loginLogRows.replaceChildren()
  loginLogEmpty.hidden = logs.length > 0
  for (const log of logs) {
    const row = document.createElement('li')
    const name = document.createElement('strong')
    name.textContent = log.username || ''
    const result = document.createElement('span')
    result.textContent = log.ok ? '成功' : '失败'
    const ip = document.createElement('span')
    ip.textContent = log.ip || ''
    const time = document.createElement('time')
    time.dateTime = log.at || ''
    time.textContent = formatLoginTime(log.at || '')
    row.append(name, result, ip, time)
    loginLogRows.append(row)
  }
}

async function openActionLogs() {
  const body = await client().listActionLogs()
  const logs = body.logs || []
  actionLogRows.replaceChildren()
  actionLogEmpty.hidden = logs.length > 0
  for (const log of logs) {
    const row = document.createElement('li')
    const name = document.createElement('strong')
    name.textContent = log.username || ''
    const action = document.createElement('span')
    action.textContent = log.action || ''
    const detail = document.createElement('span')
    detail.textContent = log.detail || ''
    const ip = document.createElement('span')
    ip.textContent = log.ip || ''
    const time = document.createElement('time')
    time.dateTime = log.at || ''
    time.textContent = formatLoginTime(log.at || '')
    row.append(name, action, detail, ip, time)
    actionLogRows.append(row)
  }
  actionLogDialog.showModal()
}

function danmakuKind(tier: string, name: string) {
  if (tier === 'blue') return '蓝色 SC'
  if (tier === 'green') return '绿色 SC'
  if (tier === 'yellow') return '黄色 SC'
  if (tier === 'red') return '红色 SC'
  return name || '普通弹幕'
}

function spendStatus(status: string) {
  if (status === 'charged') return '已扣费'
  if (status === 'returned') return '已退回'
  if (status === 'failed') return '扣费失败'
  return '待扣费'
}

type ViewerSpend = { at?: string, tier?: string, name?: string, price?: number, status?: string, text?: string }
type ViewerDay = {
  day: string
  lastLoginAt?: string
  loginBalance?: number | null
  spent?: number
  danmaku?: { plain?: number, blue?: number, green?: number, yellow?: number, red?: number }
  spends?: ViewerSpend[]
}
type ViewerUser = {
  id: string
  nickname?: string
  lastLoginAt?: string
  loginBalance?: number | null
  spent?: number
  danmaku?: { plain?: number, blue?: number, green?: number, yellow?: number, red?: number }
  spends?: ViewerSpend[]
  days?: ViewerDay[]
}

function formatDay(value: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!match) return value
  return `${Number(match[2])}月${Number(match[3])}日`
}

function spendList(spends: ViewerSpend[]) {
  if (!spends.length) {
    const empty = document.createElement('p')
    empty.className = 'mask'
    empty.textContent = '还没有消费明细'
    return empty
  }
  const list = document.createElement('ul')
  list.className = 'viewer-spends'
  for (const spend of spends) {
    const row = document.createElement('li')
    const time = spend.at ? formatLoginTime(spend.at) : ''
    row.textContent = `${time} · ${danmakuKind(spend.tier || '', spend.name || '')} · ${spend.price || 0} KK币 · ${spendStatus(spend.status || '')}${spend.text ? ` · ${spend.text}` : ''}`
    list.append(row)
  }
  return list
}

function daySummary(day: ViewerDay) {
  const counts = day.danmaku || {}
  return `消费 ${day.spent || 0} KK币 · 普通弹幕 ${counts.plain || 0} · 蓝色 SC ${counts.blue || 0} · 绿色 SC ${counts.green || 0} · 黄色 SC ${counts.yellow || 0} · 红色 SC ${counts.red || 0}`
}

function viewerCard(user: ViewerUser, balance?: number | null) {
  const card = document.createElement('article')
  card.className = 'report-card'
  card.dataset.id = user.id
  const head = document.createElement('div')
  head.className = 'viewer-card-head'
  const title = document.createElement('h3')
  title.textContent = user.nickname || '玩家'
  const refresh = document.createElement('button')
  refresh.type = 'button'
  refresh.textContent = '刷新'
  refresh.dataset.action = 'refresh'
  refresh.dataset.id = user.id
  head.append(title, refresh)
  const login = document.createElement('p')
  login.textContent = `登录时间 ${user.lastLoginAt ? formatLoginTime(user.lastLoginAt) : '未知'}`
  const coins = document.createElement('p')
  coins.textContent = `登录时 ${user.loginBalance == null ? '未知' : diamondLabel(user.loginBalance)}`
  card.append(head, login, coins)
  if (balance !== undefined) {
    const current = document.createElement('p')
    current.textContent = `当前 ${balance == null ? '未知' : diamondLabel(balance)}`
    card.append(current)
  }
  const counts = user.danmaku || {}
  const summary = document.createElement('p')
  summary.textContent = `消费 ${user.spent || 0} KK币 · 普通弹幕 ${counts.plain || 0} · 蓝色 SC ${counts.blue || 0} · 绿色 SC ${counts.green || 0} · 黄色 SC ${counts.yellow || 0} · 红色 SC ${counts.red || 0}`
  card.append(summary)
  const days = Array.isArray(user.days) ? user.days : []
  if (!days.length) {
    card.append(spendList(Array.isArray(user.spends) ? user.spends : []))
    return card
  }
  for (const day of days) {
    const block = document.createElement('section')
    block.className = 'viewer-day'
    const title = document.createElement('h4')
    title.textContent = formatDay(day.day)
    const login = document.createElement('p')
    login.textContent = `登录时间 ${day.lastLoginAt ? formatLoginTime(day.lastLoginAt) : '未知'}`
    const coins = document.createElement('p')
    coins.textContent = `登录时 ${day.loginBalance == null ? '未知' : diamondLabel(day.loginBalance)}`
    const detail = document.createElement('p')
    detail.textContent = daySummary(day)
    block.append(title, login, coins, detail, spendList(Array.isArray(day.spends) ? day.spends : []))
    card.append(block)
  }
  return card
}

async function loadViewers() {
  const body = await client().listViewers()
  // GET /api/admin/viewers
  const users = body.users || []
  viewerRows.replaceChildren()
  viewerEmpty.hidden = users.length > 0
  for (const user of users) viewerRows.append(viewerCard(user))
}

viewerRows.addEventListener('click', async (event) => {
  const button = (event.target as HTMLElement).closest('button')
  if (!button?.dataset.id || button.dataset.action !== 'refresh') return
  const card = button.closest('article')
  button.disabled = true
  try {
    const body = await client().refreshViewer(button.dataset.id)
    // GET /api/admin/viewers/:id
    if (card && body.user) card.replaceWith(viewerCard(body.user, body.balance ?? null))
    showNote('用户数据已刷新')
  } catch (reason) {
    showError(reason)
    button.disabled = false
  }
})

async function loadAccounts() {
  const body = await client().listUsers()
  // GET /api/admin/users
  accountRows.replaceChildren()
  for (const user of body.users || []) {
    const row = document.createElement('li')
    const name = document.createElement('strong')
    name.textContent = user.username
    const password = document.createElement('span')
    password.textContent = user.password
    const next = document.createElement('input')
    next.type = 'text'
    next.placeholder = '新密码'
    const save = document.createElement('button')
    save.type = 'button'
    save.textContent = '修改密码'
    save.addEventListener('click', () => {
      client().saveUserPassword(user.username, next.value).then(async () => {
        if (user.username === currentAdminName()) {
          clearAdminSession()
          showLogin()
          return
        }
        await loadAccounts()
        showNote('密码已修改')
      }).catch(showError)
    })
    row.append(name, password, next, save)
    if (user.username !== 'admin') {
      const remove = document.createElement('button')
      remove.type = 'button'
      remove.textContent = '删除'
      remove.addEventListener('click', () => {
        client().deleteUser(user.username).then(async () => {
          if (user.username === currentAdminName()) {
            clearAdminSession()
            showLogin()
            return
          }
          await loadAccounts()
          showNote('用户已删除')
        }).catch((reason) => {
          showError(reason instanceof Error ? reason : new Error('admin 账户不能删除'))
        })
      })
      row.append(remove)
    }
    const record = document.createElement('button')
    record.type = 'button'
    record.textContent = '记录'
    record.addEventListener('click', () => {
      openActionLogs().catch(showError)
    })
    row.append(record)
    accountRows.append(row)
  }
  await loadLoginLogs()
  await loadAdminAccess()
}

async function loadAdminAccess() {
  const body = await client().getAdminAccess()
  adminCurrentIp.textContent = body.currentIp || ''
  adminAllowRows.replaceChildren()
  for (const ip of body.allowIps || []) {
    const row = document.createElement('li')
    const text = document.createElement('span')
    text.textContent = ip
    const remove = document.createElement('button')
    remove.type = 'button'
    remove.textContent = '删除'
    remove.addEventListener('click', () => {
      const next = (body.allowIps || []).filter((item: string) => item !== ip)
      client().saveAdminAccess(next).then(async () => {
        await loadAdminAccess()
        showNote('允许 IP 已更新')
      }).catch((reason) => {
        showError(reason instanceof Error ? reason : new Error('不能删除当前访问 IP'))
      })
    })
    row.append(text, remove)
    adminAllowRows.append(row)
  }
  const locked = body.lockedIps || []
  adminLockedRows.replaceChildren()
  adminLockedEmpty.hidden = locked.length > 0
  for (const ip of locked) {
    const row = document.createElement('li')
    const text = document.createElement('span')
    text.textContent = ip
    const unlock = document.createElement('button')
    unlock.type = 'button'
    unlock.textContent = '解除锁定'
    unlock.addEventListener('click', () => {
      client().unlockAdminIp(ip).then(async () => {
        await loadAdminAccess()
        showNote('已解除锁定')
      }).catch(showError)
    })
    row.append(text, unlock)
    adminLockedRows.append(row)
  }
}

async function enterAdmin() {
  try {
    await client().listUsers()
    showAdminShell()
    showConfig('roles')
    refreshLive().catch(() => {})
    await load()
    await refreshLive()
    await loadAccounts()
  } catch {
    clearAdminSession()
    showLogin()
  }
}

function showToast(message: string, ok = false) {
  toast.hidden = !message
  toast.classList.toggle('ok', ok)
  toast.textContent = message
  window.clearTimeout(toastTimer)
  if (!message) return
  toastTimer = window.setTimeout(() => {
    toast.hidden = true
    toast.textContent = ''
  }, 3200)
}

function showError(reason: unknown) {
  showToast(reason instanceof Error ? reason.message : '保存失败')
}

function showNote(message: string) {
  showToast(message, true)
}

function fill(form: HTMLFormElement, values: Record<string, string>) {
  for (const [key, value] of Object.entries(values)) {
    const field = form.elements.namedItem(key)
    if (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement || field instanceof HTMLSelectElement) {
      field.value = value
    }
  }
}

function fillVoicePresets(select: HTMLSelectElement, voices: { id: string, name: string }[]) {
  select.innerHTML = '<option value="">手写声音</option>'
  for (const voice of voices) {
    const option = document.createElement('option')
    option.value = voice.id
    option.textContent = voice.name
    select.append(option)
  }
}

async function loadVoices() {
  fillVoicePresets(roleVoicePresetInput(), [])
  try {
    const body = await client().voices()
    const voices = body.voices || []
    fillVoicePresets(roleVoicePresetInput(), voices)
  } catch {
    fillVoicePresets(roleVoicePresetInput(), [])
  }
  if (!editingRoleId) return
  const current = roleVoiceInput().value
  roleVoicePresetInput().value = [...roleVoicePresetInput().options].some((option) => option.value && option.value === current) ? current : ''
}

async function load() {
  showToast('')
  const [funloom, guhwoo, schedule, videos, roles, keys, tms] = await Promise.all([
    client().getFunloom(),
    client().getGuhwoo(),
    client().getSchedule(),
    client().recordings(),
    client().getRoles(),
    client().accountKeys(),
    client().getTms(),
  ])
  renderRoles(roles.roles || [])
  roomRoles = roles.roles || []
  roomSchedule = schedule
  renderLibrary(videos.groups || [])
  fill(basicForm, {
    replayUrl: schedule.replayUrl || '',
    exitUrl: schedule.exitUrl || '',
    virtualOnline: String(schedule.virtualOnline || 0),
  })
  ;(basicForm.elements.namedItem('saveVideo') as HTMLInputElement).checked = Boolean(schedule.saveVideo)
  applyBurnSwitch(schedule)
  ;(basicForm.elements.namedItem('officialApiKey') as HTMLInputElement).value = ''
  ;(basicForm.elements.namedItem('testApiKey') as HTMLInputElement).value = ''
  showAccountKeys(keys)
  showTms(tms)
  showFunloom(funloom)
  fill(guhwooForm, {
    ingestHost: guhwoo.ingestHost || '',
    ingestPort: guhwoo.ingestPort ? String(guhwoo.ingestPort) : '1935',
  })
  rtmpUrl.textContent = guhwoo.rtmpUrl ? `Guhwoo 推流地址 ${guhwoo.rtmpUrl}` : '保存后生成推流地址。主机必须是公网地址，Guhwoo 不会推到本机回环地址。'
  await loadVoices()
}

roleVoicePresetInput().addEventListener('change', () => {
  if (roleVoicePresetInput().value) roleVoiceInput().value = roleVoicePresetInput().value
})

document.querySelector<HTMLButtonElement>('#unlock-lives')!.addEventListener('click', async () => {
  try {
    const result = await client().unlockLives()
    if (result.schedule) {
      roomSchedule = result.schedule
    }
    const leftover = [...(result.remaining?.official || []), ...(result.remaining?.roleTest || [])]
    if (leftover.length) showError(new Error('还有会话没有关掉，请稍后再试'))
    else showNote('已解锁所有直播')
    paintRoomLive()
  } catch (reason) {
    showError(reason)
  }
})

basicForm.addEventListener('submit', async (event) => {
  event.preventDefault()
  const data = new FormData(basicForm)
  try {
    const saved = await client().saveSchedule({
      enabled: false,
      startTime: roomSchedule?.startTime || '09:00',
      endTime: roomSchedule?.endTime || '22:00',
      replayUrl: String(data.get('replayUrl') || ''),
      exitUrl: String(data.get('exitUrl') || ''),
      saveVideo: (basicForm.elements.namedItem('saveVideo') as HTMLInputElement).checked,
      recordBurn: (basicForm.elements.namedItem('recordBurn') as HTMLInputElement).checked,
      slots: [],
      virtualOnline: Number(data.get('virtualOnline') || 0),
    })
    roomSchedule = saved
    applyBurnSwitch(saved)
    paintRoomLive()
    const keys = await client().saveAccountKeys({
      apiKey: String(data.get('officialApiKey') || ''),
      testApiKey: String(data.get('testApiKey') || ''),
    })
    ;(basicForm.elements.namedItem('officialApiKey') as HTMLInputElement).value = ''
    ;(basicForm.elements.namedItem('testApiKey') as HTMLInputElement).value = ''
    showAccountKeys(keys)
    showNote('基础设置已保存')
  } catch (reason) {
    showError(reason)
  }
})

function showFunloom(funloom: {
  active?: string
  official?: { appId?: string, apiBaseUrl?: string, frontendBaseUrl?: string, hostOrigin?: string, appSecretMask?: string | null }
  test?: { appId?: string, apiBaseUrl?: string, frontendBaseUrl?: string, hostOrigin?: string, appSecretMask?: string | null }
}) {
  const official = funloom.official || {}
  const test = funloom.test || {}
  fill(funloomForm, {
    officialAppId: official.appId || '',
    officialApiBaseUrl: official.apiBaseUrl || '',
    officialFrontendBaseUrl: official.frontendBaseUrl || '',
    officialHostOrigin: official.hostOrigin || '',
    testAppId: test.appId || '',
    testApiBaseUrl: test.apiBaseUrl || '',
    testFrontendBaseUrl: test.frontendBaseUrl || '',
    testHostOrigin: test.hostOrigin || '',
  })
  const active = funloom.active === 'test' ? 'test' : 'official'
  for (const input of funloomForm.querySelectorAll<HTMLInputElement>('input[name="funloomActive"]')) {
    input.checked = input.value === active
  }
  ;(funloomForm.elements.namedItem('officialAppSecret') as HTMLInputElement).value = ''
  ;(funloomForm.elements.namedItem('testAppSecret') as HTMLInputElement).value = ''
  officialSecretMask.textContent = official.appSecretMask ? `已保存应用密钥 ${official.appSecretMask}` : '尚未保存应用密钥'
  testSecretMask.textContent = test.appSecretMask ? `已保存应用密钥 ${test.appSecretMask}` : '尚未保存应用密钥'
}

function funloomProfile(data: FormData, prefix: 'official' | 'test') {
  return {
    appId: String(data.get(prefix + 'AppId') || ''),
    appSecret: String(data.get(prefix + 'AppSecret') || ''),
    apiBaseUrl: String(data.get(prefix + 'ApiBaseUrl') || ''),
    frontendBaseUrl: String(data.get(prefix + 'FrontendBaseUrl') || ''),
    hostOrigin: String(data.get(prefix + 'HostOrigin') || ''),
  }
}

funloomForm.addEventListener('submit', async (event) => {
  event.preventDefault()
  const data = new FormData(funloomForm)
  try {
    const saved = await client().saveFunloom({
      active: String(data.get('funloomActive') || 'official'),
      official: funloomProfile(data, 'official'),
      test: funloomProfile(data, 'test'),
    })
    showFunloom(saved)
    if (saved.refreshError) showError(new Error(saved.refreshError))
    else showNote(saved.switched ? '已切换 Funloom 配置，观众需要重新登录' : '登录参数已保存')
  } catch (reason) {
    showError(reason)
  }
})

function ingestPayload(data: FormData) {
  return {
    ingestHost: String(data.get('ingestHost') || ''),
    ingestPort: String(data.get('ingestPort') || ''),
  }
}

function showAccountKeys(keys: { apiKeyMask?: string | null, testApiKeyMask?: string | null }) {
  officialKeyMask.textContent = keys.apiKeyMask ? `已保存正式 key ${keys.apiKeyMask}` : '尚未保存正式 key'
  testKeyMask.textContent = keys.testApiKeyMask ? `已保存测试 key ${keys.testApiKeyMask}` : '尚未保存测试 key'
}

function showTms(saved: { enabled?: boolean, secretId?: string, secretKeyMask?: string | null, bizType?: string, region?: string }) {
  ;(tmsForm.elements.namedItem('tmsEnabled') as HTMLInputElement).checked = saved.enabled === true
  ;(tmsForm.elements.namedItem('tmsSecretId') as HTMLInputElement).value = saved.secretId || ''
  ;(tmsForm.elements.namedItem('tmsSecretKey') as HTMLInputElement).value = ''
  ;(tmsForm.elements.namedItem('tmsBizType') as HTMLInputElement).value = saved.bizType || ''
  ;(tmsForm.elements.namedItem('tmsRegion') as HTMLInputElement).value = saved.region || 'ap-guangzhou'
  tmsSecretMask.textContent = saved.secretKeyMask ? `已保存 SecretKey ${saved.secretKeyMask}` : '尚未保存 SecretKey'
}

tmsForm.addEventListener('submit', async (event) => {
  event.preventDefault()
  const data = new FormData(tmsForm)
  try {
    const saved = await client().saveTms({
      enabled: (tmsForm.elements.namedItem('tmsEnabled') as HTMLInputElement).checked,
      secretId: String(data.get('tmsSecretId') || ''),
      secretKey: String(data.get('tmsSecretKey') || ''),
      bizType: String(data.get('tmsBizType') || ''),
      region: String(data.get('tmsRegion') || ''),
    })
    showTms(saved)
    showNote('内容安全设置已保存')
  } catch (reason) {
    showError(reason)
  }
})

function showRoleAccount(saved: { rtmpUrl?: string | null }) {
  rtmpUrl.textContent = saved.rtmpUrl ? `Guhwoo 推流地址 ${saved.rtmpUrl}` : '保存后生成推流地址'
}

function showRoleOverview() {
  roleOverview.hidden = false
  roleEditor.hidden = true
  syncRoleTestPresence()
}

function showRoleEditor() {
  showConfig('roles')
  roleOverview.hidden = true
  roleEditor.hidden = false
  syncRoleTestPresence()
}

function clock(seconds: number) {
  const safe = Number.isInteger(seconds) && seconds > 0 ? seconds : 0
  return `${String(Math.floor(safe / 60)).padStart(2, '0')}:${String(safe % 60).padStart(2, '0')}`
}

function roleNameInput() { return document.querySelector<HTMLInputElement>('#role-name')! }
function cooldownChoice(value: unknown) {
  const number = Number(value)
  return number === 1 || number === 3 || number === 5 ? String(number) : '2'
}
function roleGenderInput() { return document.querySelector<HTMLSelectElement>('#role-gender')! }
function roleTitleInput() { return document.querySelector<HTMLInputElement>('#role-room-title')! }
function roleLookInput() { return document.querySelector<HTMLTextAreaElement>('#role-look')! }
function roleOpeningInput() { return document.querySelector<HTMLTextAreaElement>('#role-opening')! }
function roleBoundaryInput() { return document.querySelector<HTMLTextAreaElement>('#role-boundary')! }
function roleVoicePresetInput() { return document.querySelector<HTMLSelectElement>('#role-voice-preset')! }
function roleVoiceInput() { return document.querySelector<HTMLInputElement>('#role-voice')! }
function roleVoiceSourceInput() { return document.querySelector<HTMLSelectElement>('#role-voice-source')! }
function roleBrainInput() { return document.querySelector<HTMLSelectElement>('#role-brain')! }
function roleAspectInput() { return document.querySelector<HTMLSelectElement>('#role-aspect')! }
function roleDurationInput() { return document.querySelector<HTMLInputElement>('#role-duration')! }
function roleIdleTimeoutInput() { return document.querySelector<HTMLInputElement>('#role-idle-timeout')! }
function roleMinReplyLinesInput() { return document.querySelector<HTMLInputElement>('#role-min-reply-lines')! }
function roleMaxReplyLinesInput() { return document.querySelector<HTMLInputElement>('#role-max-reply-lines')! }
function roleIdlePromptInput() { return document.querySelector<HTMLTextAreaElement>('#role-idle-prompt')! }

function openingEditorFace() {
  return editorFaces.find((face) => face.opening) || editorFaces[0]
}

function paintPhone() {
  const title = roleTitleInput().value.trim() || roleNameInput().value.trim() || '直播间'
  document.querySelector<HTMLElement>('#role-phone-title')!.textContent = title
  const stage = document.querySelector<HTMLElement>('#role-phone-stage')!
  const cover = document.querySelector<HTMLElement>('#role-phone-cover')!
  const image = openingEditorFace()?.image || ''
  stage.classList.toggle('has-image', Boolean(image))
  stage.style.backgroundImage = ''
  if (image) {
    showAdminMedia(image).then((src) => {
      stage.style.backgroundImage = `url("${src.replace(/"/g, '')}")`
    }).catch(() => {})
  }
  cover.textContent = image ? '' : '待上传封面'
  cover.hidden = roleTestRunning
  fitRolePhone()
}

function renderReplays() {
  const list = document.querySelector<HTMLElement>('#role-replays')!
  const empty = document.querySelector<HTMLElement>('#role-replay-empty')!
  list.replaceChildren()
  empty.hidden = editorReplays.length > 0
  editorReplays.forEach((replay) => {
    const card = document.createElement('article')
    card.className = 'replay-card'
    const thumb = replayPreview(replay.id, 'replay-thumb')
    const title = document.createElement('input')
    title.type = 'text'
    title.maxLength = 32
    title.placeholder = '回放标题'
    title.value = replay.title || ''
    title.setAttribute('aria-label', '回放标题')
    const time = document.createElement('span')
    time.textContent = `${clock(replay.seconds)} · ${replay.source === 'upload' ? '上传' : '录制'}`
    const actions = document.createElement('div')
    actions.className = 'role-mini'
    for (const [action, label] of [['title-replay', '保存标题'], ['show-replay', replay.shown ? '取消显示' : '显示'], ['delete-replay', '删除']] as const) {
      const button = document.createElement('button')
      button.type = 'button'
      button.textContent = label
      button.dataset.action = action
      button.dataset.id = replay.id
      button.dataset.shown = String(replay.shown === true)
      actions.append(button)
    }
    card.append(thumb, title, time, actions)
    list.append(card)
  })
}

async function loadRoleReplays() {
  if (!editingRoleId) {
    editorReplays = []
    renderReplays()
    return
  }
  const body = await client().roleRecordings(editingRoleId)
  editorReplays = (body.recordings || []).filter((replay: RoleReplay) => replay.source === 'upload')
  renderReplays()
}

function renderFaces() {
  const list = document.querySelector<HTMLElement>('#role-faces')!
  list.replaceChildren()
  if (!editorFaces.some((face) => face.opening) && editorFaces[0]) editorFaces[0].opening = true
  editorFaces.forEach((face, index) => {
    const card = document.createElement('article')
    card.className = face.opening ? 'face-card is-opening' : 'face-card'
    const thumb = document.createElement('div')
    thumb.className = 'face-thumb'
    thumb.textContent = face.image ? '换一张' : `第${['一', '二', '三', '四', '五', '六', '七', '八', '九', '十', '十一', '十二'][index] || index + 1}张`
    if (face.image) {
      thumb.classList.add('has-image')
      showAdminMedia(face.image).then((src) => {
        thumb.style.backgroundImage = `url("${src.replace(/"/g, '')}")`
      }).catch(() => {})
    }
    thumb.setAttribute('role', 'button')
    thumb.tabIndex = 0
    thumb.title = face.image ? '更换图片' : '上传图片'
    const pickFaceImage = () => {
      faceFileIndex = index
      document.querySelector<HTMLInputElement>('#role-face-file')!.click()
    }
    thumb.addEventListener('click', pickFaceImage)
    thumb.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault()
        pickFaceImage()
      }
    })
    const body = document.createElement('div')
    const top = document.createElement('div')
    top.className = 'face-top'
    const openingLabel = document.createElement('label')
    const opening = document.createElement('input')
    opening.type = 'radio'
    opening.name = 'role-face-opening'
    opening.checked = face.opening
    opening.disabled = !face.image && !face.opening
    opening.addEventListener('change', () => {
      if (!face.image) return
      editorFaces.forEach((item, itemIndex) => { item.opening = itemIndex === index })
      renderFaces()
      paintPhone()
    })
    openingLabel.append(opening, document.createTextNode('开场'))
    const name = document.createElement('input')
    name.className = 'face-name'
    name.maxLength = 16
    name.value = face.name
    name.placeholder = '差分名称'
    name.addEventListener('input', () => { editorFaces[index].name = name.value })
    name.addEventListener('blur', () => renderFaces())
    top.append(openingLabel, name)
    if (editorFaces.length > 1) {
      const remove = document.createElement('button')
      remove.type = 'button'
      remove.className = 'linkish'
      remove.textContent = '删除'
      remove.addEventListener('click', () => {
        const wasOpening = editorFaces[index].opening
        editorFaces.splice(index, 1)
        if (wasOpening && editorFaces[0]) {
          editorFaces.forEach((item, itemIndex) => { item.opening = itemIndex === 0 })
        }
        renderFaces()
        paintPhone()
      })
      top.append(remove)
    }
    body.append(top)
    if (editorFaces.length > 1) {
      const jump = document.createElement('p')
      jump.className = 'role-help'
      jump.textContent = '从这张能直接换到'
      const chips = document.createElement('div')
      chips.className = 'face-chips'
      editorFaces.forEach((other, otherIndex) => {
        if (otherIndex === index || !other.id) return
        const chip = document.createElement('button')
        chip.type = 'button'
        chip.textContent = other.name.trim() || '差分'
        chip.setAttribute('aria-pressed', String(face.targets.includes(other.id)))
        chip.addEventListener('click', () => {
          const target = other.id!
          const has = editorFaces[index].targets.includes(target)
          editorFaces[index].targets = has ? editorFaces[index].targets.filter((item) => item !== target) : [...editorFaces[index].targets, target]
          renderFaces()
        })
        chips.append(chip)
      })
      const condition = document.createElement('input')
      condition.value = face.condition
      condition.maxLength = 80
      condition.placeholder = '如：被惹急了、作势要走'
      condition.addEventListener('input', () => { editorFaces[index].condition = condition.value })
      const roundsLabel = document.createElement('label')
      roundsLabel.textContent = '自动切换后最多停留几轮'
      const rounds = document.createElement('input')
      rounds.type = 'number'
      rounds.min = '1'
      rounds.step = '1'
      rounds.placeholder = '不限'
      rounds.value = face.maxRounds && face.maxRounds !== '不限' ? face.maxRounds : ''
      rounds.addEventListener('input', () => { editorFaces[index].maxRounds = rounds.value.trim() || '不限' })
      roundsLabel.append(rounds)
      body.append(jump, chips, condition, roundsLabel)
    }
    card.append(thumb, body)
    list.append(card)
  })
}

function readVideoSeconds(file: File) {
  return new Promise<number>((resolve) => {
    const url = URL.createObjectURL(file)
    const video = document.createElement('video')
    video.preload = 'metadata'
    video.onloadedmetadata = () => {
      const seconds = Math.round(video.duration)
      URL.revokeObjectURL(url)
      resolve(Number.isFinite(seconds) ? Math.min(seconds, 86400) : 0)
    }
    video.onerror = () => {
      URL.revokeObjectURL(url)
      resolve(0)
    }
    video.src = url
  })
}

function readFaceImage(file: File) {
  return new Promise<string>((resolve, reject) => {
    if (file.size > 1500000) {
      reject(new Error('图片需小于 1.5MB'))
      return
    }
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result || ''))
    reader.onerror = () => reject(new Error('图片读取失败'))
    reader.readAsDataURL(file)
  })
}

async function openRole(id: string) {
  const [role, replayBody] = await Promise.all([
    client().getRole(id),
    client().roleRecordings(id),
  ])
  editingRoleId = role.id
  editorActive = role.active === true
  editorReplays = (replayBody.recordings || []).filter((replay: RoleReplay) => replay.source === 'upload')
  editorFaces = (role.faces || []).map((item: RoleFace) => ({
    id: item.id || '',
    name: item.name,
    image: item.image || '',
    opening: item.opening === true,
    targets: item.targets || [],
    condition: item.condition || '',
    maxRounds: item.maxRounds || '不限',
  }))
  if (editorFaces.length === 0) {
    editorFaces = [{ id: '', name: '差分1', image: role.image || '', opening: true, targets: [], condition: '', maxRounds: '不限' }]
  }
  if (!editorFaces.some((face) => face.opening)) editorFaces[0].opening = true
  roleNameInput().value = role.hostName || ''
  roleGenderInput().value = role.gender === '男' || role.gender === '女' ? role.gender : ''
  roleTitleInput().value = role.roomTitle || ''
  roleLookInput().value = role.personaLook || role.persona || role.description || ''
  roleOpeningInput().value = role.openingVoice || ''
  roleBoundaryInput().value = role.boundary || ''
  roleVoiceInput().value = role.voice || ''
  roleVoicePresetInput().value = [...roleVoicePresetInput().options].some((option) => option.value && option.value === role.voice) ? role.voice : ''
  roleVoiceSourceInput().value = role.voiceSource === 'client' ? 'client' : 'platform'
  roleBrainInput().value = role.brain === 'none' ? 'none' : 'hosted'
  roleAspectInput().value = role.aspectRatio === '9:16' || role.aspectRatio === '16:9' ? role.aspectRatio : 'auto'
  roleDurationInput().value = role.maxDurationSeconds ? String(role.maxDurationSeconds) : ''
  roleIdleTimeoutInput().value = role.idleTimeoutSeconds ? String(role.idleTimeoutSeconds) : ''
  roleMinReplyLinesInput().value = role.minReplyLines != null ? String(role.minReplyLines) : ''
  roleMaxReplyLinesInput().value = role.maxReplyLines != null ? String(role.maxReplyLines) : ''
  roleIdlePromptInput().value = idleField(role)
  ;(document.querySelector<HTMLInputElement>('#role-auto-switch')!).checked = role.autoSwitch !== false
  document.querySelector<HTMLSelectElement>('#role-auto-cooldown')!.value = cooldownChoice(role.autoSwitchCooldown)
  renderReplays()
  renderFaces()
  savedSnapshot = roleSnapshot()
  document.querySelector<HTMLButtonElement>('#role-tab-edit')!.setAttribute('aria-selected', 'true')
  document.querySelector<HTMLButtonElement>('#role-tab-test')!.setAttribute('aria-selected', 'false')
  document.querySelector<HTMLElement>('#role-edit-pane')!.hidden = false
  document.querySelector<HTMLElement>('#role-test-pane')!.hidden = true
  showRoleEditor()
  paintPhone()
  void restoreRoleTest().catch(showError)
}

function roleTestIsThisRole(state: { roleId?: string, hostName?: string } | null) {
  if (!state) return false
  if (state.roleId) return state.roleId === editingRoleId
  return !state.hostName || state.hostName === roleNameInput().value.trim()
}

function roleTestBusy(state: { status?: string } | null) {
  return Boolean(state && (state.status === 'live' || state.status === 'starting'))
}

async function restoreRoleTest() {
  const state = await client().roleTest().catch(() => null)
  if (!roleTestBusy(state) || !roleTestIsThisRole(state)) {
    showRoleTestLive(false)
    return
  }
  const seq = ++roleTestSeq
  showRoleTestStarting()
  showRoleTestProgress(state)
  const live = state.status === 'live' ? state : await waitForRoleTestLive(seq)
  if (!live || seq !== roleTestSeq) return
  await startRoleTestRoom({
    hostName: live.hostName || roleNameInput().value.trim() || '主播',
    aspectRatio: roleAspectInput().value,
    playbackUrl: live.playbackUrl || '/media/role-test.flv',
    stages: live.stages || state.stages || [],
  })
  if (seq !== roleTestSeq) return
  showRoleTestLive(true)
  syncRoleTestPresence()
}

function roleSnapshot() {
  return JSON.stringify({
    hostName: roleNameInput().value.trim() || '新角色',
    gender: roleGenderInput().value,
    roomTitle: roleTitleInput().value.trim(),
    personaLook: roleLookInput().value.trim(),
    openingVoice: roleOpeningInput().value.trim(),
    voice: roleVoiceInput().value.trim(),
    voiceSource: roleVoiceSourceInput().value,
    brain: roleBrainInput().value,
    aspectRatio: roleAspectInput().value,
    maxDurationSeconds: roleDurationInput().value,
    idleTimeoutSeconds: roleIdleTimeoutInput().value,
    minReplyLines: roleMinReplyLinesInput().value,
    maxReplyLines: roleMaxReplyLinesInput().value,
    idlePrompt: roleIdlePromptInput().value,
    boundary: roleBoundaryInput().value.trim(),
    autoSwitch: document.querySelector<HTMLInputElement>('#role-auto-switch')!.checked,
    autoSwitchCooldown: Number(document.querySelector<HTMLSelectElement>('#role-auto-cooldown')!.value),
    faces: editorFaces.map((face) => ({ ...face, id: face.id || '', name: face.name.trim() || '差分', opening: face.opening === true })),
  })
}

function showRoleTestLive(on: boolean) {
  roleTestRunning = on
  document.querySelector<HTMLElement>('#role-phone-rest')!.hidden = on
  document.querySelector<HTMLElement>('#role-phone-cover')!.hidden = on
  const button = document.querySelector<HTMLButtonElement>('#role-test-toggle')!
  button.textContent = on ? '停止测试' : '开始测试'
  if (!on) {
    window.clearInterval(roleTestPoll)
    hideRoleTestProgress()
    stopRoleTestRoom()
  }
  paintPhone()
}

function showRoleTestStarting() {
  roleTestRunning = true
  document.querySelector<HTMLButtonElement>('#role-test-toggle')!.textContent = '停止测试'
  showRoleTestProgress({ stage: '正在开始测试', stages: [{ text: '正在开始测试' }] })
  paintPhone()
  syncRoleTestPresence()
}

async function pollRoleTestStages(seq: number) {
  window.clearInterval(roleTestPoll)
  const tick = async () => {
    if (seq !== roleTestSeq) return
    const state = await client().roleTest().catch(() => null)
    if (!state || seq !== roleTestSeq) return
    if (state.status === 'starting' || state.status === 'live') showRoleTestProgress(state)
  }
  await tick()
  roleTestPoll = window.setInterval(() => { tick().catch(() => {}) }, 400)
}

async function waitForRoleTestLive(seq: number) {
  for (let i = 0; i < 150; i += 1) {
    if (seq !== roleTestSeq) return null
    const state = await client().roleTest().catch(() => null)
    if (state?.status === 'live') return state
    if (state && state.status !== 'starting') return null
    await new Promise((resolve) => window.setTimeout(resolve, 400))
  }
  throw new Error('等待开播超时')
}

async function startRoleTest(button: HTMLButtonElement) {
  const seq = ++roleTestSeq
  showRoleTestStarting()
  try {
    const current = await client().roleTest().catch(() => null)
    if (roleTestBusy(current) && !roleTestIsThisRole(current)) {
      showRoleTestProgress({ stage: '正在结束其他测试', stages: [{ text: '正在结束其他测试' }] })
    }
    const pending = client().startRoleTest(editingRoleId)
    await pollRoleTestStages(seq)
    const started = await pending
    if (seq !== roleTestSeq) return
    window.clearInterval(roleTestPoll)
    const stages = [...(started.stages || []), { text: '正在加载画面' }]
    showRoleTestProgress({ stage: '正在加载画面', stages })
    await startRoleTestRoom({
      hostName: started.hostName || roleNameInput().value.trim() || '主播',
      aspectRatio: roleAspectInput().value,
      playbackUrl: started.playbackUrl,
      stages: started.stages || [],
    })
    if (seq !== roleTestSeq) return
    showRoleTestLive(true)
    syncRoleTestPresence()
    showNote('测试已开始，画面只在左侧')
  } catch (reason) {
    if (seq !== roleTestSeq) return
    window.clearInterval(roleTestPoll)
    showRoleTestLive(false)
    throw reason
  } finally {
    button.disabled = false
  }
}

async function stopRoleTest() {
  roleTestSeq += 1
  window.clearInterval(roleTestPoll)
  window.clearTimeout(roleTestLeaveTimer)
  await client().stopRoleTest().catch((reason: { status?: number }) => {
    if (reason?.status !== 409) throw reason
  })
  showRoleTestLive(false)
  showNote('测试已停止')
}

function roleTestPageActive() {
  return document.visibilityState === 'visible' && !roleEditor.hidden && !panelRoles.hidden
}

function syncRoleTestPresence() {
  if (!roleTestRunning) {
    window.clearTimeout(roleTestLeaveTimer)
    roleTestLeaveTimer = 0
    return
  }
  if (roleTestPageActive()) {
    window.clearTimeout(roleTestLeaveTimer)
    roleTestLeaveTimer = 0
    resumeRoleTestRoom()
    client().roleTest().then((state) => {
      if (!roleTestRunning) return
      if (state.status !== 'live' && state.status !== 'starting') {
        showRoleTestLive(false)
        showNote('测试已停止')
      }
    }).catch(() => {})
    return
  }
  pauseRoleTestRoom()
  window.clearInterval(roleTestPoll)
  if (roleTestLeaveTimer) return
  roleTestLeaveTimer = window.setTimeout(() => {
    roleTestLeaveTimer = 0
    if (!roleTestRunning || roleTestPageActive()) return
    stopRoleTest().catch(showError)
  }, 5000)
}

async function saveRoleCard(published: boolean) {
  if (!editingRoleId) return
  if (published && roleGenderInput().value !== '男' && roleGenderInput().value !== '女') throw new Error('请选择性别')
  await client().saveRole(editingRoleId, {
    hostName: roleNameInput().value.trim() || '新角色',
    gender: roleGenderInput().value,
    roomTitle: roleTitleInput().value.trim(),
    personaLook: roleLookInput().value.trim(),
    openingVoice: roleOpeningInput().value.trim(),
    voice: roleVoiceInput().value.trim(),
    voiceSource: roleVoiceSourceInput().value,
    brain: roleBrainInput().value,
    aspectRatio: roleAspectInput().value,
    maxDurationSeconds: roleDurationInput().value,
    idleTimeoutSeconds: roleIdleTimeoutInput().value,
    minReplyLines: roleMinReplyLinesInput().value,
    maxReplyLines: roleMaxReplyLinesInput().value,
    idlePrompt: roleIdlePromptInput().value,
    boundary: roleBoundaryInput().value.trim(),
    autoSwitch: document.querySelector<HTMLInputElement>('#role-auto-switch')!.checked,
    autoSwitchCooldown: Number(document.querySelector<HTMLSelectElement>('#role-auto-cooldown')!.value),
    faces: editorFaces.map((face) => ({ ...face, id: face.id || '', name: face.name.trim() || '差分', opening: face.opening === true })),
    published,
    active: published && editorActive,
  })
  editorActive = published && editorActive
  await openRole(editingRoleId)
  showNote(published ? '角色卡已发布' : '草稿已保存')
}

guhwooForm.addEventListener('submit', async (event) => {
  event.preventDefault()
  const data = new FormData(guhwooForm)
  try {
    showRoleAccount(await client().saveGuhwoo(ingestPayload(data)))
    showNote('收流设置已保存')
  } catch (reason) {
    showError(reason)
  }
})

for (const id of ['role-name', 'role-room-title']) {
  document.querySelector(`#${id}`)?.addEventListener('input', paintPhone)
}
document.querySelector('#role-tab-edit')!.addEventListener('click', () => {
  document.querySelector('#role-tab-edit')!.setAttribute('aria-selected', 'true')
  document.querySelector('#role-tab-test')!.setAttribute('aria-selected', 'false')
  document.querySelector<HTMLElement>('#role-edit-pane')!.hidden = false
  document.querySelector<HTMLElement>('#role-test-pane')!.hidden = true
})
document.querySelector('#role-tab-test')!.addEventListener('click', () => {
  document.querySelector('#role-tab-edit')!.setAttribute('aria-selected', 'false')
  document.querySelector('#role-tab-test')!.setAttribute('aria-selected', 'true')
  document.querySelector<HTMLElement>('#role-edit-pane')!.hidden = true
  document.querySelector<HTMLElement>('#role-test-pane')!.hidden = false
})
document.querySelector('#role-test-toggle')!.addEventListener('click', (event) => {
  const button = event.currentTarget as HTMLButtonElement
  const running = button.textContent === '停止测试'
  if (running) {
    stopRoleTest().catch(showError)
    return
  }
  if (!editingRoleId || roleSnapshot() !== savedSnapshot) {
    showError(new Error('请先保存角色'))
    return
  }
  startRoleTest(button).catch(showError)
})
document.querySelector('#role-add-replay')!.addEventListener('click', () => {
  const input = document.querySelector<HTMLInputElement>('#role-replay-file')!
  input.value = ''
  input.click()
})
document.querySelector('#role-replays')!.addEventListener('click', async (event) => {
  const button = (event.target as HTMLElement).closest('button')
  if (!button?.dataset.action || !button.dataset.id) return
  try {
    if (button.dataset.action === 'delete-replay') {
      if (!window.confirm('删除这个录像？')) return
      await client().deleteRecording(button.dataset.id)
    } else if (button.dataset.action === 'title-replay') {
      const titleInput = button.closest('article')?.querySelector('input')
      await client().setRecordingTitle(button.dataset.id, titleInput?.value || '')
    } else if (button.dataset.action === 'show-replay') {
      await client().showRecording(button.dataset.id, button.dataset.shown !== 'true')
    }
    await loadRoleReplays()
    showNote(button.dataset.action === 'delete-replay' ? '录像已删除' : '回放设置已保存')
  } catch (reason) {
    showError(reason)
  }
})
document.querySelector('#role-replay-file')!.addEventListener('change', async (event) => {
  const file = (event.target as HTMLInputElement).files?.[0]
  if (!file || !editingRoleId) return
  try {
    await client().uploadRoleRecording(editingRoleId, file)
    await loadRoleReplays()
    showNote('视频已上传，显示后观众才能看到')
  } catch (reason) {
    showError(reason)
  }
})
document.querySelector('#role-add-face')!.addEventListener('click', () => {
  const ids = editorFaces.map((face) => face.id).filter((id): id is string => Boolean(id))
  editorFaces.push({ id: '', name: `差分${editorFaces.length + 1}`, image: '', opening: false, targets: ids, condition: '', maxRounds: '不限' })
  renderFaces()
  paintPhone()
})
document.querySelector('#role-face-file')!.addEventListener('change', async (event) => {
  const file = (event.target as HTMLInputElement).files?.[0]
  if (!file || faceFileIndex < 0) return
  try {
    editorFaces[faceFileIndex].image = await readFaceImage(file)
    if (!editorFaces.some((face) => face.opening && face.image)) {
      editorFaces.forEach((face, index) => { face.opening = index === faceFileIndex })
    }
    renderFaces()
    paintPhone()
  } catch (reason) {
    showError(reason)
  }
})
document.querySelector('#role-save-draft')!.addEventListener('click', () => {
  saveRoleCard(false).catch(showError)
})
document.querySelector('#role-publish')!.addEventListener('click', () => {
  saveRoleCard(true).catch(showError)
})

newRole.addEventListener('click', async () => {
  try {
    const body = await client().createRole()
    const created = (body.roles || [])[body.roles.length - 1]
    renderRoles(body.roles || [])
    if (created) await openRole(created.id)
  } catch (reason) {
    showError(reason)
  }
})

roleCards.addEventListener('click', async (event) => {
  const button = (event.target as HTMLElement).closest('button')
  if (!button?.dataset.id || !button.dataset.action) return
  try {
    if (button.dataset.action === 'edit') {
      await openRole(button.dataset.id)
      return
    }
    if (button.dataset.action === 'copy') {
      renderRoles((await client().copyRole(button.dataset.id)).roles || [])
      showNote('角色已复制')
      return
    }
    if (!window.confirm(`删除角色「${button.dataset.name || ''}」？`)) return
    renderRoles((await client().deleteRole(button.dataset.id)).roles || [])
    if (editingRoleId === button.dataset.id) editingRoleId = ''
    showNote('角色已删除')
  } catch (reason) {
    showError(reason)
  }
})

function idleField(guhwoo: { idlePrompt?: string, idleActions?: { prompt: string, weight: number }[] }) {
  if (guhwoo.idleActions?.length) {
    return guhwoo.idleActions.map((item) => item.weight === 1 ? item.prompt : `${item.prompt} | ${item.weight}`).join('\n')
  }
  return guhwoo.idlePrompt || ''
}

type QueryRecord = {
  startedAt: string
  endedAt: string
  seconds: number
  sessionId?: string
  hostName?: string
  roleId?: string
}
type RoomQueryInfo = {
  sessionId?: string
  sessionStatus?: string | null
  minReplyLines?: number | null
  maxReplyLines?: number | null
  billedSeconds?: number | null
  startedAt?: string | null
  records?: QueryRecord[]
}

const roomStatusText: Record<string, string> = { idle: '未开播', starting: '正在开播', live: '直播中', closing: '正在结束' }

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return '—'
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

function statsDanmakuText(counts: Record<string, number> = {}) {
  return `普通弹幕 ${counts.plain || 0} · 蓝色 SC ${counts.blue || 0} · 绿色 SC ${counts.green || 0} · 黄色 SC ${counts.yellow || 0} · 红色 SC ${counts.red || 0}`
}

function statsRoundText(record: { startedAt?: string, endedAt?: string | null, seconds?: number, hostName?: string, uniqueViewers?: number, danmakuTotal?: number, danmaku?: Record<string, number>, income?: number }) {
  const ended = record.endedAt ? formatDateTime(record.endedAt) : '进行中'
  return `${formatDateTime(record.startedAt || '')} ~ ${ended} · 时长 ${formatDuration(record.seconds)} · ${record.hostName || '未命名'} · 去重观看人数 ${record.uniqueViewers || 0} · 弹幕总数 ${record.danmakuTotal || 0} · ${statsDanmakuText(record.danmaku)} · 总收入 ${record.income || 0} KK币`
}

async function loadStats(from = '', to = '') {
  const body = await client().getStats(from, to)
  // GET /api/admin/stats
  statsFrom.value = body.from || from
  statsTo.value = body.to || to
  statsUv.textContent = String(body.uv || 0)
  statsUv.title = '累计 UV'
  statsDays.textContent = String(body.days || 1)
  const current = body.current
  statsCurrent.hidden = !current
  statsCurrentBody.textContent = current ? statsRoundText(current) : ''
  const rounds = Array.isArray(body.rounds) ? body.rounds : []
  statsRounds.replaceChildren()
  statsRoundsEmpty.hidden = rounds.length > 0
  for (const record of rounds) {
    const item = document.createElement('li')
    item.textContent = statsRoundText(record)
    statsRounds.append(item)
  }
}

statsForm.addEventListener('submit', (event) => {
  event.preventDefault()
  if (!statsFrom.value || !statsTo.value || statsTo.value < statsFrom.value) {
    statsError.hidden = false
    return
  }
  statsError.hidden = true
  loadStats(statsFrom.value, statsTo.value).catch(showError)
})

function formatDuration(seconds: number | null | undefined): string {
  const total = Math.max(0, Math.floor(Number.isFinite(Number(seconds)) ? Number(seconds) : 0))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
  return `${m}:${String(s).padStart(2, '0')}`
}

function captureRoomQuery(state: Record<string, unknown>) {
  const current = state.current && typeof state.current === 'object' ? state.current as Record<string, unknown> : null
  const records = Array.isArray(state.records) ? (state.records as QueryRecord[]) : []
  roomQueryInfo = {
    sessionId: typeof state.sessionId === 'string' && state.sessionId
      ? state.sessionId
      : typeof current?.sessionId === 'string' ? current.sessionId : '',
    sessionStatus: state.sessionStatus ?? null,
    minReplyLines: state.minReplyLines ?? null,
    maxReplyLines: state.maxReplyLines ?? null,
    billedSeconds: state.billedSeconds ?? null,
    startedAt: current && typeof current.startedAt === 'string' ? current.startedAt : null,
    records,
  }
  paintRoomQuery()
}

function paintQueryRecords() {
  const records = roomQueryInfo.records || []
  roomQueryRecordsEmpty.hidden = records.length > 0
  roomQueryRecords.hidden = records.length === 0
  roomQueryRecords.textContent = ''
  for (const record of records) {
    const li = document.createElement('li')
    const head = document.createElement('div')
    head.className = 'room-query-record-head'
    head.textContent = `${formatDateTime(record.startedAt)} ~ ${formatDateTime(record.endedAt)} · 时长 ${formatDuration(record.seconds)}`
    const meta = [record.hostName, record.sessionId].filter(Boolean).join(' · ')
    const sub = document.createElement('div')
    sub.className = 'room-query-record-sub'
    sub.textContent = meta || '—'
    li.append(head, sub)
    roomQueryRecords.append(li)
  }
}

function paintRoomQuery() {
  const onAir = roomLiveStatus === 'live' || roomLiveStatus === 'starting'
  const has = Boolean(roomQueryInfo.sessionId) && onAir
  roomQueryEmpty.hidden = has
  roomQueryList.hidden = !has
  roomQueryId.textContent = roomQueryInfo.sessionId || '—'
  const remote = roomQueryInfo.sessionStatus
  roomQueryStatus.textContent = typeof remote === 'string' && remote ? remote : (roomStatusText[roomLiveStatus] || roomLiveStatus)
  const min = roomQueryInfo.minReplyLines
  const max = roomQueryInfo.maxReplyLines
  roomQueryReply.textContent = (min == null && max == null) ? '默认策略' : (min === 0 && max === 0 ? '默认策略' : `${min ?? '—'} ~ ${max ?? '—'} 句`)
  roomQueryBilled.textContent = roomQueryInfo.billedSeconds != null ? `${roomQueryInfo.billedSeconds} 秒` : '—'
  roomQueryStarted.textContent = formatDateTime(roomQueryInfo.startedAt)
  if (has && roomQueryInfo.startedAt) {
    const elapsed = Math.max(0, Math.round((Date.now() - Date.parse(roomQueryInfo.startedAt)) / 1000))
    roomQueryElapsed.textContent = formatDuration(elapsed)
  } else {
    roomQueryElapsed.textContent = '—'
  }
  paintQueryRecords()
}

async function refreshRoomQuery() {
  const state = await client().liveAdmin().catch(() => null)
  if (!state) return
  captureRoomQuery(state)
}

function showRoomPanel(name: 'settings' | 'query') {
  panelRoomSettings.hidden = name !== 'settings'
  panelRoomQuery.hidden = name !== 'query'
  tabRoomSettings.setAttribute('aria-selected', String(name === 'settings'))
  tabRoomQuery.setAttribute('aria-selected', String(name === 'query'))
  if (name === 'query') refreshRoomQuery().catch(() => {})
}

async function refreshLive() {
  const state = await client().liveAdmin().catch(() => fetch('/api/live').then((response) => response.json()))
  const publicLive = await fetch('/api/live').then((response) => response.json()).catch(() => ({}))
  liveHostName = state.hostName || publicLive.hostName || ''
  roomLiveStatus = state.status || 'idle'
  roomLiveSource = 'role'
  roomLiveStages = Array.isArray(state.stages) ? state.stages : (Array.isArray(publicLive.stages) ? publicLive.stages : [])
  roomLiveStage = state.stage || publicLive.stage || roomLiveStages.at(-1)?.text || ''
  captureRoomQuery(state)
  roomSchedule = await client().getSchedule().catch(() => roomSchedule)
  paintRoomLive()
  if (roomLiveStatus === 'starting' || roomLiveStatus === 'live') {
    if (!roomStagePoll) pollRoomLiveStages().catch(() => {})
  } else if (roomActionPending !== 'start') {
    stopRoomLiveStagePoll()
  }
  await refreshLibrary().catch(() => {})
}

document.addEventListener('visibilitychange', () => syncRoleTestPresence())
window.addEventListener('pagehide', () => syncRoleTestPresence())
adminLoginForm.addEventListener('submit', (event) => {
  event.preventDefault()
  adminLoginError.hidden = true
  const data = new FormData(adminLoginForm)
  client().loginAdmin(String(data.get('username') || ''), String(data.get('password') || '')).then(async (body) => {
    // POST /api/admin/login
    sessionStorage.setItem(ADMIN_SESSION, body.token)
    sessionStorage.setItem(ADMIN_USER, body.username)
    await enterAdmin()
  }).catch((reason) => {
    adminLoginError.textContent = reason instanceof Error && reason.message === '登录失败次数过多，请稍后再试'
      ? reason.message
      : '账户或密码不正确'
    adminLoginError.hidden = false
  })
})
actionLogClose.addEventListener('click', () => {
  actionLogDialog.close()
})
adminLogout.addEventListener('click', () => {
  client().logoutAdmin().catch(() => {}).finally(() => {
    clearAdminSession()
    showLogin()
  })
})
accountCreate.addEventListener('submit', (event) => {
  event.preventDefault()
  const data = new FormData(accountCreate)
  client().createUser({
    username: String(data.get('username') || ''),
    password: String(data.get('password') || ''),
  }).then(async () => {
    accountCreate.reset()
    await loadAccounts()
    showNote('用户已新增')
  }).catch(showError)
})
adminAllowForm.addEventListener('submit', (event) => {
  event.preventDefault()
  client().getAdminAccess().then((body) => {
    const next = [...(body.allowIps || []), adminAllowIp.value]
    return client().saveAdminAccess(next)
  }).then(async () => {
    adminAllowForm.reset()
    await loadAdminAccess()
    showNote('允许 IP 已更新')
  }).catch(showError)
})
showConfig('roles')
if (sessionStorage.getItem(ADMIN_SESSION)) {
  refreshLive().catch(() => {})
  load().then(refreshLive).then(loadAccounts).catch(() => {
    clearAdminSession()
    showLogin()
  })
  showAdminShell()
} else {
  showLogin()
}

type RoomRole = { id: string, name: string, published: boolean, active: boolean }
type RoomPlan = { id: string, kind: 'once' | 'weekly', roleId: string, date: string, weekdays: number[], startTime: string, endTime: string, endsNextDay: boolean, enabled: boolean, recordReplay: boolean }
type RoomSchedule = {
  enabled?: boolean
  startTime?: string
  endTime?: string
  replayUrl?: string
  exitUrl?: string
  saveVideo?: boolean
  recordBurn?: boolean
  recordBurnAllowed?: boolean
  recordBurnLocked?: boolean
  slots?: { date: string, startTime: string, endTime: string }[]
  virtualOnline?: number
  timezone?: string
  plans?: RoomPlan[]
  pausedUntil?: string | null
  currentPlan?: RoomPlan | null
  nextStart?: string | null
  tempLive?: { source?: string, roleId?: string, startAt?: string, endAt?: string, stopped?: boolean } | null
}
const roomZones = [
  { id: 'Asia/Shanghai', city: '上海' },
  { id: 'Asia/Hong_Kong', city: '香港' },
  { id: 'Asia/Singapore', city: '新加坡' },
  { id: 'Asia/Tokyo', city: '东京' },
  { id: 'UTC', city: 'UTC' },
  { id: 'Europe/London', city: '伦敦' },
  { id: 'America/New_York', city: '纽约' },
  { id: 'America/Los_Angeles', city: '洛杉矶' },
]
const weekdayLabels = ['', '周一', '周二', '周三', '周四', '周五', '周六', '周日']
const roomPlans = document.querySelector<HTMLElement>('#room-plans')!
const roomPlansEmpty = document.querySelector<HTMLElement>('#room-plans-empty')!
const roomLive = document.querySelector<HTMLElement>('#room-live')!
const roomLiveTitle = document.querySelector<HTMLElement>('#room-live-title')!
const roomLiveMeta = document.querySelector<HTMLElement>('#room-live-meta')!
const roomStart = document.querySelector<HTMLButtonElement>('#room-start')!
const roomLiveProgress = document.querySelector<HTMLElement>('#room-live-progress')!
const roomLiveProgressNow = document.querySelector<HTMLElement>('#room-live-progress-now')!
const roomLiveProgressList = document.querySelector<HTMLOListElement>('#room-live-progress-list')!
const roomZoneButton = document.querySelector<HTMLButtonElement>('#room-zone-button')!
const roomZoneMenu = document.querySelector<HTMLElement>('#room-zone-menu')!
const roomZoneSearch = document.querySelector<HTMLInputElement>('#room-zone-search')!
const roomZoneList = document.querySelector<HTMLElement>('#room-zone-list')!
const roomZoneNote = document.querySelector<HTMLElement>('#room-zone-note')!
const roomFilterKind = document.querySelector<HTMLSelectElement>('#room-filter-kind')!
const roomFilterRole = document.querySelector<HTMLSelectElement>('#room-filter-role')!
const roomFilterStatus = document.querySelector<HTMLSelectElement>('#room-filter-status')!
const tabRoomSettings = document.querySelector<HTMLButtonElement>('#tab-room-settings')!
const panelRoomSettings = document.querySelector<HTMLElement>('#panel-room-settings')!
const tabRoomQuery = document.querySelector<HTMLButtonElement>('#tab-room-query')!
const panelRoomQuery = document.querySelector<HTMLElement>('#panel-room-query')!
const roomQueryRefresh = document.querySelector<HTMLButtonElement>('#room-query-refresh')!
const roomQueryList = document.querySelector<HTMLElement>('#room-query-list')!
const roomQueryId = document.querySelector<HTMLElement>('#room-query-id')!
const roomQueryStatus = document.querySelector<HTMLElement>('#room-query-status')!
const roomQueryReply = document.querySelector<HTMLElement>('#room-query-reply')!
const roomQueryBilled = document.querySelector<HTMLElement>('#room-query-billed')!
const roomQueryStarted = document.querySelector<HTMLElement>('#room-query-started')!
const roomQueryElapsed = document.querySelector<HTMLElement>('#room-query-elapsed')!
const roomQueryRecords = document.querySelector<HTMLElement>('#room-query-records')!
const roomQueryRecordsEmpty = document.querySelector<HTMLElement>('#room-query-records-empty')!
const roomQueryEmpty = document.querySelector<HTMLElement>('#room-query-empty')!
const roomDialog = document.querySelector<HTMLDialogElement>('#room-dialog')!
const roomDialogForm = document.querySelector<HTMLFormElement>('#room-dialog-form')!
const roomDialogTitle = document.querySelector<HTMLElement>('#room-dialog-title')!
const roomDialogBody = document.querySelector<HTMLElement>('#room-dialog-body')!
const roomDialogError = document.querySelector<HTMLElement>('#room-dialog-error')!
const roomDialogConfirm = document.querySelector<HTMLButtonElement>('#room-dialog-confirm')!
let roomRoles: RoomRole[] = []
let roomSchedule: RoomSchedule | null = null
let roomLiveStatus = 'idle'
let roomLiveSource = 'role'
let roomActionPending = ''
let roomLiveStages: { text?: string }[] = []
let roomLiveStage = ''
let roomQueryInfo: RoomQueryInfo = {}
let roomStagePoll = 0
let roomZonePick = 'Asia/Shanghai'
let roomDialogMode = ''
let roomDialogPlanId = ''
let liveHostName = ''
let tempLiveDraft = { source: 'role' as 'role' | 'tools', roleId: '', startAt: '', endAt: '' }

function zoneOffset(id: string) {
  try {
    const part = new Intl.DateTimeFormat('en-US', { timeZone: id, timeZoneName: 'shortOffset' }).formatToParts(new Date()).find((item) => item.type === 'timeZoneName')
    return (part?.value || 'UTC').replace('GMT', 'UTC')
  } catch {
    return 'UTC'
  }
}

function roleName(id: string) {
  return roomRoles.find((role) => role.id === id)?.name || '未命名'
}

function planWhen(plan: RoomPlan) {
  if (plan.kind === 'once') return plan.date
  return (plan.weekdays || []).map((day) => weekdayLabels[day]).join('、')
}

function planRange(plan: RoomPlan) {
  return plan.endsNextDay ? `${plan.startTime}-次日 ${plan.endTime}` : `${plan.startTime}-${plan.endTime}`
}

function schedulePayload(extra: Record<string, unknown> = {}) {
  const schedule = roomSchedule || {}
  const publishedIds = new Set(roomRoles.filter((role) => role.published).map((role) => role.id))
  const payload = {
    enabled: false,
    startTime: schedule.startTime || '09:00',
    endTime: schedule.endTime || '22:00',
    replayUrl: schedule.replayUrl || '',
    exitUrl: schedule.exitUrl || '',
    saveVideo: Boolean(schedule.saveVideo),
    slots: [],
    virtualOnline: schedule.virtualOnline || 0,
    plans: schedule.plans || [],
    timezone: schedule.timezone || 'Asia/Shanghai',
    ...extra,
  }
  if (publishedIds.size && Array.isArray(payload.plans)) {
    payload.plans = payload.plans.filter((plan: RoomPlan) => publishedIds.has(plan.roleId))
  }
  return payload
}

function zonedInputValue(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date)
  const pick = (type: string) => parts.find((item) => item.type === type)?.value || ''
  return `${pick('year')}-${pick('month')}-${pick('day')}T${pick('hour')}:${pick('minute')}`
}

function shiftInput(value: string, minutes: number) {
  const [date, time] = value.split('T')
  const [year, month, day] = date.split('-').map(Number)
  const [hour, minute] = time.split(':').map(Number)
  return new Date(Date.UTC(year, month - 1, day, hour, minute + minutes)).toISOString().slice(0, 16)
}

function officialLive() {
  return roomLiveStatus === 'live' || roomLiveStatus === 'starting'
}

function showRoomLiveProgress(state: { stage?: string, stages?: { text?: string }[] } = {}) {
  const stages = Array.isArray(state.stages) ? state.stages : []
  roomLiveProgress.hidden = false
  roomLiveProgressNow.textContent = state.stage || stages.at(-1)?.text || '正在开播'
  roomLiveProgressList.replaceChildren(...stages.map((item) => {
    const line = document.createElement('li')
    line.textContent = item.text || ''
    return line
  }))
}

function hideRoomLiveProgress() {
  roomLiveProgress.hidden = true
  roomLiveProgressList.replaceChildren()
}

function paintRoomLiveProgress() {
  const starting = roomActionPending === 'start' || roomLiveStatus === 'starting'
  const liveWithStages = roomLiveStatus === 'live' && roomLiveStages.length > 0
  if (starting || liveWithStages) {
    showRoomLiveProgress({
      stage: roomLiveStage || (starting ? '正在开播' : roomLiveStages.at(-1)?.text || ''),
      stages: roomLiveStages.length ? roomLiveStages : (starting ? [{ text: '正在开播' }] : []),
    })
    return
  }
  hideRoomLiveProgress()
}

async function pollRoomLiveStages() {
  window.clearInterval(roomStagePoll)
  const tick = async () => {
    const state = await client().liveAdmin().catch(() => fetch('/api/live').then((response) => response.json()).catch(() => null))
    if (!state) return
    roomLiveStatus = state.status || roomLiveStatus
    roomLiveSource = 'role'
    roomLiveStages = Array.isArray(state.stages) ? state.stages : roomLiveStages
    roomLiveStage = state.stage || roomLiveStages.at(-1)?.text || roomLiveStage
    captureRoomQuery(state)
    paintRoomLive()
  }
  await tick()
  roomStagePoll = window.setInterval(() => { tick().catch(() => {}) }, 400)
}

function stopRoomLiveStagePoll() {
  window.clearInterval(roomStagePoll)
  roomStagePoll = 0
}

function paintRoomLive() {
  const schedule = roomSchedule
  const plan = schedule?.currentPlan
  const active = roomRoles.find((role) => role.active)
  const temp = schedule?.tempLive
  const tempName = temp?.source === 'role' && temp.roleId ? roleName(temp.roleId) : ''
  const name = officialLive() ? (liveHostName || tempName || (plan ? roleName(plan.roleId) : (active?.name || ''))) : (plan ? roleName(plan.roleId) : (active?.name || ''))
  const onAir = officialLive()
  const officialClosing = roomLiveStatus === 'closing' || roomActionPending === 'stop'
  const showStop = onAir || roomActionPending === 'start'
  roomLive.classList.toggle('is-live', onAir)
  roomStart.textContent = officialClosing ? '关播中' : (showStop ? '立即停播' : '立即开播')
  roomStart.disabled = officialClosing
  if (roomActionPending === 'start') roomLiveTitle.textContent = '● 正在开播'
  else if (officialClosing) roomLiveTitle.textContent = '● 正在结束'
  else if (onAir && roomLiveStatus === 'live') roomLiveTitle.textContent = `● 直播中${name ? ` · ${name}` : ''}`
  else if (onAir) roomLiveTitle.textContent = `● 正在开播${name ? ` · ${name}` : ''}`
  else roomLiveTitle.textContent = '● 未开播'
  if (onAir && plan) roomLiveMeta.textContent = `${plan.startTime} 开播 · 当前时段 ${planRange(plan)}`
  else if (onAir) roomLiveMeta.textContent = '当前没有排期时段'
  else roomLiveMeta.textContent = schedule?.nextStart ? `下次开播 ${schedule.nextStart}` : '当前没有排期'
  const zone = schedule?.timezone || 'Asia/Shanghai'
  roomZoneButton.textContent = `排期时区 ${zone} (${zoneOffset(zone)})`
  paintRoomLiveProgress()
}

function renderRoomPlans() {
  const kind = roomFilterKind.value
  const role = roomFilterRole.value
  const status = roomFilterStatus.value
  const plans = (roomSchedule?.plans || []).filter((plan) => {
    if (kind && plan.kind !== kind) return false
    if (role && plan.roleId !== role) return false
    if (status === 'on' && !plan.enabled) return false
    if (status === 'off' && plan.enabled) return false
    return true
  })
  roomPlans.replaceChildren()
  roomPlansEmpty.hidden = plans.length > 0
  for (const plan of plans) {
    const row = document.createElement('div')
    row.className = 'room-plan'
    const actions = document.createElement('div')
    actions.className = 'room-plan-actions'
    const edit = document.createElement('button')
    edit.type = 'button'
    edit.textContent = '编辑'
    edit.addEventListener('click', () => openPlanEditor(plan))
    const toggle = document.createElement('button')
    toggle.type = 'button'
    toggle.textContent = plan.enabled ? '停用' : '启用'
    toggle.addEventListener('click', () => openPlanConfirm(plan.enabled ? 'disable' : 'enable', plan))
    const remove = document.createElement('button')
    remove.type = 'button'
    remove.textContent = '删除'
    remove.addEventListener('click', () => openPlanConfirm('delete', plan))
    actions.append(edit, toggle, remove)
    for (const text of [plan.kind === 'weekly' ? '每周重复' : '单次', planWhen(plan), planRange(plan), roleName(plan.roleId), plan.enabled ? '已启用' : '已停用', plan.recordReplay ? '录制' : '不录制']) {
      const cell = document.createElement('span')
      cell.textContent = text
      row.append(cell)
    }
    row.append(actions)
    roomPlans.append(row)
  }
}

function renderZoneList() {
  const query = roomZoneSearch.value.trim().toLowerCase()
  roomZoneList.replaceChildren()
  for (const zone of roomZones) {
    const offset = zoneOffset(zone.id)
    const label = `${zone.id} (${offset})`
    const haystack = `${label} ${zone.city}`.toLowerCase()
    if (query && !haystack.includes(query) && !offset.toLowerCase().includes(query)) continue
    const button = document.createElement('button')
    button.type = 'button'
    button.textContent = `${zone.city} · ${label}`
    button.setAttribute('aria-pressed', String(zone.id === roomZonePick))
    button.addEventListener('click', () => {
      roomZonePick = zone.id
      const next = roomSchedule?.nextStart ? `下一次开播 ${roomSchedule.nextStart}。` : ''
      roomZoneNote.textContent = `更改时区前，以新时区预览下一次开播时间并确认。${next}`
      renderZoneList()
    })
    roomZoneList.append(button)
  }
}

function fillRoleFilter() {
  const current = roomFilterRole.value
  roomFilterRole.replaceChildren()
  const all = document.createElement('option')
  all.value = ''
  all.textContent = '全部角色'
  roomFilterRole.append(all)
  for (const role of roomRoles.filter((item) => item.published)) {
    const option = document.createElement('option')
    option.value = role.id
    option.textContent = role.name
    roomFilterRole.append(option)
  }
  if ([...roomFilterRole.options].some((option) => option.value === current)) roomFilterRole.value = current
}

async function paintRoom() {
  const [schedule, roles] = await Promise.all([client().getSchedule(), client().getRoles()])
  roomSchedule = schedule
  roomRoles = roles.roles || []
  fillRoleFilter()
  paintRoomLive()
  renderRoomPlans()
}

function closeRoomDialog() {
  roomDialog.close()
  roomDialogMode = ''
  roomDialogPlanId = ''
}

function openPlanConfirm(mode: string, plan: RoomPlan) {
  roomDialogMode = mode
  roomDialogPlanId = plan.id
  roomDialogError.textContent = ''
  const when = `${planWhen(plan)} ${planRange(plan)} · ${roleName(plan.roleId)}`
  if (mode === 'delete') {
    roomDialogTitle.textContent = '删除排期'
    roomDialogBody.textContent = `${when}。删除后该时段不再自动开播。已有直播继续至手动停播或结束。`
    roomDialogConfirm.textContent = '确认操作'
  } else if (mode === 'disable') {
    roomDialogTitle.textContent = '停用排期'
    roomDialogBody.textContent = `${when}。停用后该时段不再自动开播。已有直播继续至手动停播或结束。`
    roomDialogConfirm.textContent = '确认操作'
  } else {
    roomDialogTitle.textContent = '启用排期'
    roomDialogBody.textContent = `${when}。启用后，开放时段内会自动开播。`
    roomDialogConfirm.textContent = '确认操作'
  }
  roomDialog.showModal()
}

function todayInZone(zone: string) {
  try {
    const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date()).map((part) => [part.type, part.value]))
    return `${parts.year}-${parts.month}-${parts.day}`
  } catch {
    return ''
  }
}

function openPlanEditor(plan?: RoomPlan) {
  const published = roomRoles.filter((role) => role.published)
  roomDialogMode = 'edit'
  roomDialogPlanId = plan?.id || ''
  roomDialogError.textContent = ''
  roomDialogTitle.textContent = plan ? '编辑排期' : '新增排期'
  roomDialogConfirm.textContent = '保存排期'
  roomDialogBody.replaceChildren()
  if (!published.length) {
    roomDialogBody.textContent = '请先发布角色卡。'
    roomDialogConfirm.disabled = true
    roomDialog.showModal()
    return
  }
  roomDialogConfirm.disabled = false
  const kind = plan?.kind || 'once'
  const grid = document.createElement('div')
  grid.className = 'room-form-grid'
  const kindLabel = document.createElement('label')
  kindLabel.textContent = '重复方式'
  const once = document.createElement('input')
  once.type = 'radio'
  once.name = 'room-kind'
  once.value = 'once'
  once.checked = kind === 'once'
  const weekly = document.createElement('input')
  weekly.type = 'radio'
  weekly.name = 'room-kind'
  weekly.value = 'weekly'
  weekly.checked = kind === 'weekly'
  const onceText = document.createElement('span')
  onceText.textContent = ' 单次 '
  const weeklyText = document.createElement('span')
  weeklyText.textContent = ' 每周重复'
  kindLabel.append(once, onceText, weekly, weeklyText)
  const roleLabel = document.createElement('label')
  roleLabel.textContent = '开播角色'
  const roleSearch = document.createElement('input')
  roleSearch.placeholder = '搜索角色名…'
  const roleSelect = document.createElement('select')
  roleSelect.dataset.field = 'role'
  const addRoleOptions = () => {
    const query = roleSearch.value.trim()
    roleSelect.replaceChildren()
    for (const role of published) {
      if (query && !role.name.includes(query)) continue
      const option = document.createElement('option')
      option.value = role.id
      option.textContent = role.name
      roleSelect.append(option)
    }
    const selected = plan?.roleId || published[0].id
    if ([...roleSelect.options].some((option) => option.value === selected)) roleSelect.value = selected
  }
  roleSearch.addEventListener('input', addRoleOptions)
  addRoleOptions()
  roleLabel.append(roleSearch, roleSelect)
  const dateLabel = document.createElement('label')
  dateLabel.textContent = '日期'
  const date = document.createElement('input')
  date.type = 'date'
  date.dataset.field = 'date'
  date.min = todayInZone(roomSchedule?.timezone || 'Asia/Shanghai')
  date.value = plan?.date || date.min
  dateLabel.append(date)
  const startLabel = document.createElement('label')
  startLabel.textContent = '开始时间'
  const start = document.createElement('input')
  start.type = 'time'
  start.dataset.field = 'start'
  start.value = plan?.startTime || '19:00'
  startLabel.append(start)
  const endLabel = document.createElement('label')
  endLabel.textContent = '结束时间'
  const end = document.createElement('input')
  end.type = 'time'
  end.dataset.field = 'end'
  end.value = plan?.endTime || '21:00'
  endLabel.append(end)
  grid.append(kindLabel, roleLabel, dateLabel, startLabel, endLabel)
  const days = document.createElement('div')
  days.className = 'room-weekdays'
  const selectedDays = new Set(plan?.weekdays || [1, 3, 5])
  for (let index = 1; index <= 7; index += 1) {
    const chip = document.createElement('button')
    chip.type = 'button'
    chip.textContent = weekdayLabels[index]
    chip.setAttribute('aria-pressed', String(selectedDays.has(index)))
    chip.addEventListener('click', () => chip.setAttribute('aria-pressed', String(chip.getAttribute('aria-pressed') !== 'true')))
    days.append(chip)
  }
  const nextDay = document.createElement('label')
  nextDay.className = 'role-check'
  const nextInput = document.createElement('input')
  nextInput.type = 'checkbox'
  nextInput.dataset.field = 'next'
  nextInput.checked = plan?.endsNextDay === true
  nextDay.append(nextInput, document.createTextNode(' 次日结束'))
  const recordLabel = document.createElement('label')
  recordLabel.className = 'role-check'
  const recordInput = document.createElement('input')
  recordInput.type = 'checkbox'
  recordInput.dataset.field = 'record'
  recordInput.checked = plan?.recordReplay === true
  recordLabel.append(recordInput, document.createTextNode(' 开启录制回放'))
  const help = document.createElement('p')
  help.className = 'room-help'
  help.textContent = '跨午夜：勾选「次日结束」；结束时间须晚于开始。时区由直播间设置统一指定，时间字段按该时区展示。'
  const syncKind = () => {
    const weeklyOn = weekly.checked
    days.hidden = !weeklyOn
    dateLabel.hidden = weeklyOn
  }
  once.addEventListener('change', syncKind)
  weekly.addEventListener('change', syncKind)
  syncKind()
  roomDialogBody.append(grid, days, nextDay, recordLabel, help)
  roomDialog.showModal()
}

function openStartDialog() {
  const published = roomRoles.filter((role) => role.published)
  roomDialogMode = 'start'
  roomDialogError.textContent = ''
  roomDialogTitle.textContent = '立即开播'
  roomDialogConfirm.textContent = '下一步'
  roomDialogBody.replaceChildren()
  const status = document.createElement('p')
  status.textContent = officialLive() ? '当前正在直播，确认后可插入临时场次。' : '当前状态：已停播'
  roomDialogBody.append(status)
  if (!published.length) {
    roomDialogBody.append(document.createTextNode('请先发布角色卡。'))
    roomDialogConfirm.disabled = true
  } else {
    roomDialogConfirm.disabled = false
    const select = document.createElement('select')
    select.dataset.field = 'role'
    for (const role of published) {
      const option = document.createElement('option')
      option.value = role.id
      option.textContent = role.name
      if (role.active) option.selected = true
      select.append(option)
    }
    const label = document.createElement('label')
    label.textContent = '选择已发布角色卡'
    label.append(select)
    roomDialogBody.append(label)
  }
  roomDialog.showModal()
}

function openConfigureDialog(source: 'role' | 'tools', roleId: string) {
  const zone = roomSchedule?.timezone || 'Asia/Shanghai'
  const startAt = tempLiveDraft.startAt || zonedInputValue(new Date(), zone)
  const endAt = tempLiveDraft.endAt || shiftInput(startAt, 60)
  tempLiveDraft = { source, roleId, startAt, endAt }
  roomDialogMode = 'configure'
  roomDialogError.textContent = ''
  roomDialogTitle.textContent = '配置直播'
  roomDialogConfirm.textContent = '确认开播'
  roomDialogConfirm.disabled = false
  roomDialogBody.replaceChildren()
  const startLabel = document.createElement('label')
  startLabel.textContent = '开始时间'
  const startInput = document.createElement('input')
  startInput.type = 'datetime-local'
  startInput.dataset.field = 'startAt'
  startInput.value = startAt
  startLabel.append(startInput)
  const endLabel = document.createElement('label')
  endLabel.textContent = '结束时间'
  const endInput = document.createElement('input')
  endInput.type = 'datetime-local'
  endInput.dataset.field = 'endAt'
  endInput.value = endAt
  endLabel.append(endInput)
  const help = document.createElement('p')
  help.className = 'room-help'
  help.textContent = `时间按排期时区 ${zone} 填写，必须同时设置开始和结束。`
  roomDialogBody.append(startLabel, endLabel, help)
  roomDialog.showModal()
}

function openConflictDialog(conflicts: { label?: string, name?: string, date?: string, startTime?: string, endTime?: string }[]) {
  roomDialogMode = 'conflict'
  roomDialogError.textContent = ''
  roomDialogTitle.textContent = '排期冲突'
  roomDialogConfirm.textContent = '确认停播这些时段'
  roomDialogConfirm.disabled = false
  roomDialogBody.replaceChildren()
  const intro = document.createElement('p')
  intro.textContent = '这次临时开播会停掉以下排期的当前这一次，确认后保存。'
  roomDialogBody.append(intro)
  for (const conflict of conflicts) {
    const line = document.createElement('p')
    line.textContent = conflict.label || `${conflict.name || '未命名'} ${conflict.date || ''} ${conflict.startTime || ''}-${conflict.endTime || ''}`
    roomDialogBody.append(line)
  }
  roomDialog.showModal()
}

function readConfigureTimes() {
  const startAt = (roomDialogBody.querySelector('[data-field="startAt"]') as HTMLInputElement).value.slice(0, 16)
  const endAt = (roomDialogBody.querySelector('[data-field="endAt"]') as HTMLInputElement).value.slice(0, 16)
  tempLiveDraft = { ...tempLiveDraft, startAt, endAt }
  return { startAt, endAt }
}

async function saveTempLiveDraft(confirmConflicts: boolean) {
  const draft = { ...tempLiveDraft }
  roomDialogConfirm.disabled = true
  roomDialogConfirm.textContent = '正在开播'
  roomActionPending = 'start'
  closeRoomDialog()
  paintRoomLive()
  showNote('正在开播')
  const officialStart = draft.source !== 'tools'
  if (officialStart) {
    roomLiveStages = [{ text: '正在开播' }]
    roomLiveStage = '正在开播'
    paintRoomLiveProgress()
  }
  try {
    const pending = client().saveTempLive({
      source: draft.source,
      roleId: draft.roleId,
      startAt: draft.startAt,
      endAt: draft.endAt,
      confirmConflicts,
    })
    if (officialStart) pollRoomLiveStages().catch(() => {})
    await pending
    tempLiveDraft = { source: 'role', roleId: '', startAt: '', endAt: '' }
    roomSchedule = await client().getSchedule()
    await refreshLive()
    showNote('临时开播已保存')
  } catch (reason) {
    await refreshLive().catch(() => {})
    throw reason
  } finally {
    if (officialStart) stopRoomLiveStagePoll()
    roomActionPending = ''
    paintRoomLive()
  }
}

function openStopDialog() {
  roomDialogMode = 'stop'
  roomDialogError.textContent = ''
  roomDialogTitle.textContent = '立即停播'
  roomDialogConfirm.textContent = '确认停播'
  roomDialogConfirm.disabled = !officialLive() && roomActionPending !== 'start'
  roomDialogBody.replaceChildren()
  for (const line of ['结束当前直播', '暂停本时段自动开播']) {
    const paragraph = document.createElement('p')
    paragraph.textContent = line
    roomDialogBody.append(paragraph)
  }
  roomDialog.showModal()
}

async function saveRoom(extra: Record<string, unknown>) {
  const saved = await client().saveSchedule(schedulePayload(extra))
  roomSchedule = saved
  paintRoomLive()
  renderRoomPlans()
}

roomZoneButton.addEventListener('click', () => {
  roomZonePick = roomSchedule?.timezone || 'Asia/Shanghai'
  roomZoneMenu.hidden = !roomZoneMenu.hidden
  roomZoneNote.textContent = `更改时区前，以新时区预览下一次开播时间并确认。${roomSchedule?.nextStart ? `下一次开播 ${roomSchedule.nextStart}。` : ''}`
  renderZoneList()
})
roomZoneSearch.addEventListener('input', renderZoneList)
document.querySelector<HTMLButtonElement>('#room-zone-save')!.addEventListener('click', async () => {
  try {
    await saveRoom({ timezone: roomZonePick })
    roomZoneMenu.hidden = true
    showNote('排期时区已保存')
  } catch (reason) {
    showError(reason)
  }
})
for (const filter of [roomFilterKind, roomFilterRole, roomFilterStatus]) filter.addEventListener('change', renderRoomPlans)
document.querySelector<HTMLButtonElement>('#room-add')!.addEventListener('click', () => openPlanEditor())
tabRoomSettings.addEventListener('click', () => showRoomPanel('settings'))
tabRoomQuery.addEventListener('click', () => showRoomPanel('query'))
roomQueryRefresh.addEventListener('click', () => refreshRoomQuery().catch(() => {}))
roomStart.addEventListener('click', () => {
  if (roomLiveStatus === 'closing' || roomActionPending === 'stop') return
  if (officialLive() || roomActionPending === 'start') openStopDialog()
  else openStartDialog()
})
document.querySelector<HTMLButtonElement>('#room-dialog-cancel')!.addEventListener('click', () => {
  if (roomDialogMode === 'conflict') {
    openConfigureDialog(tempLiveDraft.source, tempLiveDraft.roleId)
    return
  }
  closeRoomDialog()
})
roomDialogForm.addEventListener('submit', async (event) => {
  event.preventDefault()
  roomDialogError.textContent = ''
  try {
    if (roomDialogMode === 'edit') {
      const weeklyOn = (roomDialogBody.querySelector('input[value="weekly"]') as HTMLInputElement).checked
      const weekdays = [...roomDialogBody.querySelectorAll<HTMLButtonElement>('.room-weekdays button')]
        .map((button, index) => button.getAttribute('aria-pressed') === 'true' ? index + 1 : 0)
        .filter((day) => day > 0)
      const plan: RoomPlan = {
        id: roomDialogPlanId || Math.random().toString(16).slice(2, 12),
        kind: weeklyOn ? 'weekly' : 'once',
        roleId: (roomDialogBody.querySelector('[data-field="role"]') as HTMLSelectElement).value,
        date: weeklyOn ? '' : (roomDialogBody.querySelector('[data-field="date"]') as HTMLInputElement).value,
        weekdays: weeklyOn ? weekdays : [],
        startTime: (roomDialogBody.querySelector('[data-field="start"]') as HTMLInputElement).value,
        endTime: (roomDialogBody.querySelector('[data-field="end"]') as HTMLInputElement).value,
        endsNextDay: (roomDialogBody.querySelector('[data-field="next"]') as HTMLInputElement).checked,
        enabled: roomSchedule?.plans?.find((item) => item.id === roomDialogPlanId)?.enabled !== false,
        recordReplay: (roomDialogBody.querySelector('[data-field="record"]') as HTMLInputElement).checked,
      }
      const plans = (roomSchedule?.plans || []).filter((item) => item.id !== plan.id)
      plans.push(plan)
      await saveRoom({ plans })
      closeRoomDialog()
      showNote('排期已保存')
      return
    }
    if (roomDialogMode === 'delete' || roomDialogMode === 'disable' || roomDialogMode === 'enable') {
      const plans = (roomSchedule?.plans || []).flatMap((plan) => {
        if (plan.id !== roomDialogPlanId) return [plan]
        if (roomDialogMode === 'delete') return []
        return [{ ...plan, enabled: roomDialogMode === 'enable' }]
      })
      const note = roomDialogMode === 'delete' ? '排期已删除' : '排期已更新'
      await saveRoom({ plans })
      closeRoomDialog()
      showNote(note)
      return
    }
    if (roomDialogMode === 'start') {
      const roleId = (roomDialogBody.querySelector('[data-field="role"]') as HTMLSelectElement).value
      tempLiveDraft = { source: 'role', roleId, startAt: '', endAt: '' }
      openConfigureDialog('role', roleId)
      return
    }
    if (roomDialogMode === 'configure') {
      const { startAt, endAt } = readConfigureTimes()
      const preview = await client().previewTempLive({
        source: tempLiveDraft.source,
        roleId: tempLiveDraft.roleId,
        startAt,
        endAt,
      })
      if (preview.conflicts?.length) {
        openConflictDialog(preview.conflicts)
        return
      }
      await saveTempLiveDraft(true)
      return
    }
    if (roomDialogMode === 'conflict') {
      await saveTempLiveDraft(true)
      return
    }
    if (roomDialogMode === 'stop') {
      if (!officialLive() && roomActionPending !== 'start') throw new Error('当前没有正式直播')
      roomDialogConfirm.disabled = true
      roomDialogConfirm.textContent = '正在停播'
      roomActionPending = 'stop'
      closeRoomDialog()
      paintRoomLive()
      showNote('正在停播')
      try {
        await saveRoom({ pauseCurrent: true, manualHold: false })
        await client().stopLive()
        stopRoomLiveStagePoll()
        hideRoomLiveProgress()
        roomLiveStages = []
        roomLiveStage = ''
        await refreshLive()
        showNote('已停播，本时段暂停自动开播')
      } finally {
        roomActionPending = ''
        paintRoomLive()
      }
    }
  } catch (reason) {
    if (roomDialog.open) roomDialogError.textContent = reason instanceof Error ? reason.message : '操作失败'
    else showError(reason)
  }
})
setInterval(() => { refreshLive().catch(() => {}) }, 3000)
