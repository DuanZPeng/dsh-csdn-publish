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
  "tags": ["人工智能", "AI编程"],
  "column": "人工智能",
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
| `tags` / `column` | 标签；专栏名（不存在自动建） | 可选 |
| `publish` | `true` 发布；`false`/省略 = 只存草稿 | 可选 |
| `articleId` | 填了 = 更新这篇；不填 = 新建 | 可选 |
| `coverUrl` | 已传到图床的封面地址 | 可选 |
| `coverArray` | 必须 `true`，`cover_images` 才用数组形式 | 可选 |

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

## 五、限额、草稿、定时

- **日限额 3 篇**：API 的 `status=0/1` 在限额满时都会被拒（`400300001 / 400300011 / 400300013`，文案都是"今天发表文章数量已达到限制的3篇"）。
- **但 UI 的「保存草稿」不受限**：编辑器底部/发布弹窗点「保存草稿」能成功，地址栏变成 `editor.csdn.net/md?articleId=<id>`。拿到 id 后把 `meta.json` 的 `articleId` 填上，次日用本技能更新+发布即可，不会重复新建。
- **草稿不含封面**：封面只在发布弹窗「添加封面」或发布时 `cover_images` 带上。
- **定时发布**：发布弹窗底部有「定时发布」，点击后弹时间选择面板。用 ego 自动化时看 `ego-browser-tips`（窄视口按钮 0×0、弹窗内部滚动、同名按钮副本、标签必填）。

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
