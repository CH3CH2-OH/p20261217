# 直播平台设计

日期：2026-12-17

单房间直播。Guhwoo 的密钥、角色参数，以及 Funloom 登录参数，都在管理后台保存。主播页只负责开播和停播。观众在浏览器里看画面、看字幕、发评论。角色用 Guhwoo 托管大脑用中文回复。玩家身份只来自 Funloom 高级自定义宿主会话。

## 范围

本版包含：

- 一个 Node 服务，从管理后台保存的配置读取 Guhwoo 密钥，创建和关闭会话，并独占那条控制连接。
- 一个浏览器客户端，包含管理后台、主播页和观众页。
- 客户端用管理后台保存的 Funloom 参数调用 `@funloom/sdk/hosted`，连接宿主并读取当前玩家。
- 观众页用 WHEP 播放。同一场直播只把这一路播放交给观众页。

本版不包含：

- 主播口令、自建账号、外部 OAuth、`appSecret`、授权码兑换。
- 多房间、房间列表、RTMP 转推、主播页视频预览。
- Funloom 云存档、道具、钱包、充值和 Funloom AI 场景。
- 主播手写台词。台词由托管大脑根据观众评论生成。

## 架构

一个 Node 进程同时提供 HTTP、WebSocket 和客户端构建产物。

```
管理后台 --保存 Funloom 登录参数--> 直播服务 --data/funloom.json 和 funloom.config.json
主播页/观众页 --读取 appId--> 直播服务
主播页/观众页 --connectHostedGame / user.get--> Funloom 宿主
管理后台 --保存密钥和角色--> 直播服务 --data/guhwoo.json
主播页 --开播/停播--> 直播服务 --createSession / close--> Guhwoo
观众页 --WHEP------------------------------------------> Guhwoo
观众页 --评论--> 直播服务 --user_text--> Guhwoo
Guhwoo --字幕、状态、会话结束--> 直播服务 --> 主播页和观众页
```

浏览器拿不到完整的 Guhwoo 密钥，也拿不到 Guhwoo 的 `control_url`。管理后台读配置时只看到密钥末 4 位。

同一时间只有一场直播。状态为 `idle`、`starting`、`live`、`closing` 之一。进程内存保存当前场次，重启后视为 `idle`。若重启前 Guhwoo 会话仍在，启动时无法得知旧 `session_id`，因此正常路径必须在进程退出前关闭会话。

## 客户端登录

这是 Funloom 高级自定义游戏。登录只在主播页和观众页的客户端完成。管理后台不登录 Funloom，否则第一次无法写入 `appId`。

1. 主播页或观众页先请求 `GET /api/funloom`。
2. `configured` 不是 `true` 时，不调用 SDK。页面提示先到管理后台填写 Funloom 登录参数。
3. 已配置时调用 `connectHostedGame({ appId, hostOrigin, timeoutMs: 10_000 })`。`hostOrigin` 为空则不传该字段。
4. 调用 `game.user.get()`。成功时玩家为 `{ id, nickname, avatarUrl }`。
5. 拿到玩家后才渲染开播、播放和评论。昵称和头像用这份资料。昵称空字符串时界面显示「玩家」加 `id` 的前 6 位。
6. 页面卸载时调用 `game.dispose()`。
7. 收到 `SESSION_ENDED` 后停止开播、停播和评论，断开本站 WebSocket，并显示「Funloom 会话已结束，请从入口重新进入」。

直接打开开发服务器地址时，SDK 以 `NOT_HOSTED` 失败。主播页和观众页只显示：请从 `funloom hosted dev` 打印的调试链接，或 Funloom 预览入口进入。不提供 Funloom 账号密码框，不伪造登录成功。管理后台仍可在这个地址打开。

本地调试命令是 `funloom hosted dev --project funloom.config.json --url <客户端地址>`。这个 JSON 由管理后台保存时写入，不手改。CLI 登录是开发者授权，由操作者按 CLI 提示完成。游戏代码不收集 Funloom 的密码、验证码或令牌。管理后台口令是直播服务自己的 `ADMIN_TOKEN`，用来保护 Guhwoo 密钥和 Funloom 登录参数。

发布后的自定义 API 必须是 HTTPS。Funloom 托管页的 CSP 允许连接同源和 HTTPS。直播服务对客户端来源开启 CORS，允许 `GET`、`POST`、`PUT`、`DELETE` 和 WebSocket 升级。允许的来源写在 `LIVE_ALLOWED_ORIGINS`（逗号分隔）。本地开发把客户端源站放进这个列表。

