# Send guard for DeepSeek Harness

Stops a stray `Enter` from sending a half-written prompt. The first `Enter` only
arms the composer; a second one sends. DeepSeek Harness (DSH) sends on a plain
`Enter` and has no confirmation step — its only composer setting ("Enter
behavior") decides whether `Enter` **queues** or **steers** while the agent is
busy, which does nothing about accidental sends.

![The confirmation card beside the composer](docs/preview.svg)

## Behavior

| Gesture | Result |
|---|---|
| `Enter` on a non-empty draft | Nothing is sent and no line break is inserted. A confirmation card appears beside the composer for about four seconds. |
| `Enter` again (after ~0.3 s), or **Send** | Sends the draft through the composer's own submit control, so the delivery mode (queue / steer) and every validation stay the composer's own. |
| `Esc`, typing, or **Cancel** | Drops the confirmation and keeps the draft editable. |
| `Shift+Enter` | Inserts a newline, unchanged. |
| `Ctrl+Enter` / `Cmd+Enter` | Sends immediately, unchanged. |
| `Enter` with an open `/` or `@` menu | Picks the highlighted row, unchanged. |
| `Enter` on an empty draft | Does nothing, as before. |

While an input method is composing, `Enter` is left to the IME. Holding `Enter`
down never confirms on its own, and a second `Enter` inside 0.3 s is treated as
a key bounce rather than a confirmation.

## Install

DSH loads plugins from a directory:

1. Download this repository (Code → Download ZIP, or clone it).
2. Unpack it, then in DSH open **Plugins** → **Add plugin** and choose the
   unpacked directory (the one holding `package.json`).
3. The bundle appears as **Send confirmation** and is enabled immediately. If the
   running window does not pick it up, reload it with `Ctrl+R`.

The plugin is a Web client bundle only — no Host service, no network access, no
telemetry, no script at install time.

## Fail-safe

DSH's composer exposes no public "send this draft" API, so the plugin drives what
the composer renders: the editor anchor `[data-composer-input]`, the card anchor
`[data-composer-card]`, and the submit control's current localized label.

A future DSH release may rename them. The plugin therefore resolves every `Enter`
**before** it blocks anything:

1. Find the composer card and its submit control.
2. If either is missing, or the control is disabled, the plugin stands down:
   `preventDefault` is never called, `Enter` keeps its native behavior, and the
   composer still works exactly as before.
3. The first stand-down is reported once on the console, with the exact reason.

Inspect the live state from the page console:

```js
__DSH_SEND_GUARD__.state()
// { version: '1.1.0', armed: false, degraded: null,
//   composerFound: true, submitControlFound: true, submitReason: null }
```

A non-null `degraded` means the guard has stood down and `Enter` is native again —
update the plugin instead of living with a silent input problem.

## Compatibility

- Written against DSH `0.2.2-rc.5`.
- Uses only the client seams DSH documents for plugins: `ctx.slots`, `ctx.locale`
  and a capture-phase `keydown` listener that is owned by the plugin's effect.
- The confirmation window (4 s) and the minimum second-press delay (0.3 s) are
  constants at the top of `client.js`.

## Development

`client.js` is a plain browser module in the DSH client-module format
(`window.__ModuleLoader__.load`), so there is no build step:

```powershell
# syntax check without a bundler
node --check client.js
```

## 中文说明

DSH 的输入框默认「Enter 发送、Shift+Enter 换行」，写长 prompt 或输入法选词时误按
Enter 就会把没写完的内容发出去。这个插件让第一次 Enter 只「上膛」，第二次 Enter
才真正发送。

- 第一次按 Enter：不发送、也不插入换行，输入框旁边出现确认条（约 4 秒）。
- 确认条还在时再按 Enter（或点「发送」）：通过输入框自己的发送按钮发出，
  排队/插话等语义完全沿用 DSH 原生行为。
- Esc、继续打字、点「取消」：只收起确认条，草稿原样保留。
- Shift+Enter 仍换行，Ctrl+Enter 仍直发，`/` 或 `@` 菜单打开时 Enter 仍用于选菜单项。
- 输入法组词中的 Enter、按住不放的回车都不会误触发。

**安装**：下载仓库 → DSH 打开「插件」→「添加插件」→ 选择解压出来的目录
（含 `package.json` 的那一层）→ 出现「发送二次确认」并自动启用。若当前窗口没生效，
按 `Ctrl+R` 刷新。

**兜底**：插件在拦截之前会先确认能驱动当前输入框的「发送」控件；一旦 DSH 改版导致
锚点失效，它会直接放弃拦截、把 Enter 还给原生行为，只在控制台提示一次原因，
不会出现「Enter 没反应」的情况。

MIT licensed.
