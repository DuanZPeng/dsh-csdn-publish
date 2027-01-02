---
name: csdn-publish
description: CSDN 平台适配器——只负责"把一篇稿子变成 CSDN 上的一篇文章"：两段式发布/更新、封面（cover_images 数组）、上传图床、存草稿、定时发布、发布后校验。Use when 用户说 发到 CSDN、更新 CSDN 文章、给文章补/换封面、存成 CSDN 草稿、定时发布到 CSDN、核对线上是否真的发成功。不含写稿（article-writer），也不含多平台编排（article-publish）。
---

# csdn-publish

**定位：平台适配器。** 所有"CSDN 才有"的规则、接口、坑，都集中在这一个技能里；其它技能不碰这些细节。

| 谁 | 做什么 |
|---|---|
| `article-writer` | 产出文章包（正文 / 配图 / 封面 / meta） |
| `article-publish` | 分发编排：读 meta，决定发到哪些平台，逐个调用适配器 |
| **`csdn-publish`** | **CSDN 这一个平台的全部实现** |

## 一、前置

1. **Cookie**：`~/.dsh/csdn-cookie.txt`，一行，必须含 `UserToken`、`UserName`。取法：浏览器打开 `editor.csdn.net` → Network → 复制整行 `Cookie:`。**不要进仓库。**
2. **Node ≥ 18**（脚本零依赖）。
3. **ego-browser 已登录 CSDN**：只在"传图到 CSDN 图床 / 走编辑器对话框设封面"时需要。

## 二、输入：meta.json

```json
{
  "markdown": "正文.md",
  "title": "线上标题（5~100 字）",
  "tags": ["MySQL", "数据库", "索引优化"],
  "column": "数据库",
  "publish": true,
  "articleId": "173152049",
  "coverUrl": "https://i-blog.csdnimg.cn/direct/<hash>.png",
  "coverArray": true
}
```

| 字段 | 含义 | 必填 |
|---|---|---|
| `markdown` | 正文文件；相对路径按 meta 所在目录解析 | ✅ |
| `title` | CSDN 线上标题，不是正文里的 `# 一级标题` | ✅ |
| `tags` / `column` | 标签；专栏名（不存在自动建）——**按当前文章的真实领域填**（前端 / 后端 / 数据库 / 运维 / 云计算 / 网络安全 / 移动开发 / 芯片 / 机器人 / AI / 职场 / 开源等） | 可选 |
| `publish` | `true` 发布；`false`/省略 = 只存草稿 | 可选 |
| `articleId` | 填了 = 更新这篇；不填 = 新建 | 可选 |
| `coverUrl` | 已传到图床的封面地址 | 可选 |
| `coverArray` | 必须 `true`，`cover_images` 才用数组形式 | 可选 |
| `creationStatement` | 创作声明，见下节；**默认 `ai`** | 可选 |

**主题不设限。** `api-publish.mjs` 不判断、也不限制文章主题——`categories` 取 `meta.column`、`tags` 取 `meta.tags`。上面的 JSON 只是格式示例（随手用了数据库主题），不要每篇都填「人工智能」；`column`、`tags` 要跟当前选题走。选题用 `topic-formula`（含热榜雷达）。

### 创作声明（`creation_statement`）——AI 参与写作必须设
`saveArticle` 的字段名是 **`creation_statement`**，整数：

| 值 | 含义 | 对应 meta |
|---|---|---|
| 0 | 无声明（CSDN 默认） | `none` |
| 1 | **部分内容由 AI 辅助生成** | `ai`（脚本默认） |
| 2 | 内容来源于网络，整合再创作 | `web` |
| 3 | 个人看法，仅供参考 | `opinion` |

要点：

- **不写这个字段就等于"无声明"**。发布弹窗界面上那行"部分内容由AI辅助生成"只是默认展示值，不点不选不会落库。
- 我们的文章都由 AI 参与写作，`scripts/api-publish.mjs` 已**默认发 `creation_statement: 1`**；要改就在 meta 里写 `"creationStatement": "none" | "web" | "opinion"` 或直接写数字。
- 该声明**不在文章页公开显示**（页面源码与渲染后都查不到），属于元数据；想核对只能看创作中心编辑页的「创作声明」下拉。

