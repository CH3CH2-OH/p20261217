# 观众页弹幕时长按分钟显示 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 观众页选档卡片把弹幕时长从秒改成分钟显示，后台仍按秒保存。

**Architecture:** 在 `danmakuOrder.js` 增加纯函数 `tierDurationCopy`，把秒数格式化成观众页分钟文案。`watch.ts` 渲染选档卡片时调用它。角色试播页继续显示秒。停留时长、倒计时和扣费仍使用秒。

**Tech Stack:** 现有 `node:test`、观众页 TypeScript、`danmakuOrder.js`。

## Global Constraints

- 后台继续用秒保存时长，范围仍是 0 到 86400。
- 观众页把秒数除以 60 后显示为分钟。
- 整分钟不带小数。`180` 秒显示为 `3 分钟`，`300` 秒显示为 `5 分钟`，`0` 秒显示为 `0 分钟`。
- 不能整除时四舍五入到一位小数。`30` 秒显示为 `0.5 分钟`，`500` 秒显示为 `8.3 分钟`。若四舍五入后是整数，仍按整分钟显示。
- 缺失或非整数秒数按 `0 分钟` 显示。
- 管理后台道具时长的填写单位不改。
- 角色试播页的时长文案不改。
- 弹幕倒计时、停留时长、扣费和退回逻辑不改。
- 未经用户明确要求，不创建 git commit。

---

## File structure

- `client/src/danmakuOrder.js`：新增 `tierDurationCopy(seconds)`，只负责观众页分钟文案。
- `client/test/danmakuOrder.test.js`：覆盖 `0`、`30`、`180`、`300`、`500` 和缺失秒数。
- `client/src/watch.ts`：选档卡片改用 `tierDurationCopy`。
- `client/test/watchMarkup.test.js`：确认观众页调用分钟文案，角色试播页仍显示秒。

### Task 1: 分钟文案函数

**Files:**
- Modify: `client/src/danmakuOrder.js`
- Test: `client/test/danmakuOrder.test.js`

**Interfaces:**
- Consumes: 无
- Produces: `tierDurationCopy(seconds)` → `string`，例如 `0 分钟`、`0.5 分钟`、`3 分钟`、`8.3 分钟`

- [ ] **Step 1: Write the failing test**

在 `client/test/danmakuOrder.test.js` 的 import 中加入 `tierDurationCopy`：

```javascript
import { danmakuDetailBox, danmakuDetailCopy, danmakuEntry, danmakuFlyPoint, danmakuPrice, danmakuProgress, danmakuRemain, danmakuSlot, mineCardCopy, mineStillVisible, tierChoiceCopy, tierDurationCopy } from '../src/danmakuOrder.js'
```

在文件末尾追加：

```javascript
test('viewer tier duration is shown in minutes', () => {
  assert.equal(tierDurationCopy(0), '0 分钟')
  assert.equal(tierDurationCopy(30), '0.5 分钟')
  assert.equal(tierDurationCopy(180), '3 分钟')
  assert.equal(tierDurationCopy(300), '5 分钟')
  assert.equal(tierDurationCopy(500), '8.3 分钟')
  assert.equal(tierDurationCopy(undefined), '0 分钟')
  assert.equal(tierDurationCopy(1.5), '0 分钟')
})
```

- [ ] **Step 2: Run test to verify it fails**

Run from `D:\workspace\project\p20261217`:

```powershell
node --test client/test/danmakuOrder.test.js
```

Expected: FAIL because `tierDurationCopy` is not exported.

- [ ] **Step 3: Write minimal implementation**

在 `client/src/danmakuOrder.js` 的 `tierChoiceCopy` 后面追加：

```javascript
export function tierDurationCopy(seconds) {
  if (!Number.isInteger(seconds) || seconds < 0) return '0 分钟'
  const minutes = Math.round((seconds / 60) * 10) / 10
  const text = Number.isInteger(minutes) ? String(minutes) : minutes.toFixed(1)
  return `${text} 分钟`
}
```

- [ ] **Step 4: Run test to verify it passes**

Run from `D:\workspace\project\p20261217`:

```powershell
node --test client/test/danmakuOrder.test.js
```

Expected: PASS

### Task 2: 观众页选档卡片改用分钟

**Files:**
- Modify: `client/src/watch.ts:2`
- Modify: `client/src/watch.ts:335-337`
- Test: `client/test/watchMarkup.test.js`
- Keep unchanged: `client/src/roleTestRoom.ts`

**Interfaces:**
- Consumes: `tierDurationCopy(seconds)` from Task 1
- Produces: 观众页 `.tier-meta` 文案为分钟；角色试播页仍为 `` `${seconds} 秒` ``

- [ ] **Step 1: Write the failing test**

在 `client/test/watchMarkup.test.js` 末尾追加：

```javascript
test('watch tier cards show danmaku duration in minutes', () => {
  const watch = fs.readFileSync(new URL('../src/watch.ts', import.meta.url), 'utf8')
  const roleTest = fs.readFileSync(new URL('../src/roleTestRoom.ts', import.meta.url), 'utf8')
  assert.match(watch, /tierDurationCopy/)
  assert.match(watch, /duration\.textContent = tierDurationCopy\(item\.seconds\)/)
  assert.equal(watch.includes('} 秒`'), false)
  assert.match(roleTest, /\$\{Number\.isInteger\(item\.seconds\) \? item\.seconds : 0\} 秒/)
})
```

- [ ] **Step 2: Run test to verify it fails**

Run from `D:\workspace\project\p20261217`:

```powershell
node --test client/test/watchMarkup.test.js
```

Expected: FAIL because `watch.ts` still writes `` `${...} 秒` ``.

- [ ] **Step 3: Write minimal implementation**

把 `client/src/watch.ts` 第 2 行改成：

```typescript
import { danmakuDetailBox, danmakuDetailCopy, danmakuEntry, danmakuFlyPoint, danmakuPrice, danmakuProgress, danmakuRemain, mineCardCopy, mineStillVisible, tierChoiceCopy, tierDurationCopy } from './danmakuOrder.js'
```

把 `renderTiers` 里的时长赋值改成：

```typescript
    duration.className = 'tier-meta'
    duration.textContent = tierDurationCopy(item.seconds)
```

不要改 `client/src/roleTestRoom.ts`。

- [ ] **Step 4: Run the related tests**

Run from `D:\workspace\project\p20261217`:

```powershell
node --test client/test/danmakuOrder.test.js client/test/watchMarkup.test.js client/test/roleTestRoom.test.js
```

Expected: PASS

- [ ] **Step 5: Run the full suite**

Run from `D:\workspace\project\p20261217`:

```powershell
node --test server/test/*.test.js client/test/*.test.js
```

Expected: all tests PASS

- [ ] **Step 6: Check the watch page**

打开 `http://localhost:5173/watch`，进入选档。确认卡片时长为 `0 分钟`、`0.5 分钟`、`3 分钟`、`5 分钟`、`8.3 分钟`，不再出现 `30 秒`、`180 秒`、`500 秒`。价格和档位名称保持原样。