宿主 SDK 不向直播服务签发玩家令牌。开播、停播和 WebSocket 登记时，客户端提交自己读到的 `id`、`nickname`、`avatarUrl`。服务端用这个 `id` 区分主播和观众。这是本版接受的边界：不增加外部 OAuth。

## 页面

路由：

- `/admin` 管理后台
- `/host` 主播页
- `/watch` 观众页

主播页和观众页共用 Funloom 登录步骤。登录未完成时不显示开播、播放或评论。管理后台只校验 `ADMIN_TOKEN`。

### 管理后台

后台分两块，各自保存。先输入 `ADMIN_TOKEN`。口令只放在 `sessionStorage`，请求时放进 `Authorization: Bearer <ADMIN_TOKEN>`。口令错误返回 401，页面提示口令不正确。

Funloom 登录参数：

| 字段 | 规则 |
| --- | --- |
| 应用 ID `appId` | 必填，1 到 128 个字符，取自高级自定义游戏设置页 |
| API 地址 `apiBaseUrl` | 必填，`http` 或 `https` 的绝对地址 |
| 前端地址 `frontendBaseUrl` | 必填，`http` 或 `https` 的绝对地址 |
| 宿主源站 `hostOrigin` | 可空。填写时必须是不带路径的 `http` 或 `https` 源站，传给 `connectHostedGame` |

保存后同时写入 `data/funloom.json` 和项目根目录的 `funloom.config.json`。根目录文件只含 `appId`、`apiBaseUrl`、`frontendBaseUrl`，供 Funloom CLI 使用。已有内容会被这次保存覆盖。这两个文件都不进 git。新的登录参数在主播页和观众页下次加载时生效。

Guhwoo 参数：

| 字段 | 规则 |
| --- | --- |
| Guhwoo API 密钥 | 必填。已保存时输入框为空表示不修改。界面只显示末 4 位 |
| 形象图片 | 必填，公网 `https` URL |
| 外貌描述 | 必填，1 到 300 字 |
| 声音 | 必填。下拉列出预设，也可以写成一句描述，最长 200 字 |
| 人设 | 必填，1 到 500 字 |
| 画幅 | `auto`、`9:16` 或 `16:9`，默认 `auto` |

页面上只读展示、不可修改的两项：语言 `zh`，大脑 `hosted`。

声音预设来自 `GET /api/admin/voices`，使用已保存的密钥。密钥还没保存时，下拉为空，仍允许手写声音。

Guhwoo 参数在直播进行中也可以保存。已经开着的那场继续用开播时的参数。下一场使用新配置。

配置写入 `data/guhwoo.json`。这个文件不进 git。

### 主播页

主播页不编辑 Guhwoo 参数。它读取公开摘要：形象、外貌、声音、人设、画幅。未配置完成时开播按钮不可用，并提示先到管理后台保存。

开播后只保留停播。页面显示状态、字幕、评论，以及「即将结束」警告。主播页不创建 WHEP 播放器。主播页不显示 API 密钥。

观众页在 `status !== "live"` 时显示当前状态文案，不创建播放器。`live` 之后用返回的 `whepUrl` 播放。字幕叠在画面上。评论框在 `live` 时可发送。

任意已登录玩家都可以开播，只要当前状态是 `idle`。先成功开播的 `player.id` 成为这场的主播。只有这个 `id` 能停播。其他玩家使用观众页。主播自己也可以打开观众页观看；WHEP 仍只有观众页这一路，两个观众页同时播放不在本版保证范围内。

## 直播服务接口

### 配置文件

`data/funloom.json`：

```json
{
  "appId": "your-app-id",
  "apiBaseUrl": "http://neo.kurangames.cn",
  "frontendBaseUrl": "http://neo.kurangames.cn",
  "hostOrigin": ""
}
```

`appId`、`apiBaseUrl`、`frontendBaseUrl` 都非空，且两个地址合法时，Funloom 登录配置才算完成。`hostOrigin` 可以为空字符串。

`data/guhwoo.json`：

```json
{
  "apiKey": "gw_live_...",
  "image": "https://example.com/host.png",
  "description": "外貌描述",
  "voice": "warm_en_1",
  "persona": "人设",
  "aspectRatio": "auto"
}
```

五项角色字段和密钥都非空时，Guhwoo 配置才算完成。`aspectRatio` 只能是 `auto`、`9:16`、`16:9`。

### `GET /api/funloom`

公开。未完成时 `{ "configured": false, "appId": null, "hostOrigin": null }`。完成时 `configured` 为 `true`，并返回 `appId` 和 `hostOrigin`。不返回 `apiBaseUrl` 和 `frontendBaseUrl`。

### `GET /api/admin/funloom`

需要管理口令。返回完整 Funloom 配置和 `configured`。