## 三、发布

```powershell
$env:CSDN_META = "D:\我的文章\2026-12-27-示例\meta.json"
node "$env:USERPROFILE\.dsh\skills\csdn-publish\scripts\api-publish.mjs"
# 只校验不写数据：$env:CSDN_DRY = "1"
```

输出 `{ok, id, url, phase}`。

## 四、封面

- 封面图**必须先在图床上**：ego-browser 打开任意 CSDN 编辑器，`setInputFiles` 到 `input.cfw-file-input`，取回 `i-blog.csdnimg.cn/direct/…` 地址。
- 发布时用 `cover_images`（**数组** + `cover_type: 1`）带上；**传 JSON 字符串 CSDN 会忽略**。
- 任何一次 `saveArticle` 都会覆盖封面状态 → 顺序必须是"先正文，最后一次落库带封面"，之后不要再重跑正文发布。
- 判断线上有没有封面：文章页 `og:image` 是否等于那个 `direct` 地址；默认的 `img-bss` 图 = 没封面。

### 四之一、Linux / 140 服务器：图片上传脚本

140 **没有**独立 `ego-browser` 命令，也没有 `ego-browser` 技能文档（`command -v ego-browser` 为空；`/root/.dsh/skills/` 下只有 `ego-browser-tips`）。但不用装，也不用放弃：

- `headless` profile 自带 `dsh-ego-browser` 运行时（`/root/.dsh/profiles/headless/node_modules/dsh-ego-browser/runtime/ego-linux`）和 `bin/ego-chrome-wrapper.sh`；
- 系统有 `/usr/bin/chromium`（150）；
- `~/.dsh/csdn-cookie.txt` 里有可用的 CSDN cookie（含 UserToken）。

直接跑本技能的上传脚本：

```bash
node /root/.dsh/skills/csdn-publish/scripts/upload-images-linux.mjs "/root/创作中心/xxx/配图/图1.png" ["/path/图2.png" ...]
```

输出 JSON：`{ "路径": { "ok": true, "url": "https://i-blog.csdnimg.cn/direct/xxxx.png" } }`（全部成功退出码 0，否则 1）。拿到 `url` 后填进 `正文.md` 的图片地址，或写进 `meta.json` 的 `coverUrl`（配 `coverArray: true`）。

脚本做的事：拉起 headless Chromium（自动用插件 wrapper 加 `--no-sandbox`）→ 把 `~/.dsh/csdn-cookie.txt` 的 cookie 用 CDP 注入 `.csdn.net` → 打开 `editor.csdn.net/md` → 对 `input.cfw-file-input` 调 `DOM.setFileInputFiles` → 前后对比 `img.src` 取新增地址。每 3 张自动换一个新的编辑器标签页；用完默认关闭 Chromium（要保留就加 `--keep-browser`）。

注意事项：

- 140 上**没有** `ego-browser nodejs -e`（那是 Windows 上 ego lite 的命令）；不要照抄 Windows 写法。
- DSH 网页端用的 `web` profile 没装 `dsh-ego-browser`，所以 140 网页端里 `ego_*` 工具是缺的；上传图片直接用上面的脚本。
- 若自己调自带 runtime 调试：需要 `EGO_LINUX_HEADLESS=1`、`EGO_LINUX_CHROME=.../bin/ego-chrome-wrapper.sh`、`EGO_LINUX_CHROME_BIN=/usr/bin/chromium`、`EGO_LINUX_EXTRA_ARGS="--no-sandbox --disable-dev-shm-usage"`；脚本从 stdin 读，开口先 `cdp("Target.createTarget", {url})` 再 `page`（`page` 是运行时预置的 facade，没有 `setInputFiles`，上传用 `DOM.setFileInputFiles`）。

## 五、限额、草稿、定时

