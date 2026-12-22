# 角色卡测试手机按观众页直播间显示 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 角色卡编辑页左侧在开测后变成缩小后的观众页直播间，布局与观众页一致；测试仍不扣 KK、不接正式观众流。

**Architecture:** 左侧手机框内放入与 `watch.html` 直播间相同的结构和 class。直播间先按 `420px` 排版，再按手机框宽度整体缩放。测试交互由 `client/src/roleTestRoom.ts` 处理，只请求测试接口和 `/api/products`。送礼和充值只改左侧本地展示。正式观众页的隐藏礼物栏和充值行保持原样。

**Tech Stack:** 现有 Vite 管理后台、`node:test`、`watch.html` 直播间样式、`/api/admin/role-test`、`/api/products`。

## Global Constraints

- 未开测时，左侧继续显示角色封面、标题和静态输入提示。
- 开测后，左侧手机框里放入观众页直播间，包含：主播名、直播画面、主播字幕、打开声音、礼物栏、余额和充值、弹幕条、公屏、选档、发送、扣费确认、「我的 SC」。
- 登录页、关播大厅、直播记录和回放不放进测试手机。
- 测试身份固定为已登录的「测试」。输入框可直接发言，占位文案为「说点什么…」。登录提示条不显示。
- 不显示真实观看人数。观众入口保持隐藏，也不打开正式场的在线观众列表。
- 画幅使用当前测试角色已保存的画幅。
- 观众页当前把礼物栏和充值行藏起来了。测试手机把这两处显示出来，方便点选。其余直播间结构与观众页相同。
- 直播间先按观众页宽度 `420px` 排版。
- 再按手机框可用宽度整体等比缩小。字号、间距、圆角一起缩小。
- 缩小后，主播名、礼物、充值、弹幕条、公屏、选档和发送的相对位置与观众页一致。
- 左栏可以略加宽，让缩小后的画面仍能看清。内部布局不因左栏变窄而改成另一套排列。
- 画面只播放 `/media/role-test.flv`。测试手机不请求 `/api/live`，不连接正式观众房间，不播放 `/media/live.flv`。
- 主播名使用当前测试角色已保存的角色名。
- 弹幕档位来自现有已启用商品。点「选档」打开与观众页相同的档位面板。
- 选档并输入后，先弹出与观众页相同的扣费确认。确认后弹幕进入测试场公屏和弹幕条，并交给测试场数字人。确认框上的价格只用于对照，不扣 KK 币。
- 「本次直播不再提示」只作用于当前这场测试。
- 「我的 SC」只记录这场测试里自己发出的弹幕。
- 数字人继续使用现有阅读规则：高价档优先，同档按发送先后；主播正在说时先避让，说完再接下一句。
- 礼物栏读取现有已上架商品。点礼物后，画面飘出该礼物，公屏出现「测试 送出了{礼物名}」。不调用 `/api/gifts`，不扣 KK 币，正式场看不到这次送礼。
- 余额显示测试余额 `0 KK币`。点充值后提示「测试充值完成」，余额仍为 `0 KK币`。不打开 Funloom 结账，不请求钱包或充值接口。
- 发送栏旁上浮的礼物表情保持与观众页相同的展示。
- 打开声音、收起或展开弹幕条、点开弹幕详情，交互与观众页相同。
- 停止测试后，左侧回到未开测的角色封面。
- 正式直播、观众页、`/api/live`、`/media/live.flv` 只反映正式场。
- 测试弹幕、测试送礼、测试充值不进入正式公屏，不写入观众页直播记录，不改变正式场余额。
- 开始或停止测试不停正式直播。
- 测试 key 缺失、角色有未保存修改、角色配置不完整、开播失败时，左侧保持未开测，后台显示原因。
- 自动测试不连接真实 Guhwoo，也不开启真实付费直播。
- 用户没有要求时不要提交 git。

---

## File structure

- `server/src/liveRoom.js`：测试和正式聊天记录补上 `sentAt`，供弹幕条计算剩余时间。
- `server/test/liveHttp.test.js`：角色测试弹幕记录带档位、价格、时长和 `sentAt`。
- `client/admin.html`：左侧手机改为封面层 + 缩放后的观众页直播间。直播间 id 使用 `rt-` 前缀。
- `client/watch.html`：给直播间关键节点补上与测试手机共用的 class，id 保持不变。
- `client/src/styles.css`：直播间样式同时作用于观众页和 `.watch-embed`；测试手机显示礼物栏和充值行；手机框按 `420px` 缩放。
- `client/src/roleTestRoom.ts`：测试直播间的档位、确认发送、弹幕条、公屏、礼物、充值、声音和缩放。
- `client/src/admin.ts`：开始/停止测试时切换封面和测试直播间。
- `client/test/watchMarkup.test.js`：手机结构和缩放样式。
- `client/test/roleTestRoom.test.js`：测试直播间脚本不碰正式流和 Funloom。

---

### Task 1: 测试弹幕记录带上发送时间

**Files:**
- Modify: `server/src/liveRoom.js`
- Modify: `server/test/liveHttp.test.js`

**Interfaces:**
- Consumes: `createLiveRoom().chat()`、`GET /api/admin/role-test`
- Produces: `chats[]` 中观众弹幕包含 `nickname`、`text`、`tier`、`price`、`seconds`、`sentAt`