### `PUT /api/admin/funloom`

需要管理口令。正文为 `appId`、`apiBaseUrl`、`frontendBaseUrl`、`hostOrigin`。校验失败返回 400，`error` 指出字段。成功后写入 `data/funloom.json` 和根目录 `funloom.config.json`，响应与 `GET /api/admin/funloom` 相同。

### `GET /api/guhwoo`

公开摘要，不含密钥。未完成时：

```json
{ "configured": false, "image": null, "description": null, "voice": null, "persona": null, "aspectRatio": null, "language": "zh", "brain": "hosted" }
```

完成时 `configured` 为 `true`，并带上已保存的形象、外貌、声音、人设和画幅。

### `GET /api/admin/config`

需要管理口令。返回公开摘要的同一组字段，外加 `apiKeyMask`（未设置时为 `null`，已设置时为 `••••` 加末 4 位）。响应里没有完整密钥。

### `PUT /api/admin/config`

需要管理口令。正文字段与配置文件相同，但 `apiKey` 可以省略或传空字符串，表示保留已保存的密钥。校验失败返回 400，`error` 指出字段。成功后原子写入 `data/guhwoo.json`，响应与 `GET /api/admin/config` 相同。

### `GET /api/admin/voices`

需要管理口令。用已保存的密钥请求 Guhwoo 声音预设，返回 SDK 给出的 `id` 和展示名。密钥未保存返回 400。Guhwoo 调用失败返回 502 和 `{ error: string }`。

### `GET /api/live`

公开。

`idle`：

```json
{ "status": "idle", "sessionId": null, "whepUrl": null, "host": null }
```

其他状态：

```json
{
  "status": "starting",
  "sessionId": "sess_...",
  "whepUrl": "https://...",
  "host": { "id": "player-id", "nickname": "昵称", "avatarUrl": null }
}
```

`whepUrl` 在 Guhwoo 尚未给出时为 `null`。响应里没有控制地址和 API 密钥。

### `POST /api/live`

正文只有玩家身份：

```json
{ "playerId": "player-id", "nickname": "昵称", "avatarUrl": null }
```

`playerId` 必须是非空字符串。`nickname` 必须是字符串。`avatarUrl` 必须是 `https` URL 或 `null`。角色参数不从这次请求读取。配置未完成返回 400，`error` 为「请先在管理后台完成 Guhwoo 配置」。当前不是 `idle` 返回 409。

服务端用已保存的配置和 `guhwoo` 的 camelCase 参数创建会话：

```js
client.createSession({
  character: {
    image: saved.image,
    description: saved.description,
    voice: saved.voice,
    persona: saved.persona,
  },
  brain: "hosted",
  language: "zh",
  aspectRatio: saved.aspectRatio,
})
```

不传 `rtmpUrls`。`idle` 到 `starting` 的切换在进程内是原子的，并发的第二场开播得到 409。创建成功后立刻 `connect()` 并等待 `ready()`。就绪后状态变为 `live`，并保存 `whepUrl`。

Guhwoo 的 402、429、503 把状态码和消息返回给主播页，房间保持 `idle`。创建已成功但连接或就绪失败时，立刻关闭该会话，房间回到 `idle`，接口返回 502。

成功响应：

```json
{ "status": "live", "sessionId": "sess_...", "whepUrl": "https://..." }
```

### `DELETE /api/live`

正文：`{ "playerId": "player-id" }`。

没有直播返回 409。`playerId` 不是当前主播返回 403。匹配时进入 `closing`，调用会话 `close()`，然后回到 `idle`。关闭调用失败仍把本地状态放回 `idle`，避免界面卡在开播中。成功时响应 `{ "status": "idle" }`。关闭失败时响应 502 和 `{ "status": "idle", "error": "直播已在本地结束，但 Guhwoo 会话关闭失败" }`。

### WebSocket `/ws`

连接后客户端发送：

```json
{ "type": "hello", "playerId": "player-id", "nickname": "昵称", "avatarUrl": null }
```

服务端立即回当前 `live.state`。未 `hello` 之前的 `chat` 回复 `{ "type": "error", "error": "请先完成登录" }`。

观众评论：

```json
{ "type": "chat", "text": "这件有蓝色吗" }
```

`text` 去掉首尾空白后为空，或超过 200 字，回复 `error`，不转发给 Guhwoo。状态不是 `live` 时同样拒绝。通过后调用控制通道的 `userText(text, nickname)`。昵称用该连接 `hello` 时的资料。

服务端向所有已 `hello` 的连接推送：