- **日限额 3 篇**：API 的 `status=0/1` 在限额满时都会被拒（`400300001 / 400300011 / 400300013`，文案都是"今天发表文章数量已达到限制的3篇"）。
- **但 UI 的「保存草稿」不受限**：编辑器底部/发布弹窗点「保存草稿」能成功，地址栏变成 `editor.csdn.net/md?articleId=<id>`。拿到 id 后把 `meta.json` 的 `articleId` 填上，次日用本技能更新+发布即可，不会重复新建。
- **草稿可以带封面，但必须走发布弹窗**：编辑器底栏的「保存草稿」不含封面；**发布弹窗里的「保存为草稿」会把标签 + 封面一起落库**（实测：19:59 上传封面 → 20:37 点「保存为草稿」→ 草稿箱状态=草稿、更新时间 20:37，封面在）。

### 五之一、UI 全流程（已跑通，ego lite）

前提：用 **ego lite**（Windows 上 PATH 里的 `ego-browser.exe`，命令 `ego-browser nodejs`）。**Windows 上不要用 DSH 的 `ego_*` 工具**——它跑插件自带的 `runtime/ego-linux`，会拉起一个独立 Chrome（`%LOCALAPPDATA%\ego-lite-linux\profile`），没有你的 CSDN 登录态。**Linux / 140 的做法见「四之一」**：用自带 runtime + cookie 注入的上传脚本。

1. 打开草稿：`page.goto("https://editor.csdn.net/md?articleId=<id>")`
2. 打开发布弹窗：点可见的「发布文章」（`getBoundingClientRect().width > 0`）
3. **加标签（必填；不加则「定时发布」点了完全没反应，只会闪一个错误图标）**
   - 点「添加文章标签」→ 出现 `input[placeholder*="Enter键入可添加自定义标签"]`
   - **先用鼠标点输入框**（不点焦点不进去，`keyboard.type` 会打到别处）→ `keyboard.type("人工智能")` → `keyboard.press("Enter")`
   - 校验：弹窗文本里出现该标签；「还可添加 N 个标签」递减
   - 设完**关掉标签浮层**：点浮层右上角 `×`（`.el-dialog__headerbtn`）。不要靠再点「添加文章标签」——那是 toggle，会把已经关掉的又打开
4. **设封面（在弹窗最上方）**
   - `page.setInputFiles(".modal__publish-article input.el-upload__input", "…/封面.png")`（accept=`.png,.jpg,.jpeg,.gif`）
   - 出现预览后点「**确认上传**」
   - 校验：弹窗内多出一个 `https://i-blog.csdnimg.cn/direct/<新hash>.png`；封面区文本由「从本地上传」变为只剩「添加封面」
5. **保存为草稿**：点弹窗底部「保存为草稿」→ 标签 + 封面一起落库
6. **定时发布**
   - 点底部可见的「定时发布」。弹窗里有**两个同名按钮**，另一个（`btn-b-red`）宽高是 0，必须选 `width > 0` 的那个
   - 弹出 `.publish-timer-dialog`，里面只有两个输入框：`选择日期`、`选择时间`
   - 分别点进去 → `keyboard.type("2026-12-28")` / `type("00:30")` → 各按一次 `Enter`
   - 校验：弹窗出现「本文将于北京时间 2026-12-28 00:30 发布」
   - 点该弹窗里的「定时发布」提交

**时间窗**：CSDN 只接受「当前时间 +4 小时 ~ +7 天」。

### 五之二、限额满时的弹窗

- 「定时发布」「发布文章」被日限额拦住时，会弹 `.el-message-box`：**「提示 当前已达发文上限，可开通会员提升额度」**
- 关闭方式：点**右上角的 ×**（`.el-message-box__headerbtn`），不是底部按钮
- **此弹窗出现就表示提交没成功**：千万别因为弹窗底栏变成「修改定时发布」就以为成了（那只是 UI 状态）。必须去 `https://mp.csdn.net/mp_blog/manage/article` → **草稿箱**核对状态与更新时间——真成了会显示「定时发布」，没成仍是「草稿」
- 当天限额满又要次日发：把 `articleId` / `coverUrl` / `coverArray:true` 写进 meta，交给常开机器 cron 次日 0 点后跑 `scripts/api-publish.mjs`（走"更新该 id"），成功后自删 cron

## 六、校验（别省）

