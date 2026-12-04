# 发送二次确认 · Send guard

[![License: MIT](https://img.shields.io/badge/license-MIT-6f5be8.svg)](LICENSE)
[![DSH 0.2.x](https://img.shields.io/badge/DeepSeek%20Harness-0.2.x-4d6bfe.svg)](https://github.com/deepseek-ai/deepseek-harness)

给 DeepSeek Harness（DSH）的输入框加一道「回车二次确认」：**第一次按 Enter 只上膛，第二次才真正发送。**

写长 prompt、贴完代码顺手敲回车、中文输入法选词时按到了回车——DSH 默认会立刻把没写完的内容发出去，而且没有撤回。DSH 唯一的 composer 设置（「Enter 行为」）只决定 Agent 忙碌时 Enter 是排队还是插话，**和误发无关**。

```bash
dsh plugin --profile desktop add dsh-send-guard
```

（桌面版最省事：**插件 → 添加插件 → 粘贴 `dsh-send-guard`**。国内网络在弹窗右上角把安装源切成「中国大陆镜像源」会快很多。）

![示意图：第一次 Enter 只弹出确认条，第二次 Enter 才发送](docs/how-it-works.zh.svg)

## 为什么需要

- DSH 的 composer 语义是硬编码的：普通 `Enter` 发送、`Shift+Enter` 换行，两条快捷键通过 `ctx.shortcuts.registerFixed()` 注册，在设置里是只读的，也没有对应配置项（社区已有人提过：[Discussion #13160](https://github.com/deepseek-ai/deepseek-harness/discussions/13160)）。
- 官方 handbook 甚至专门记录了「输入法候选还没选完，Enter 就把半截内容发出去」这个坑（[web-ime-composition.md](https://github.com/sandbaseai/deepseek-harness-handbook/blob/main/docs/en/troubleshooting/web-ime-composition.md)）。
- 已经发出去的消息只能靠模型自己发现「这条好像没写完」，代价是一次请求、一轮上下文。

所以这个插件只做一件事：**在真的发送之前，给你一次反悔的机会。**

## 行为

| 操作 | 结果 |
|---|---|
| 有草稿时按 `Enter` | **不发送，也不插入换行**。输入框旁边出现确认条，约 4 秒后自动收起。 |
| 确认条还在时再按 `Enter`（间隔 ≥ 0.3 秒） | 通过输入框自己的「发送」按钮发出，排队 / 插话等语义完全沿用 DSH 原生逻辑。 |
| 点确认条上的「发送」 | 同上。 |
| `Esc`、继续打字、点「取消」、等 4 秒 | 只收起确认条，草稿一字不少。 |
| `Shift+Enter` | 照旧换行。 |
| `Ctrl+Enter` / `Cmd+Enter` | 照旧直接发送（熟练后可绕过确认）。 |
| `/` 或 `@` 菜单打开时按 `Enter` | 照旧选中高亮项，不会被拦截。 |
| 空草稿按 `Enter` | 什么都不发生，和原来一样。 |
| 输入法组词中按 `Enter` | 交给输入法，插件不插手。 |
| 按住 `Enter` 不放 | 只会重复「上膛」，不会自己确认。 |

## 安装

插件是纯 Web 客户端包，不跑安装脚本、不联网、不读会话内容。

### 方式一：装包名（推荐）

打开 DSH → 左侧 **插件** → 右上 **添加插件** → 粘贴包名：

```
dsh-send-guard
```

→ 检查通过后点安装。国内网络建议在弹窗右上角把安装源切成 **中国大陆镜像源**（走 `registry.npmmirror.com`），比直连快很多。

### 方式二：命令行

```bash
dsh plugin --profile <profile> add dsh-send-guard
```

把 `<profile>` 换成你的 profile 名（桌面版一般是 `desktop`）。

### 方式三：备用装法（不依赖 npm）

- **本地目录**：下载本仓库（Code → Download ZIP）解压，然后 **插件 → 添加插件 → 粘贴** `link:D:\你的路径\send-guard`（指向含 `package.json` 的那一层）。
- **GitHub Release 的 tgz**（GitHub 可达时）：`https://github.com/4lanTsui/dsh-send-guard/releases/download/v1.1.0/dsh-send-guard-1.1.0.tgz`
- **直接从 GitHub 装**（本机需装有 `git`）：**插件 → 添加插件 → 粘贴** `github:4lanTsui/dsh-send-guard`。

装好后列表里会出现 **发送二次确认** 并自动启用；如果当前窗口没反应，按 `Ctrl+R` 刷新一次。

> DSH 桌面版和浏览器版用的是同一套 Web UI，装好后两边都生效。


## 验证是否生效

在输入框里打几个字，按一次 `Enter`：

- 看到确认条 → 生效了。
- 直接发出去了 → 大概率是没刷新，按 `Ctrl+R` 再试。
- 按了没反应、也没有确认条 → 请检查下面的「兜底」一节的诊断输出。

## 配置

只有两个常量，在 `client.js` 文件顶部的常量区：

| 常量 | 默认 | 含义 |
|---|---|---|
| `CONFIRM_WINDOW_MS` | `4000` | 确认条停留多久（毫秒），超过就自动取消。想更从容可以改成 `8000`。 |
| `CONFIRM_MIN_DELAY_MS` | `300` | 第二次 Enter 必须晚于这个间隔，用来过滤手抖连击。 |

改完保存，刷新页面即可生效。

## 兜底：DSH 改版也不会卡住输入

DSH 没有公开的「发送这条草稿」API，所以插件驱动的是 DSH 实际渲染出来的东西：编辑器锚点 `[data-composer-input]`、卡片锚点 `[data-composer-card]`，以及「发送」按钮在当前语言下的无障碍标签。

锚点有可能在未来版本改名。因此插件**在拦截之前**先解析一次：

1. 找到 composer 卡片和它的提交控件；
2. 找不到、或控件是 disabled → **完全不拦**：不调用 `preventDefault`，`Enter` 保持原生行为，输入框照常可用；
3. 第一次降级会在控制台用 `console.warn` 报一次具体原因；
4. 恢复后自动重新接管。

随时可以在页面控制台自检（F12 → Console）：

```js
__DSH_SEND_GUARD__.state()
// {
//   version: '1.1.0',
//   armed: false,               // 是否已有一次「上膛」
//   degraded: null,             // 非 null = 已降级，Enter 是原生行为
//   composerFound: true,
//   submitControlFound: true,
//   submitReason: null
// }
```

`degraded` 不为空时，说明插件已经退出、`Enter` 回到原生发送——这时应该更新插件，而不是将就着用。

## 常见问题

**第一次 Enter 之后，草稿里会不会多一个空行？**
不会。插件拦截后既不发消息，也不插入任何字符，草稿原样保留。

**会不会把「停止」按成「发送」？**
不会。插件按当前语言下的发送文案（发送 / 排队发送 / 插话发送 / 继续）精确匹配，`停止`、`发送中` 被显式排除；匹配不到就直接放弃拦截。

**支持中文输入法吗？**
支持。组词过程中的 Enter（`isComposing` 或 `keyCode 229`）完全交给输入法；`Shift+Enter` 不受影响。

**为什么确认条有时候在输入框下面、有时候在上面？**
按可用空间自动选边：下面放得下就放下面，贴着窗口底部时改放到上面。

**和别的「改 Enter 行为」插件能一起用吗？**
不建议同时装多个。它们都监听 `keydown` 抢同一个手势，谁先生效取决于加载顺序，容易出现「按两次才发」或「完全拦不住」。

**禁用或卸载后怎么恢复？**
立刻恢复原生「Enter 发送」，不需要重启。

**发出去的内容和草稿不一样？**
插件不修改内容，只是帮你点了一下输入框自带的「发送」按钮，发送前的处理（引用、附件、命令）全部由 DSH 自己完成。

**为什么提示需要刷新页面？**
DSH 的客户端模块在页面加载时装配。装入新插件或替换 `client.js` 后，已经打开的窗口还跑着旧代码，刷新才会加载新版本。

## 兼容性

- 针对 DSH `0.2.2-rc.5` 编写、实测。
- 只使用 DSH 为插件文档化的客户端接缝：`ctx.slots`（渲染确认条）、`ctx.locale`（中英文案）、以及由插件 effect 拥有并负责清理的捕获阶段 `keydown` 监听。
- 没有 Host 侧逻辑、没有网络请求、没有遥测、没有安装脚本。

## 开发

`client.js` 是 DSH 客户端模块格式（`window.__ModuleLoader__.load`）的纯浏览器代码，**没有构建步骤**：

```powershell
node --check client.js
```

## 目录结构

```
client.js                 # 全部逻辑：Enter 拦截、发送解析、确认条渲染
index.js                  # Host 半边（空实现，仅满足 bundle 结构）
cordis.patch.yml          # bundle 插桩：把插件挂进当前 profile
package.json              # npm 包名、版本、files 白名单
locale/{en,zh}.json       # 插件页显示的标题与说明
docs/preview.svg          # DSH 插件详情页的配图（按规范无文字）
docs/how-it-works.zh.svg  # 本 README 的示意图
icon.svg                  # 插件图标
LICENSE                   # MIT
```

## English

**Send guard** adds a confirmation step to the DSH composer: the first `Enter` only arms it, the second one sends.

DSH sends on a plain `Enter` and has no confirmation step. Its only composer setting ("Enter behavior") decides whether `Enter` **queues** or **steers** while the agent is busy — it does nothing about accidental sends.

- First `Enter` on a non-empty draft: nothing is sent and no line break is inserted. A confirmation card appears for about four seconds.
- Second `Enter` (after ~0.3 s), or **Send**: sends through the composer's own submit control, so queue/steer delivery and every validation stay the composer's.
- `Esc`, typing, **Cancel**, or the timeout: drop the confirmation, keep the draft.
- `Shift+Enter` keeps its newline, `Ctrl/Cmd+Enter` still sends immediately, an open `/` or `@` menu still picks its row, and an IME composition is never interrupted.

**Install** — pick one:

```bash
# 1. one line, from npm
dsh plugin --profile <profile> add dsh-send-guard
```

```text
2. Plugins → Add plugin → paste:  dsh-send-guard
   (pick the China mainland mirror as the source when GitHub/npm is slow)
3. local checkout:                link:D:\path\to\send-guard
4. GitHub release tarball:        .../releases/download/v1.1.0/dsh-send-guard-1.1.0.tgz
5. straight from GitHub (git):     github:4lanTsui/dsh-send-guard
```

Reload the window (`Ctrl+R`) if the plugin does not appear.

Published as [`dsh-send-guard` on npm](https://www.npmjs.com/package/dsh-send-guard).

**Fail-safe:** the guard resolves the composer's submit control before blocking anything. If the anchors or the button are missing or disabled, it stands down and `Enter` stays native; the first stand-down is logged once. Check the live state with `__DSH_SEND_GUARD__.state()` in the page console.

**Compatibility:** DSH `0.2.2-rc.5`, client-side only, no network access, no telemetry.

## License

[MIT](LICENSE)
