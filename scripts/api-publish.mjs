#!/usr/bin/env node
/**
 * csdn-publish / 阶段 A：用 CSDN 站内 bizapi 建草稿 → 写 HTML 正文 → 发布。
 * 环境变量：
 *   CSDN_MD         必填，Markdown 文件绝对路径
 *   CSDN_TITLE      必填，标题（5~100 字）
 *   CSDN_TAGS       可选，逗号分隔
 *   CSDN_COLUMN     可选，分类专栏名（不存在会自动建）
 *   CSDN_PUBLISH    "true" 直接发布；缺省只存草稿
 *   CSDN_ARTICLE_ID 可选，填了就是更新已有文章
 *   CSDN_DRY        "1" 只校验 Cookie 并打印计划，不写任何数据
 */
import { createHmac, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const APP_KEY = '203803574';
const APP_SECRET = '9znpamsyl2c7cdrr9sas0le9vbc3r6ba';
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const API = 'https://bizapi.csdn.net';
const SAVE = '/blog-console-api/v3/mdeditor/saveArticle';
const INFO = '/blog-console-api/v1/user/info';

const COOKIE_FILE = path.join(os.homedir(), '.dsh', 'csdn-cookie.txt');
const cookie = fs.existsSync(COOKIE_FILE) ? fs.readFileSync(COOKIE_FILE, 'utf8').trim() : '';
const out = (o) => console.log(JSON.stringify(o, null, 1));

if (!cookie) {
  out({ ok: false, error: `缺少 Cookie：${COOKIE_FILE} 不存在或为空` });
  process.exit(1);
}
if (!/UserToken=/.test(cookie)) {
  out({ ok: false, error: 'Cookie 缺少 UserToken（HttpOnly），请从浏览器 Network 复制完整 Cookie 请求头' });
  process.exit(1);
}

const sign = (method, uri, accept, contentType) =>
  createHmac('sha256', APP_SECRET).update(`${method}\n${accept}\n\n${contentType}\n\n${uri}`).digest('base64');

async function call(method, uri, body) {
  const accept = '*/*';
  const ct = body ? 'application/json; charset=UTF-8' : '';
  const res = await fetch(`${API}${uri}`, {
    method,
    headers: {
      Accept: accept,
      'User-Agent': UA,
      Cookie: cookie,
      Referer: 'https://editor.csdn.net/md/',
      Origin: 'https://editor.csdn.net',
      'X-Ca-Key': APP_KEY,
      'X-Ca-Nonce': randomUUID(),
      'X-Ca-Timestamp': Date.now().toString(),
      'X-Ca-Signature': sign(method, uri, accept, ct),
      ...(ct ? { 'Content-Type': ct } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {}
  return { status: res.status, json, text };
}

/* ---------- Markdown → HTML（覆盖正文常用语法） ---------- */
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
function inline(s) {
  let t = esc(s);
  t = t.replace(/`([^`]+)`/g, '<code>$1</code>');
  t = t.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  t = t.replace(/!\[([^\]]*)\]\(([^)]+)\)/g, '<img src="$2" alt="$1" />');
  t = t.replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2">$1</a>');
  t = t.replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>');
  return t;
}
function mdToHtml(md) {
  const lines = md.replace(/\r\n/g, '\n').split('\n');
  const res = [];
  let inCode = false;
  let lang = '';
  let buf = [];
  let list = null;
  const closeList = () => {
    if (list) {
      res.push(`</${list}>`);
      list = null;
    }
  };
  for (let li = 0; li < lines.length; li++) {
    const raw = lines[li];
    const line = raw.replace(/\s+$/g, '');
    const fence = line.match(/^```(\w*)/);
    if (fence) {
      if (inCode) {
        res.push(`<pre><code class="language-${lang}">${esc(buf.join('\n'))}</code></pre>`);
        inCode = false;
        buf = [];
        lang = '';
      } else {
        closeList();
        inCode = true;
        lang = fence[1] || 'text';
      }
      continue;
    }
    if (inCode) {
      buf.push(raw);
      continue;
    }
    // 表格：连续的 | 行，第二行为 --- 分隔行
    if (/^\s*\|/.test(line)) {
      closeList();
      const rows = [];
      let j = li;
      while (j < lines.length && /^\s*\|/.test(lines[j])) {
        rows.push(lines[j].trim());
        j++;
      }
      const cells = rows.map((r) =>
        r.replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim())
      );
      const isSep = (arr) => !!arr && arr.length > 0 && arr.every((c) => /^:?-{1,}:?$/.test(c));
      const head = cells[0] || [];
      const sep = isSep(cells[1]) ? cells[1] : null;
      const body = sep ? cells.slice(2) : cells.slice(1);
      const alignAttr = (idx) => {
        if (!sep) return '';
        const c = sep[idx] || '';
        if (/^:-+:$/.test(c)) return ' style="text-align:center"';
        if (/^:-+$/.test(c)) return ' style="text-align:left"';
        if (/^-+:$/.test(c)) return ' style="text-align:right"';
        return '';
      };
      res.push(
        '<table><thead><tr>' +
          head.map((c, k) => `<th${alignAttr(k)}>${inline(c)}</th>`).join('') +
          '</tr></thead><tbody>' +
          body.map((r) => '<tr>' + r.map((c, k) => `<td${alignAttr(k)}>${inline(c)}</td>`).join('') + '</tr>').join('') +
          '</tbody></table>'
      );
      li = j - 1;
      continue;
    }
    if (!line.trim()) {
      closeList();
      continue;
    }
    const h = line.match(/^(#{1,6})\s+(.*)$/);
    if (h) {
      closeList();
      res.push(`<h${h[1].length}>${inline(h[2])}</h${h[1].length}>`);
      continue;
    }
    if (/^>\s*/.test(line)) {
      closeList();
      res.push(`<blockquote>${inline(line.replace(/^>\s*/, ''))}</blockquote>`);
      continue;
    }
    if (/^(-{3,}|\*{3,})$/.test(line.trim())) {
      closeList();
      res.push('<hr />');
      continue;
    }
    const ul = line.match(/^[-*]\s+(.*)$/);
    if (ul) {
      if (list !== 'ul') {
        closeList();
        res.push('<ul>');
        list = 'ul';
      }
      res.push(`<li>${inline(ul[1])}</li>`);
      continue;
    }
    const ol = line.match(/^\d+\.\s+(.*)$/);
    if (ol) {
      if (list !== 'ol') {
        closeList();
        res.push('<ol>');
        list = 'ol';
      }
      res.push(`<li>${inline(ol[1])}</li>`);
      continue;
    }
    closeList();
    res.push(`<p>${inline(line)}</p>`);
  }
  if (inCode && buf.length) res.push(`<pre><code class="language-${lang}">${esc(buf.join('\n'))}</code></pre>`);
  closeList();
  return res.join('\n');
}
const summarize = (md, n = 180) =>
  md.replace(/```[\s\S]*?```/g, ' ').replace(/[#>*_`[\]!()-]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);

/* ---------- 主流程 ---------- */
// CSDN_META 指向一个 JSON 文件：{title, tags, column, publish, articleId}
// 中文标题建议放文件里，避免 PowerShell 把中文引号当成字符串定界符。
let meta = {};
if (process.env.CSDN_META) {
  const mp = process.env.CSDN_META;
  if (!fs.existsSync(mp)) {
    out({ ok: false, error: `CSDN_META 文件不存在: ${mp}` });
    process.exit(1);
  }
  try {
    meta = JSON.parse(fs.readFileSync(mp, 'utf8'));
  } catch (e) {
    out({ ok: false, error: `CSDN_META 解析失败: ${e.message}` });
    process.exit(1);
  }
}

let mdPath = meta.markdown || process.env.CSDN_MD;
// meta.json 里的 markdown 允许写相对路径：按 meta.json 所在目录解析，整个文章目录可以搬走
if (mdPath && !path.isAbsolute(mdPath) && process.env.CSDN_META) {
  mdPath = path.resolve(path.dirname(path.resolve(process.env.CSDN_META)), mdPath);
}
const title = meta.title || process.env.CSDN_TITLE;
if (!mdPath || !fs.existsSync(mdPath)) {
  out({ ok: false, error: 'CSDN_MD 未设置或文件不存在' });
  process.exit(1);
}
if (!title) {
  out({ ok: false, error: 'CSDN_TITLE 未设置' });
  process.exit(1);
}

const markdown = fs.readFileSync(mdPath, 'utf8').replace(/^# .+\r?\n+/, '');
const html = mdToHtml(markdown);
const payload = {
  title,
  content: html,
  markdowncontent: markdown,
  description: summarize(markdown),
  categories: meta.column || process.env.CSDN_COLUMN || 'blog',
  tags: (meta.tags ? [].concat(meta.tags).join(',') : process.env.CSDN_TAGS || 'blog').replace(/，/g, ','),
  type: 'original',
  authorized_status: 0,
  read_type: 'public',
};

// 封面的第二种做法：先由 cover-publish 上传一次拿到图床 URL，之后每次发布都靠这个字段带上封面
// （`saveArticle` 重新落库会清掉编辑器里设的封面，所以更新文章时要一并回填）
if (meta.coverUrl) {
  // 实测：CSDN 对 cover_images 的字符串形式不落库，数组形式才可能生效
  payload.cover_images = meta.coverArray ? [meta.coverUrl] : JSON.stringify([meta.coverUrl]);
  payload.cover_type = 1;
}

// 创作声明（saveArticle 的 creation_statement）
//   0 = 无声明（CSDN 默认，界面上也会显示"部分内容由AI辅助生成"的占位，但**不落库**）
//   1 = 部分内容由AI辅助生成   2 = 内容来源于网络，整合再创作   3 = 个人看法，仅供参考
// AI 参与写作的文章一律用 1；没写这个字段线上就看不到任何声明。
const STATEMENT_MAP = {
  none: 0, ai: 1, ai_assisted: 1, web: 2, opinion: 3,
};
let statement = 0;
const rawStatement = meta.creationStatement ?? process.env.CSDN_STATEMENT ?? 'ai';
if (typeof rawStatement === 'number') statement = rawStatement;
else statement = STATEMENT_MAP[String(rawStatement).toLowerCase()] ?? 0;
payload.creation_statement = statement;

const wantPublish = meta.publish === true || process.env.CSDN_PUBLISH === 'true';
const existingId = String(meta.articleId || process.env.CSDN_ARTICLE_ID || '');

if (process.env.CSDN_DRY === '1') {
  const who = await call('GET', INFO);
  out({
    ok: who.json?.code === 200,
    dry: true,
    user: who.json?.data?.username || null,
    title,
    mdChars: markdown.length,
    htmlChars: html.length,
    column: payload.categories,
    tags: payload.tags,
    creation_statement: payload.creation_statement,
    publish: wantPublish,
    mode: existingId ? `更新 ${existingId}` : '新建',
  });
  process.exit(0);
}

// 第一段：写正文（status=0）。直接用 status=1 + 空 id 是空操作，CSDN 只回 "成功" 不落库。
const first = await call('POST', SAVE, { ...payload, status: 0, id: existingId });
if (first.json?.code !== 200) {
  out({ ok: false, phase: 'save', status: first.status, response: first.json || first.text.slice(0, 300) });
  process.exit(1);
}
const data = first.json.data || {};
const id = data.id || data.article_id || existingId;
const url = data.url || (id ? `https://blog.csdn.net/${(cookie.match(/UserName=([^;]+)/) || [])[1]}/article/details/${id}` : '');

if (!id) {
  out({ ok: false, phase: 'save', error: '接口未返回文章 ID，无法继续', response: data });
  process.exit(1);
}

if (!wantPublish) {
  out({ ok: true, phase: 'draft', id, url });
  process.exit(0);
}

// 第二段：带 id 改状态为发布
const second = await call('POST', SAVE, { ...payload, status: 1, id: String(id) });
if (second.json?.code !== 200) {
  out({ ok: false, phase: 'publish', id, url, response: second.json || second.text.slice(0, 300) });
  process.exit(1);
}
out({ ok: true, phase: 'published', id, url });