- [ ] **Step 1: Write the failing test**

在 `server/test/liveHttp.test.js` 的 `role test chat reaches the host without charging` 末尾追加：

```js
  const highLine = roleTest.getState().chats.find((item) => item.text === '高档')
  assert.equal(highLine.nickname, '测试')
  assert.equal(highLine.tier, 'red')
  assert.equal(highLine.price, 9)
  assert.equal(highLine.seconds, 30)
  assert.equal(Number.isInteger(highLine.sentAt), true)
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test --test-name-pattern "role test chat" test/liveHttp.test.js`  
工作目录：`server`  
Expected: FAIL，`highLine.sentAt` 不是整数

- [ ] **Step 3: Write minimal implementation**

在 `server/src/liveRoom.js` 的 `chat()` 里，构造 `chat` 对象时加入发送时间：

```js
      const chat = {
        type: 'chat',
        ...(messageId ? { id: messageId } : {}),
        from: 'viewer',
        playerId: player.playerId,
        nickname: player.nickname,
        avatarUrl: player.avatarUrl,
        text: value,
        sentAt: now(),
        ...(tone ? { tier: tone, ...(amount !== null ? { price: amount } : {}), ...(duration ? { seconds: duration } : {}) } : {}),
      }
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test --test-name-pattern "role test chat" test/liveHttp.test.js`  
工作目录：`server`  
Expected: PASS

---

### Task 2: 左侧手机放入观众页直播间结构

**Files:**
- Modify: `client/admin.html`
- Modify: `client/watch.html`
- Modify: `client/test/watchMarkup.test.js`

**Interfaces:**
- Consumes: `watch.html` 中 `#studio` 直播间结构
- Produces: `#role-phone` 内含 `#role-phone-cover`、`#role-phone-rest`、`.watch-embed`、`#rt-studio`、`#rt-video`、`#rt-host-name`、`#rt-gifts`、`#rt-recharge`、`#rt-danmaku-track`、`#rt-screen-list`、`#rt-chat`、`#rt-tier-sheet`、`#rt-charge-confirm`、`#rt-sc-sheet`

- [ ] **Step 1: Write the failing test**

把 `client/test/watchMarkup.test.js` 里 `role editor phone can run a private tiered live test` 换成：

```js
test('role editor phone can run a private tiered live test', () => {
  const admin = fs.readFileSync(new URL('../admin.html', import.meta.url), 'utf8')
  const phone = admin.slice(admin.indexOf('class="role-phone"'), admin.indexOf('id="role-edit-pane"'))
  assert.match(phone, /id="role-phone-cover"/)
  assert.match(phone, /id="role-phone-rest"/)
  assert.match(phone, /class="watch-embed"/)
  assert.match(phone, /id="rt-studio"/)
  assert.match(phone, /id="rt-video"/)
  assert.match(phone, /id="rt-host-name"/)
  assert.match(phone, /id="rt-caption"/)
  assert.match(phone, /id="rt-unmute"/)
  assert.match(phone, /id="rt-wallet"/)
  assert.match(phone, /id="rt-recharge"/)
  assert.match(phone, /id="rt-gifts"/)
  assert.match(phone, /id="rt-danmaku-track"/)
  assert.match(phone, /id="rt-screen-list"/)
  assert.match(phone, /id="rt-chat"/)
  assert.match(phone, /id="rt-send"/)
  assert.match(phone, />选档</)
  assert.match(phone, /id="rt-tier-sheet"/)
  assert.match(phone, /id="rt-charge-confirm"/)
  assert.match(phone, /确认并发送/)
  assert.match(phone, /id="rt-sc-sheet"/)
  assert.match(phone, /说点什么…/)
  assert.equal(phone.includes('id="role-test-tier"'), false)
  assert.equal(phone.includes('<iframe'), false)
  assert.equal(phone.includes('id="login"'), false)
  assert.equal(phone.includes('id="lobby"'), false)
  assert.match(admin, /id="role-test-toggle"/)
})
```

再追加：

```js
test('watch live room keeps shared classes for the admin phone', () => {
  const html = fs.readFileSync(new URL('../watch.html', import.meta.url), 'utf8')
  const studio = html.slice(html.indexOf('id="studio"'), html.indexOf('src="/src/watch.ts"'))
  assert.match(studio, /class="recharge-button"/)
  assert.match(studio, /class="send-button"/)
  assert.match(studio, /class="watch-chat"/)
  assert.match(studio, /id="gifts"/)
  assert.match(studio, /id="recharge"/)
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test --test-name-pattern "private tiered|shared classes" test/watchMarkup.test.js`  
工作目录：`client`  
Expected: FAIL

- [ ] **Step 3: Write minimal implementation**

`client/watch.html` 只加 class，不改现有 id：

