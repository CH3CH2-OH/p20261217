export function retryDelay(response, attemptElapsedMs) {
  if (attemptElapsedMs >= 30000) return null
  const header = response.headers.get('retry-after')
  if (header && Number(header) > 0) return Number(header) * 1000
  return 1000
}

const reasons = {
  client: '主播已结束',
  max_duration: '已达时长上限',
  idle_timeout: '长时间没有互动',
  disconnected: '控制连接断开',
  balance_exhausted: '余额不足',
  server_maintenance: '平台维护',
  server_error: '服务出错',
}

export function closedReason(reason) {
  return reasons[reason] || reason
}

export async function watchStream(video, whepUrl, fetchImpl = fetch) {
  const pc = new RTCPeerConnection()
  pc.addTransceiver('video', { direction: 'recvonly' })
  pc.addTransceiver('audio', { direction: 'recvonly' })
  const remote = new MediaStream()
  pc.ontrack = (event) => {
    if (event.track && !remote.getTracks().includes(event.track)) remote.addTrack(event.track)
    video.srcObject = remote
    video.play().catch(() => {})
  }
  const offer = await pc.createOffer()
  await pc.setLocalDescription(offer)
  let elapsed = 0
  let response
  while (true) {
    response = await fetchImpl(whepUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/sdp' },
      body: pc.localDescription?.sdp,
    })
    if (response.status !== 503) break
    const delay = retryDelay(response, elapsed)
    if (delay == null) break
    await new Promise((resolve) => setTimeout(resolve, delay))
    elapsed += delay
  }
  if (!response.ok) throw new Error('播放失败')
  await pc.setRemoteDescription({ type: 'answer', sdp: await response.text() })
  const location = response.headers.get('Location')
  return () => {
    if (location) fetchImpl(new URL(location, whepUrl), { method: 'DELETE' }).catch(() => {})
    pc.close()
  }
}