- `live.state`：`{ type, status, sessionId, whepUrl, host }`
- `speech`：`{ type, say, start, end }`，来自 `speech.started`
- `chat`：`{ type, from, playerId, nickname, avatarUrl, text }`。`from` 为 `viewer` 或 `character`。观众评论在转发给 Guhwoo 之前就广播。角色台词在 `speech.started` 时广播，`playerId` 为 `null`，`nickname` 为「主播」，`avatarUrl` 为 `null`。同一句角色台词只进评论列表一次。
- `session.warning`：`{ type, warning: "expiring" }`。只转发「约 60 秒后结束」。
- `session.closed`：`{ type, reason }`
- `error`：`{ type, error }`

刷新页面只重新 `hello` 和 `GET /api/live`，不重新创建 Guhwoo 会话。

## 控制通道

服务端在开播后持有唯一控制连接。连接断开后用原 `control_url` 重连，间隔 1 秒、2 秒、4 秒，最多 3 次，之后保持会话直到 Guhwoo 自己结束。Guhwoo 在失去控制连接两分钟后会结束会话。重连成功后不重放已发送评论。

`session.closed` 的 `reason` 原样广播：`client`、`max_duration`、`idle_timeout`、`disconnected`、`balance_exhausted`、`server_maintenance`、`server_error`。收到后房间变为 `idle`，观众页停止播放并显示对应中文说明。

进程收到退出信号时，若状态是 `starting`、`live` 或 `closing`，先关闭 Guhwoo 会话再退出。

## 观众播放

观众页在收到 `status: "live"` 且 `whepUrl` 非空时播放。优先使用 `guhwoo` 的 `watch(whepUrl, video)`。若该导出不能在浏览器中加载，客户端改用文档中的 WHEP 握手：向 `whepUrl` POST SDP offer，播放 answer，离开页面时 DELETE 返回的 `Location`。流还在启动、响应 503 时，按 `Retry-After` 重试，没有该头则 1 秒后重试，最多 30 秒。

## 失败时的界面

- Funloom 未配置：主播页和观众页提示去管理后台填写登录参数，不调用 SDK。
- 登录失败：停留在入口说明，不打开开播、播放和评论。
- 管理口令错误：停留在口令框。
- Funloom 参数保存 400：标出字段。
- 后台保存 400：标出字段。
- 开播时配置未完成：提示去管理后台保存。
- 开播 409：提示已有一场直播。
- 开播 402：余额不足。
- 开播 429：并发场次已满。
- 开播 503：暂时没有渲染器，提示稍后重试。
- 停播 403：提示只有当前主播能结束。
- 评论被拒：在评论框下显示 `error` 文本。

## 项目布局

```
funloom.config.json      管理后台保存时生成，供 Funloom CLI 使用，已加入 gitignore
client/                  Vite + TypeScript
server/                  Node 18+，依赖 guhwoo
data/funloom.json        管理后台写入，已加入 gitignore
data/guhwoo.json         管理后台写入，已加入 gitignore
```

环境变量：

- `ADMIN_TOKEN`：管理后台口令，只在服务端
- `PORT`：直播服务端口，默认 3000
- `LIVE_ALLOWED_ORIGINS`：允许的客户端源站

Guhwoo 密钥不放在环境变量里，只放在 `data/guhwoo.json`。

客户端开发服务器端口按 Vite 实际输出为准，并写入 CLI 的 `--url`。

## 验收

不连接 Guhwoo 的测试：

- 缺少字段、超长描述、空评论、超过 200 字的评论被拒绝。
- 没有管理口令或口令错误时，读取和保存 Guhwoo 配置、读取和保存 Funloom 登录参数返回 401。
- Funloom 未完成时，公开接口 `configured` 为 `false`。保存成功后公开接口只返回 `appId` 和 `hostOrigin`，并生成根目录 `funloom.config.json`。
- 保存成功后，Guhwoo 公开摘要不含密钥；管理接口只返回末 4 位。
- 配置未完成时开播返回 400。开播请求里的形象、外貌、声音、人设被忽略，会话使用已保存的配置。
- 第二场开播返回 409。
- 非主播 `player.id` 停播返回 403。
- 创建会话成功但就绪失败时，关闭函数被调用，状态回到 `idle`。
- 未 `hello` 的评论被拒绝。

有密钥时的手工验收，从 CLI 调试链接进入：

- 管理后台保存密钥和角色后，主播页能看到这些角色参数，看不到完整密钥。
- 主播页能看到当前玩家昵称。
- 开播后观众页出现画面。
- 观众评论后，角色中文回复出现在字幕和评论列表。
- 主播停播后画面停止，`GET /api/live` 为 `idle`。
- 直接打开 Vite 地址时，管理后台仍可配置；主播页和观众页看到 `NOT_HOSTED` 说明，不能开播。