- `#recharge` 增加 `class="recharge-button"`
- `#chat` 增加 `class="watch-chat"`
- `#send` 增加 `class="send-button"`
- `#studio` 增加 `class="watch-studio"`
- `#gate` 增加 `class="watch-gate"`
- `#status` 增加 `class="watch-status"`
- `#caption-host` 增加 `class="caption-host"`
- `#screen-list` 增加 `class="screen-list"`
- `#change-tier` 增加 `class="change-tier"`
- `#charge-title` 增加 `class="charge-title"`
- `#charge-detail` 增加 `class="charge-detail"`
- `#charge-cancel` 增加 `class="charge-cancel"`
- `#charge-ok` 增加 `class="charge-ok"`
- `#danmaku-detail-text` 增加 `class="danmaku-detail-text"`
- `#gifts-status` 增加 `class="mask gifts-status"`
- `#sc-close` 增加 `class="sc-close"`

`client/admin.html` 的 `.role-phone` 换成：

```html
            <div class="role-phone">
              <div class="role-phone-top">
                <span id="role-phone-title">直播间</span>
              </div>
              <div class="role-phone-stage" id="role-phone-stage">
                <span id="role-phone-cover">待上传封面</span>
              </div>
              <div class="role-phone-input" id="role-phone-rest">说点什么…</div>
              <div class="watch-embed" id="role-test-live" hidden>
                <div class="watch-embed-canvas">
                  <section id="rt-studio" class="watch-studio">
                    <div class="stage" id="rt-stage" data-aspect="9:16">
                      <video id="rt-video" autoplay muted playsinline></video>
                      <header class="room-bar">
                        <h1 id="rt-host-name" class="host-name">主播</h1>
                        <button id="rt-audience" type="button" class="audience" hidden aria-expanded="false">
                          <span id="rt-audience-faces" class="audience-faces"></span>
                          <span id="rt-audience-count"></span>
                        </button>
                      </header>
                      <p id="rt-gate" class="lead watch-gate" hidden>未登录可以看公屏，登录后才能发言。</p>
                      <button id="rt-unmute" type="button" class="unmute" hidden>打开声音</button>
                      <div id="rt-caption" class="caption" hidden>
                        <p id="rt-caption-context" class="caption-context" hidden></p>
                        <p id="rt-caption-say" class="caption-say"><strong id="rt-caption-host" class="caption-host"></strong><span id="rt-caption-body"></span></p>
                      </div>
                      <p id="rt-status" class="watch-status"></p>
                      <div class="dock">
                        <p class="row wallet-row"><span id="rt-wallet"><span id="rt-balance">0 KK币</span></span><button id="rt-recharge" type="button" class="recharge-button">充值</button></p>
                        <p id="rt-gifts-status" class="mask gifts-status" hidden>测试充值完成</p>
                        <div id="rt-gifts" class="gifts" aria-label="礼物"></div>
                        <div class="danmaku-row">
                          <div class="danmaku-bar">
                            <div id="rt-danmaku-track" class="danmaku-track" aria-label="弹幕"></div>
                          </div>
                          <button id="rt-danmaku-sc" type="button" class="danmaku-sc" aria-expanded="true" aria-label="收起弹幕">SC&gt;</button>
                        </div>
                        <div id="rt-danmaku-detail" class="danmaku-detail" hidden>
                          <p id="rt-danmaku-detail-meta"></p>
                          <p id="rt-danmaku-detail-text" class="danmaku-detail-text"></p>
                        </div>
                        <div id="rt-screen" class="screen"><ul id="rt-screen-list" class="screen-list"></ul></div>
                        <form id="rt-chat" class="watch-chat">
                          <p id="rt-tier-picked" class="tier-picked" hidden><button id="rt-change-tier" type="button" class="change-tier">换档</button></p>
                          <button id="rt-sc" type="button" class="sc-button" aria-expanded="false">我的</button>
                          <label class="composer"><span class="visually-hidden">公屏</span><input name="text" maxlength="200" placeholder="说点什么…" /></label>
                          <div class="send-gifts" aria-hidden="true"><span>🌹</span><span>❤️</span><span>🎂</span><span>🌹</span></div>
                          <div class="send-stack">
                            <button id="rt-send" type="submit" class="send-button">选档</button>
                            <span id="rt-send-price" class="send-price" hidden></span>
                          </div>
                          <p id="rt-error" class="error"></p>
                        </form>
                        <div id="rt-charge-confirm" class="charge-confirm" hidden>
                          <div class="charge-card" role="dialog" aria-modal="true" aria-labelledby="rt-charge-title">
                            <p id="rt-charge-title" class="charge-title"></p>
                            <p id="rt-charge-detail" class="charge-detail"></p>
                            <label class="charge-skip"><input id="rt-charge-skip" type="checkbox" /> 本次直播不再提示</label>
                            <div class="charge-actions">
                              <button id="rt-charge-cancel" type="button" class="charge-cancel">取消</button>
                              <button id="rt-charge-ok" type="button" class="charge-ok">确认并发送</button>
                            </div>
                          </div>
                        </div>
                        <div id="rt-sc-sheet" class="sc-sheet" hidden>
                          <div class="audience-sheet-head">
                            <p>我的 SC</p>
                            <button id="rt-sc-close" type="button" class="sc-close" aria-label="关闭">×</button>
                          </div>
                          <div id="rt-mine-list" class="mine-list"></div>
                          <p id="rt-mine-empty" class="mine-empty">还没有发送弹幕</p>
                        </div>
                      </div>
                      <div id="rt-tier-sheet" class="tier-sheet" hidden>
                        <div class="tier-head">
                          <p>选择弹幕档位</p>
                          <button id="rt-tier-close" type="button" aria-label="关闭">×</button>
                        </div>
                        <p id="rt-tier-summary" class="tier-summary"></p>
                        <p id="rt-tier-empty" class="tier-note" hidden>还没有启用的弹幕</p>
                        <div id="rt-tier-grid" class="tier-grid"></div>
                        <p class="tier-note">选择档位后返回输入栏，草稿保留</p>
                      </div>
                    </div>
                  </section>
                </div>
              </div>
            </div>
```