```powershell
$ck = Get-Content "$env:USERPROFILE\.dsh\csdn-cookie.txt" -Raw
$r = curl.exe -sSL -A "Mozilla/5.0" -H "Cookie: $ck" "https://blog.csdn.net/<用户名>/article/details/<id>"
# 正文：<pre 数量 = 代码块数；``` 计数 = 0
# 封面：og:image = i-blog.csdnimg.cn/direct/…
```

带 Cookie 才不被 WAF 拦成 `521`。发布成功后把返回的 `id` 回填到 `meta.json`。

## 七、CSDN 专属的坑（只在这里维护）

- `status=1` + 空 `id` 是**空操作**：回 `{"code":200,"data":"成功"}` 但库里什么都没有 → 必须两段式。
- `content` 必须是渲染后的 HTML，`markdowncontent` 才是 Markdown 原文。
- 正文图片必须是**绝对地址**（相对路径线上是坏图）。
- 一个编辑器实例**最多连传 3 张图**，第 4 张起静默失败。
- 上传后取地址要靠 diff（前后 `img.src` 对比），不能取最后一张。

## 八、脚本

| 文件 | 用途 |
|---|---|
| `scripts/api-publish.mjs` | 两段式发布/更新（meta 驱动，支持 dry-run） |
| `scripts/cover-publish.mjs` | 备选：ego 走编辑器对话框设封面 |
| `scripts/upload-images-linux.mjs` | Linux / 140：自带 runtime + cookie 注入上传图床（见四之一） |

## 九、参与创作话题（activity_id）

**话题只在「从活动入口发布」时才挂得上，接口发布拿不走。**实测：先用 `editor.csdn.net/md?activity_id=<id>` 建稿、再用 `api-publish` 发布，话题页里查不到这篇文章；已发布的文章也补挂不了。

正确入口是活动页卡片上的「发布文章」链接：

```
https://mp.csdn.net/edit?activity_id=<id>
```

它打开的是**创作中心富文本编辑器**（不是 md 编辑器），右侧设置面板里「参与活动 / 话题」已自动选中该话题。

### 9.1 在这套富文本编辑器里发文（ego lite 实操）

| 步骤 | 做法 |
|---|---|
| 正文 | 编辑器是 **CKEditor 的 iframe**（`iframe.cke_wysiwyg_frame` → `.cke_editable`）。用它的 API：`window.CKEDITOR.instances.editor.setData(html)`；没有 CKEDITOR 时再退回写 iframe 的 `innerHTML` |
| Markdown→HTML | 编辑器不收 Markdown 文本。本地先转换（标题 → `<h2>/<h3>`、图片 → `<img src="CDN">`、表格 → `<table>`），再 setData |
| 标题 | `textarea[placeholder*="请输入文章标题"]`，用原生 setter + `input` 事件；**必须在灌正文之后再设**，否则会被覆盖 |
| 标签 | 点「添加文章标签」→ 点输入框 → `keyboard.type` → `Enter`；有话题时平台会自动带 2~3 个推荐标签 |
| 封面 | `setInputFiles('input.el_mcm-upload__input', 封面.png)` → 预览出现后点「确认上传」 |
| 创作声明 | 点 `.el_mcm-form-item__content`（当前显示「无声明」）→ 选「部分内容由AI辅助生成」 |
| 摘要 | `textarea[placeholder*="摘要："]`，建议填，不填会被截正文前 256 字 |
| 发布 | 底部「发布博客」按钮 |

**两个 ego 侧的坑**：

- `page.evaluate(fn, arg1, arg2)` **只透传第一个参数**，多参数要包成一个对象，否则第二个是 `undefined`（标题就会变成字符串 "undefined"）。
- 设置面板在页面下方很远（`y≈5600`），点击前先 `window.scrollTo(0, 5000)`，再取 rect；否则坐标落在窗口外，点了没反应。

### 9.2 「当前已达发文上限」

点「发布博客」若弹 `.el-message-box`「提示 当前已达发文上限，可开通会员提升额度」，说明当天额度/短时限流拦住了：点弹窗**右上角 ×** 关闭，**不要**点「开通会员」。此状态下草稿会自动保存（页面底部显示「草稿已保存 HH:MM」），话题、标签、封面、声明、摘要全部保留，等额度恢复后再点一次「发布博客」即可。

留意：话题草稿一旦发布过别的版本会重复，发布前先去创作中心确认草稿箱里没有同名稿。