去掉旧的 `#role-test-video`、`#role-test-caption`、`#role-test-screen`、`#role-test-chat`、`#role-test-tier`。

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test test/watchMarkup.test.js`  
工作目录：`client`  
Expected: PASS

---

### Task 3: 直播间样式共用，并按 420px 缩放

**Files:**
- Modify: `client/src/styles.css`
- Modify: `client/test/watchMarkup.test.js`

**Interfaces:**
- Consumes: `.watch-embed`、`.watch-embed-canvas`、观众页直播间 class
- Produces: `.watch-embed` 内直播间宽度 `420px`；`.role-phone.is-live` 时封面隐藏；测试手机显示 `.wallet-row` 和 `.gifts`

- [ ] **Step 1: Write the failing test**

在 `client/test/watchMarkup.test.js` 追加：

```js
test('admin phone scales a 420px watch room and shows gifts and recharge', () => {
  const css = fs.readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8')
  assert.match(css, /\.watch-embed-canvas\s*\{[^}]*width:\s*420px/)
  assert.match(css, /\.watch-embed-canvas\s*\{[^}]*transform:\s*scale\(var\(--phone-scale\)\)/)
  assert.match(css, /\.role-phone\.is-live\s+\.role-phone-top/)
  assert.match(css, /\.watch-embed\s+\.wallet-row\s*\{[^}]*display:\s*flex/)
  assert.match(css, /\.watch-embed\s+\.gifts\s*\{[^}]*display:\s*flex/)
  assert.match(css, /:is\(body\.watch,\s*\.watch-embed\)\s+\.host-name/)
  assert.equal(css.includes('body.watch .gifts { display: none; }'), true)
  assert.equal(css.includes('body.watch .wallet-row { display: none; }'), true)
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test --test-name-pattern "420px watch room" test/watchMarkup.test.js`  
工作目录：`client`  
Expected: FAIL

- [ ] **Step 3: Write minimal implementation**

把 `client/src/styles.css` 里所有直播间规则的 `body.watch` 改成 `:is(body.watch, .watch-embed)`。大厅、登录、休息页、`body.watch .shell`、`body.watch.is-resting` 保持 `body.watch`。

把直播间 ID 选择器改成共用 class，例如：

```css
:is(body.watch, .watch-embed) .recharge-button,
:is(body.watch, .watch-embed) .watch-chat button {
  flex: none;
  padding: 6px 12px;
  background: rgba(255, 255, 255, 0.14);
  color: white;
}
:is(body.watch, .watch-embed) .watch-gate { position: relative; z-index: 3; margin: 4px 16px 0; color: rgba(255, 255, 255, 0.72); font-size: 13px; }
:is(body.watch, .watch-embed) .watch-status:empty,
:is(body.watch, .watch-embed) #gifts-status[hidden],
:is(body.watch, .watch-embed) .gifts-status[hidden] { display: none; }
:is(body.watch, .watch-embed) .watch-studio { flex: 1; display: flex; flex-direction: column; min-height: 100%; }
:is(body.watch, .watch-embed) .watch-studio .stage,
:is(body.watch, .watch-embed) .watch-studio .stage[data-aspect="16:9"] {
  flex: 1;
  width: 100%;
  min-height: 100%;
  aspect-ratio: auto;
  margin: 0;
  display: flex;
  flex-direction: column;
  background: #37334D;
}
:is(body.watch, .watch-embed) .caption-host { color: white; font-weight: 700; margin-right: 0; }
:is(body.watch, .watch-embed) .screen-list {
  display: flex;
  flex-direction: column;
  justify-content: flex-end;
  gap: 4px;
  min-height: 100%;
  margin: 0;
  padding: 0;
  list-style: none;
}
:is(body.watch, .watch-embed) .watch-status {
  position: absolute;
  z-index: 3;
  left: 50%;
  top: 50%;
  margin: 0;
  transform: translate(-50%, -50%);
  color: white;
  font-size: 16px;
  text-align: center;
  text-shadow: 0 1px 2px rgba(0, 0, 0, 0.65);
  pointer-events: none;
}
:is(body.watch, .watch-embed) .gifts-status { margin: 0 0 8px; }
:is(body.watch, .watch-embed) .watch-chat {
  position: relative;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin: 0;
  padding: 0;
  background: transparent;
  border: 0;
}
:is(body.watch, .watch-embed) .send-button {
  min-width: 64px;
  height: 42px;
  padding: 0 14px;
  border-radius: 21px;
  background: #2c2d3a;
  color: white;
}
:is(body.watch, .watch-embed) .send-button:disabled {
  background: #2c2d3a;
  color: rgba(255, 255, 255, 0.35);
  cursor: not-allowed;
}
:is(body.watch, .watch-embed) .change-tier {
  width: auto;
  padding: 4px 12px;
  border-radius: 999px;
  background: #2c2d3a;
  color: white;
  font-size: 12px;
}
:is(body.watch, .watch-embed) .watch-chat[data-tier] {
  margin: 8px -12px -16px;
  padding: 10px 12px 14px;
  background: #171720;
}
:is(body.watch, .watch-embed) .watch-chat[data-tier="blue"] input { background: #dbeafe; color: #1e3a8a; }
:is(body.watch, .watch-embed) .watch-chat[data-tier="green"] input { background: #d1fae5; color: #065f46; }
:is(body.watch, .watch-embed) .watch-chat[data-tier="yellow"] input { background: #fef3c7; color: #92400e; }
:is(body.watch, .watch-embed) .watch-chat[data-tier="red"] input { background: #fce7f3; color: #9d174d; }
:is(body.watch, .watch-embed) .watch-chat[data-tier] .send-button:not(:disabled) { background: #9a4b5c; }
:is(body.watch, .watch-embed) .charge-title { font-size: 16px; font-weight: 700; }
:is(body.watch, .watch-embed) .charge-detail { margin-top: 6px; color: rgba(255, 255, 255, 0.62); font-size: 13px; }
:is(body.watch, .watch-embed) .charge-cancel { background: #3a3b4a; color: white; }
:is(body.watch, .watch-embed) .charge-ok { background: #9a4b5c; color: white; }
:is(body.watch, .watch-embed) .danmaku-detail-text { margin-top: 2px; font-weight: 700; }
:is(body.watch, .watch-embed) .watch-chat input {
  margin: 0;
  height: 42px;
  padding: 0 14px;
  border: 0;
  border-radius: 999px;
  background: rgba(8, 6, 14, 0.72);
  color: white;
}
:is(body.watch, .watch-embed) .watch-chat input::placeholder { color: rgba(255, 255, 255, 0.45); }
:is(body.watch, .watch-embed) .watch-chat .error { flex-basis: 100%; margin: 0; }
```

`#gifts-status` 在测试手机里改成了 `#rt-gifts-status`，所以给该节点加 `class="mask gifts-status"`，样式改用 `.gifts-status`。`watch.html` 的 `#gifts-status` 同样加上 `gifts-status`。

观众页继续隐藏礼物和充值：

```css
body.watch .wallet-row { display: none; }
body.watch .gifts { display: none; }
```

测试手机显示它们，并加上缩放：

```css
.role-editor-grid { grid-template-columns: 320px minmax(0, 1fr); }
.role-phone { width: 320px; min-height: 640px; }
.role-phone.is-live .role-phone-top,
.role-phone.is-live .role-phone-stage,
.role-phone.is-live .role-phone-input { display: none; }
.role-phone.is-live { padding: 0; }
.watch-embed {
  position: relative;
  width: 100%;
  height: 640px;
  overflow: hidden;
  background: #37334D;
}
.watch-embed-canvas {
  width: 420px;
  height: calc(640px / var(--phone-scale, 0.7619));
  transform: scale(var(--phone-scale, 0.7619));
  transform-origin: top left;
}
.watch-embed .watch-studio,
.watch-embed .stage {
  min-height: 100%;
  height: 100%;
}
.watch-embed .wallet-row { display: flex; align-items: center; gap: 8px; }
.watch-embed .gifts { display: flex; }
```

删掉旧的 `#role-test-video`、`#role-test-caption`、`#role-test-live`、`#role-test-screen`、`#role-test-chat`、`#role-test-tier` 规则。

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test test/watchMarkup.test.js`  
工作目录：`client`  
Expected: PASS

---

### Task 4: 测试直播间按观众页交互，但不扣费、不接正式流

**Files:**
- Create: `client/src/roleTestRoom.ts`
- Create: `client/test/roleTestRoom.test.js`
- Modify: `client/src/admin.ts`
- Modify: `client/admin.html`

**Interfaces:**
- Consumes: `GET /api/products`、`GET /api/admin/role-test`、`POST /api/admin/role-test/chat`、`playPlatformStream`、`tierChoiceCopy`、`giftCaption`、`diamondLabel`、`danmakuRemain`
- Produces:
  - `fitRolePhone(phone: HTMLElement): void`
  - `startRoleTestRoom(input: { hostName: string, aspectRatio: string, playbackUrl: string }): Promise<void>`
  - `stopRoleTestRoom(): void`
  - `paintRoleTestRoom(): Promise<void>`

- [ ] **Step 1: Write the failing test**

创建 `client/test/roleTestRoom.test.js`：

```js
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

test('role test room uses the private stream and never charges', () => {
  const source = fs.readFileSync(new URL('../src/roleTestRoom.ts', import.meta.url), 'utf8')
  assert.match(source, /\/api\/products/)
  assert.match(source, /\/api\/admin\/role-test/)
  assert.match(source, /测试充值完成/)
  assert.match(source, /0 KK币|diamondLabel\(0\)/)
  assert.match(source, /giftCaption/)
  assert.match(source, /测试/)
  assert.match(source, /420/)
  assert.equal(source.includes('/api/live'), false)
  assert.equal(source.includes('/media/live.flv'), false)
  assert.equal(source.includes('/api/gifts'), false)
  assert.equal(source.includes('/api/funloom/wallet'), false)
  assert.equal(source.includes('/api/funloom/recharge'), false)
  assert.equal(source.includes('openCheckoutUrl'), false)
  assert.equal(source.includes('WebSocket'), false)
})

test('admin starts the scaled watch room instead of the old tier select', () => {
  const source = fs.readFileSync(new URL('../src/admin.ts', import.meta.url), 'utf8')
  assert.match(source, /startRoleTestRoom/)
  assert.match(source, /stopRoleTestRoom/)
  assert.match(source, /fitRolePhone/)
  assert.equal(source.includes('#role-test-tier'), false)
  assert.equal(source.includes('#role-test-chat'), false)
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test test/roleTestRoom.test.js`  
工作目录：`client`  
Expected: FAIL，找不到 `client/src/roleTestRoom.ts`

- [ ] **Step 3: Write minimal implementation**

创建 `client/src/roleTestRoom.ts`。所有查询都限制在 `.role-phone` 内。核心行为：

```ts
import { diamondLabel, giftCaption } from './giftCopy.js'
import { danmakuRemain, tierChoiceCopy } from './danmakuOrder.js'
import { playPlatformStream } from './flvPlayer.js'

const phone = document.querySelector<HTMLElement>('.role-phone')!
const embed = document.querySelector<HTMLElement>('#role-test-live')!
const stage = document.querySelector<HTMLElement>('#rt-stage')!
const video = document.querySelector<HTMLVideoElement>('#rt-video')!
const hostName = document.querySelector<HTMLElement>('#rt-host-name')!
const caption = document.querySelector<HTMLElement>('#rt-caption')!
const captionHost = document.querySelector<HTMLElement>('#rt-caption-host')!
const captionBody = document.querySelector<HTMLElement>('#rt-caption-body')!
const gifts = document.querySelector<HTMLElement>('#rt-gifts')!
const giftsStatus = document.querySelector<HTMLElement>('#rt-gifts-status')!
const balance = document.querySelector<HTMLElement>('#rt-balance')!
const screenList = document.querySelector<HTMLElement>('#rt-screen-list')!
const track = document.querySelector<HTMLElement>('#rt-danmaku-track')!
const chat = document.querySelector<HTMLFormElement>('#rt-chat')!
const input = chat.querySelector('input')!
const send = document.querySelector<HTMLButtonElement>('#rt-send')!
const error = document.querySelector<HTMLElement>('#rt-error')!
const tierSheet = document.querySelector<HTMLElement>('#rt-tier-sheet')!
const chargeConfirm = document.querySelector<HTMLElement>('#rt-charge-confirm')!

type Product = { itemId: string, name: string, exchangePrice: number, seconds?: number, emoji?: string }
type ChatLine = { nickname?: string, text?: string, tier?: string, price?: number, seconds?: number, sentAt?: number, from?: string }

let products: Product[] = []
let selected: Product | null = null
let tierChosen = false
let skipChargeConfirm = false
let seen = new Set<string>()
let stopPlayback: (() => void) | null = null
let poll = 0

export function fitRolePhone(target = phone) {
  const scale = target.clientWidth / 420
  target.style.setProperty('--phone-scale', String(scale))
}

function tierTone(name: string) {
  if (name.includes('蓝')) return 'blue'
  if (name.includes('绿')) return 'green'
  if (name.includes('黄')) return 'yellow'
  if (name.includes('红')) return 'red'
  return 'plain'
}

function addScreen(nickname: string, text: string, tier = '') {
  const item = document.createElement('li')
  if (tier === 'blue' || tier === 'green' || tier === 'yellow' || tier === 'red') item.dataset.tier = tier
  const who = document.createElement('strong')
  who.textContent = nickname
  const body = document.createElement('span')
  body.textContent = text
  item.append(who, body)
  screenList.append(item)
}

function floatGift(symbol: string) {
  const gift = document.createElement('span')
  gift.className = 'gift-float'
  gift.textContent = symbol
  gift.style.setProperty('--gift-rise', `-${Math.max(140, stage.clientHeight - 88)}px`)
  stage.append(gift)
  gift.addEventListener('animationend', () => gift.remove())
}

async function loadProducts() {
  const response = await fetch('/api/products')
  const body = await response.json().catch(() => ({}))
  products = Array.isArray(body.items) ? body.items : []
  gifts.replaceChildren()
  for (const item of products) {
    const button = document.createElement('button')
    button.type = 'button'
    button.dataset.itemId = item.itemId
    const emoji = document.createElement('span')
    emoji.textContent = item.emoji || '🎁'
    const name = document.createElement('span')
    name.className = 'gift-name'
    name.textContent = item.name
    const price = document.createElement('span')
    price.className = 'gift-price'
    price.textContent = diamondLabel(item.exchangePrice)
    button.append(emoji, name, price)
    gifts.append(button)
  }
}

export async function paintRoleTestRoom() {
  const response = await fetch('/api/admin/role-test')
  const state = await response.json().catch(() => ({}))
  caption.hidden = !state.caption
  captionHost.textContent = `${state.hostName || hostName.textContent || '主播'}:`
  captionBody.textContent = state.caption || ''
  for (const line of (state.chats || []) as ChatLine[]) {
    const key = `${line.sentAt || ''}:${line.nickname || ''}:${line.text || ''}`
    if (seen.has(key)) continue
    seen.add(key)
    addScreen(line.nickname || '测试', line.text || '', line.tier || '')
    if (line.from !== 'character' && line.tier) {
      const chip = document.createElement('button')
      chip.type = 'button'
      chip.className = 'danmaku-chip'
      chip.dataset.tier = line.tier
      chip.textContent = line.nickname || '测试'
      track.append(chip)
      const remain = danmakuRemain(Number(line.seconds) || 0, Number(line.sentAt) || Date.now(), Date.now())
      if (remain) window.setTimeout(() => chip.remove(), remain)
    }
  }
}

export async function startRoleTestRoom(start: { hostName: string, aspectRatio: string, playbackUrl: string }) {
  phone.classList.add('is-live')
  embed.hidden = false
  fitRolePhone()
  hostName.textContent = start.hostName || '主播'
  stage.dataset.aspect = start.aspectRatio === '16:9' ? '16:9' : '9:16'
  balance.textContent = diamondLabel(0)
  giftsStatus.hidden = true
  skipChargeConfirm = false
  seen = new Set()
  screenList.replaceChildren()
  track.replaceChildren()
  input.disabled = false
  input.placeholder = '说点什么…'
  await loadProducts()
  const playback = playPlatformStream(video, start.playbackUrl)
  stopPlayback = () => playback.stop()
  await paintRoleTestRoom()
  window.clearInterval(poll)
  poll = window.setInterval(() => { paintRoleTestRoom().catch(() => {}) }, 1000)
}

export function stopRoleTestRoom() {
  window.clearInterval(poll)
  stopPlayback?.()
  stopPlayback = null
  video.removeAttribute('src')
  embed.hidden = true
  phone.classList.remove('is-live')
  chargeConfirm.hidden = true
  tierSheet.hidden = true
}

gifts.addEventListener('click', (event) => {
  const button = (event.target as HTMLElement).closest('button')
  const item = products.find((entry) => entry.itemId === button?.dataset.itemId)
  if (!item) return
  floatGift(item.emoji || '🎁')
  addScreen('测试', giftCaption(item.name))
})

document.querySelector('#rt-recharge')!.addEventListener('click', () => {
  giftsStatus.hidden = false
  giftsStatus.textContent = '测试充值完成'
  balance.textContent = diamondLabel(0)
})
```

档位和发送按下面实现：

```ts
const tierGrid = document.querySelector<HTMLElement>('#rt-tier-grid')!
const sendPrice = document.querySelector<HTMLElement>('#rt-send-price')!
const tierPicked = document.querySelector<HTMLElement>('#rt-tier-picked')!
const chargeTitle = document.querySelector<HTMLElement>('#rt-charge-title')!
const chargeDetail = document.querySelector<HTMLElement>('#rt-charge-detail')!
const chargeSkip = document.querySelector<HTMLInputElement>('#rt-charge-skip')!
const mineList = document.querySelector<HTMLElement>('#rt-mine-list')!
const mineEmpty = document.querySelector<HTMLElement>('#rt-mine-empty')!
const scSheet = document.querySelector<HTMLElement>('#rt-sc-sheet')!
const unmute = document.querySelector<HTMLButtonElement>('#rt-unmute')!
const danmakuSc = document.querySelector<HTMLButtonElement>('#rt-danmaku-sc')!
const danmakuRow = document.querySelector<HTMLElement>('.watch-embed .danmaku-row')!
const mines: { name: string, text: string, tier: string }[] = []

function renderTiers() {
  tierGrid.replaceChildren()
  for (const item of products) {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'tier-card'
    button.dataset.tier = tierTone(item.name)
    button.dataset.itemId = item.itemId
    button.textContent = `${item.name} · ${diamondLabel(item.exchangePrice)}`
    tierGrid.append(button)
  }
}

function chooseTier(item: Product) {
  selected = item
  tierChosen = true
  const tone = tierTone(item.name)
  const copy = tierChoiceCopy({ tone, price: item.exchangePrice })
  send.textContent = '发送'
  sendPrice.hidden = false
  sendPrice.textContent = copy.price
  tierPicked.hidden = false
  chat.dataset.tier = tone
  tierSheet.hidden = true
}

async function postChat(text: string) {
  const tone = selected ? tierTone(selected.name) : ''
  const response = await fetch('/api/admin/role-test/chat', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      text,
      tier: tone === 'plain' ? '' : tone,
      seconds: selected?.seconds || 0,
      price: selected?.exchangePrice || 0,
    }),
  })
  const body = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(body.error || '弹幕发送失败，请重试')
  if (tone === 'blue' || tone === 'green' || tone === 'yellow' || tone === 'red') {
    mines.unshift({ name: selected?.name || 'SC', text, tier: tone })
    mineList.replaceChildren()
    mineEmpty.hidden = mines.length > 0
    for (const item of mines) {
      const card = document.createElement('article')
      card.className = 'mine-card'
      card.dataset.tier = item.tier
      const heading = document.createElement('p')
      heading.textContent = item.name
      const body = document.createElement('p')
      body.textContent = item.text
      card.append(heading, body)
      mineList.append(card)
    }
  }
  input.value = ''
  tierChosen = false
  selected = null
  send.textContent = '选档'
  sendPrice.hidden = true
  tierPicked.hidden = true
  delete chat.dataset.tier
  await paintRoleTestRoom()
}

send.addEventListener('click', (event) => {
  event.preventDefault()
  if (!tierChosen) {
    renderTiers()
    tierSheet.hidden = false
    return
  }
  const text = input.value.trim()
  if (!text) return
  if (!skipChargeConfirm && selected) {
    const copy = tierChoiceCopy({ tone: tierTone(selected.name), price: selected.exchangePrice })
    chargeTitle.textContent = copy.title
    chargeDetail.textContent = copy.detail
    chargeSkip.checked = false
    chargeConfirm.hidden = false
    return
  }
  postChat(text).catch((reason) => { error.textContent = reason instanceof Error ? reason.message : '弹幕发送失败，请重试' })
})
tierGrid.addEventListener('click', (event) => {
  const button = (event.target as HTMLElement).closest('button')
  const item = products.find((entry) => entry.itemId === button?.dataset.itemId)
  if (item) chooseTier(item)
})
document.querySelector('#rt-tier-close')!.addEventListener('click', () => { tierSheet.hidden = true })
document.querySelector('#rt-charge-cancel')!.addEventListener('click', () => { chargeConfirm.hidden = true })
document.querySelector('#rt-charge-ok')!.addEventListener('click', () => {
  if (chargeSkip.checked) skipChargeConfirm = true
  chargeConfirm.hidden = true
  const text = input.value.trim()
  if (text) postChat(text).catch((reason) => { error.textContent = reason instanceof Error ? reason.message : '弹幕发送失败，请重试' })
})
document.querySelector('#rt-sc')!.addEventListener('click', () => { scSheet.hidden = !scSheet.hidden })
document.querySelector('#rt-sc-close')!.addEventListener('click', () => { scSheet.hidden = true })
unmute.addEventListener('click', () => {
  video.muted = false
  video.play().then(() => { unmute.hidden = true }).catch(() => { unmute.hidden = false })
})
danmakuSc.addEventListener('click', () => {
  const open = track.hidden
  track.hidden = !open
  danmakuRow.classList.toggle('is-collapsed', !open)
  danmakuSc.textContent = open ? 'SC>' : '<SC'
})
```

点弹幕芯片时，把该条昵称和正文写入 `#rt-danmaku-detail-meta` 和 `#rt-danmaku-detail-text`，并显示 `#rt-danmaku-detail`。

`client/src/admin.ts`：

- 引入 `fitRolePhone`、`startRoleTestRoom`、`stopRoleTestRoom`
- 删除 `#role-test-tier`、`#role-test-chat`、`#role-test-video`、`#role-test-caption`、`#role-test-screen` 的旧逻辑
- `startRoleTest` 成功后调用 `startRoleTestRoom({ hostName: started.hostName || roleNameInput().value.trim() || '主播', aspectRatio: roleAspectInput().value, playbackUrl: started.playbackUrl })`
- `stopRoleTest` 成功后调用 `stopRoleTestRoom()`，再 `paintPhone()`
- 窗口尺寸变化时如果正在测试，调用 `fitRolePhone()`
- 打开角色编辑页时调用 `fitRolePhone()`
- 后台请求继续使用现有 `client()`，测试直播间直接 `fetch` 同源 `/api/admin/role-test`，与当前后台空口令一致

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test test/roleTestRoom.test.js test/watchMarkup.test.js`  
工作目录：`client`  
Expected: PASS

---

### Task 5: 全量回归和页面核对

**Files:**
- Test: `server/test/*.test.js`
- Test: `client/test/*.test.js`

- [ ] **Step 1: Run both suites**

Run: `npm test`  
工作目录：`server`  
Expected: 全部 PASS

Run: `node --test test/*.test.js`  
工作目录：`client`  
Expected: 全部 PASS

- [ ] **Step 2: 浏览器核对**

打开 `http://localhost:5173/admin` 和 `http://localhost:5173/watch`。

- 未开测时，角色编辑页左侧仍是封面。
- 若当前已有测试在播，左侧应是缩小后的观众页直播间：主播名、画面、字幕、礼物、充值、弹幕条、公屏、选档、发送都在，内部排列与观众页直播间一致。
- 点礼物只在左侧飘礼物并写公屏。点充值只出现「测试充值完成」。
- 观众页不出现这场测试的画面、弹幕或送礼。
- 不要为了核对去创建真实付费直播，也不要填写或读取完整密钥。
- 若测试 key 未保存、当前没有测试在播，不要新开 Guhwoo 会话；只核对未开测封面，以及样式里 `420px` 画布和缩放规则。

- [ ] **Step 3: 对照规格**

逐条确认：未开测封面、开测后观众页直播间、`420px` 后整体缩小、测试身份「测试」、礼物和充值可见且不扣 KK、不接正式流、停止后回到封面。
