#!/usr/bin/env node
/**
 * CSDN 图床上传脚本（Linux，适合 140 这类没有独立 ego-browser CLI 的机器）
 *
 * 原理：140 上虽然没有 `ego-browser` 命令，但 DSH 的 headless profile 自带了
 * dsh-ego-browser（runtime/ego-linux）和系统 Chromium。本脚本会：
 *   1. 用自带 runtime 启动 headless Chromium（--no-sandbox 由插件的 wrapper 提供）
 *   2. 从 ~/.dsh/csdn-cookie.txt 读出 CSDN cookie，通过 CDP 写入 .csdn.net
 *   3. 打开 editor.csdn.net/md，用 DOM.setFileInputFiles 上传每张图
 *   4. 前后对比 img.src，取新出现的地址做结果
 *
 * 用法：
 *   node upload-images-linux.mjs <图片1> [图片2 ...] [--keep-browser]
 * 示例：
 *   node upload-images-linux.mjs "/root/创作中心/xxx/配图/图1.png"
 *
 * 输出（stdout，JSON）：
 *   { "<原路径>": { "ok": true, "url": "https://i-blog.csdnimg.cn/direct/xxxx.png" }, ... }
 * 退出码：全部成功 0，否则 1。
 *
 * 环境变量（一般不用设）：
 *   CSDN_COOKIE             cookie 文件路径，默认 ~/.dsh/csdn-cookie.txt
 *   DSH_EGO_PLUGIN_DIR      dsh-ego-browser 插件目录，默认 /root/.dsh/profiles/headless/node_modules/dsh-ego-browser
 *   EGO_LINUX_CHROME_BIN    默认 /usr/bin/chromium
 */
import { existsSync, statSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import os from 'node:os';

const argv = process.argv.slice(2);
const keepBrowser = argv.includes('--keep-browser');
const files = argv.filter((a) => !a.startsWith('--'));

if (files.length === 0) {
  console.error('用法: node upload-images-linux.mjs <图片1> [图片2 ...] [--keep-browser]');
  process.exit(2);
}
for (const f of files) {
  if (!existsSync(f) || !statSync(f).isFile()) {
    console.error('文件不存在: ' + f);
    process.exit(2);
  }
}

const pluginDir = process.env.DSH_EGO_PLUGIN_DIR || '/root/.dsh/profiles/headless/node_modules/dsh-ego-browser';
const runtimeCli = path.join(pluginDir, 'runtime/ego-linux/bin/ego-browser.mjs');
const wrapper = path.join(pluginDir, 'bin/ego-chrome-wrapper.sh');
const cookieFile = process.env.CSDN_COOKIE || path.join(os.homedir(), '.dsh/csdn-cookie.txt');
for (const [label, p] of [['runtime', runtimeCli], ['wrapper', wrapper], ['cookie', cookieFile]]) {
  if (!existsSync(p)) {
    console.error('缺少 ' + label + ': ' + p);
    process.exit(2);
  }
}

const env = {
  ...process.env,
  EGO_LINUX_HEADLESS: process.env.EGO_LINUX_HEADLESS || '1',
  EGO_LINUX_CHROME: process.env.EGO_LINUX_CHROME || wrapper,
  EGO_LINUX_CHROME_BIN: process.env.EGO_LINUX_CHROME_BIN || '/usr/bin/chromium',
  EGO_LINUX_EXTRA_ARGS: process.env.EGO_LINUX_EXTRA_ARGS || '--no-sandbox --disable-dev-shm-usage',
};

const cfg = { files, cookieFile };
const inner = `const cfg = ${JSON.stringify(cfg)};
const fsI = (await import('node:fs')).default;
const result = {};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function closeTabs() {
  try {
    const lt = await listTabs();
    for (const tb of (lt.tabs || lt)) {
      try { await cdp('Target.closeTarget', { targetId: tb.targetId }); } catch (e) {}
    }
    await wait(600);
  } catch (e) {}
}

async function setCookies() {
  const raw = fsI.readFileSync(cfg.cookieFile, 'utf8').trim();
  const pairs = {};
  for (const kv of raw.split(';').map((s) => s.trim()).filter(Boolean)) {
    const i = kv.indexOf('=');
    if (i > 0) pairs[kv.slice(0, i).trim()] = kv.slice(i + 1).trim();
  }
  let ok = 0;
  for (const name of Object.keys(pairs)) {
    try {
      const r = await cdp('Network.setCookie', { name, value: pairs[name], domain: '.csdn.net', path: '/', secure: true, httpOnly: false });
      if (r && r.success) ok++;
    } catch (e) {}
  }
  return ok + '/' + Object.keys(pairs).length;
}

for (let i = 0; i < cfg.files.length; i += 3) {
  const group = cfg.files.slice(i, i + 3);
  try {
    await closeTabs();
    await cdp('Target.createTarget', { url: 'about:blank' });
    await wait(800);
    const ck = await setCookies();
    await page.goto('https://editor.csdn.net/md/');
    await wait(8000);
    const st = await page.evaluate(() => ({ url: location.href, title: document.title, hasInput: !!document.querySelector('input.cfw-file-input') }));
    if (!st.hasInput) {
      for (const f of group) result[f] = { ok: false, error: '未进入编辑器（可能 cookie 失效）: ' + st.url };
      continue;
    }
    let seen = await page.evaluate(() => [...document.querySelectorAll('img')].map((im) => im.src).filter((s) => s.startsWith('http')));
    for (const f of group) {
      const doc = await cdp('DOM.getDocument', { depth: 0 });
      const q = await cdp('DOM.querySelector', { nodeId: doc.root.nodeId, selector: 'input.cfw-file-input' });
      if (!q || !q.nodeId) { result[f] = { ok: false, error: '找不到上传输入框' }; continue; }
      await cdp('DOM.setFileInputFiles', { files: [f], nodeId: q.nodeId });
      let url = null;
      for (let n = 0; n < 30 && !url; n++) {
        await wait(1000);
        const now = await page.evaluate(() => [...document.querySelectorAll('img')].map((im) => im.src).filter((s) => s.startsWith('http')));
        const added = now.filter((s) => !seen.includes(s));
        if (added.length) { url = added[added.length - 1]; seen = now; }
      }
      result[f] = url ? { ok: true, url } : { ok: false, error: '等待上传超时' };
    }
    await wait(500);
    try { await closeTabs(); } catch (e) {}
  } catch (e) {
    for (const f of group) if (!result[f]) result[f] = { ok: false, error: String((e && e.message) || e).slice(0, 200) };
  }
}

console.log('@@UPLOAD_RESULT@@' + JSON.stringify(result));
`;

const run = spawnSync(process.execPath, [runtimeCli], { input: inner, env, encoding: 'utf8', timeout: 300000, maxBuffer: 32 * 1024 * 1024 });

if (!keepBrowser) {
  // 用完就停，避免 140 上长期挂着一个 Chromium 占内存；下次调用会自动冷启动
  spawnSync(process.execPath, [runtimeCli, '--stop'], { env, encoding: 'utf8', timeout: 60000 });
}

const lines = ((run && run.stdout) || '').split(/\r?\n/);
const marker = lines.find((l) => l.startsWith('@@UPLOAD_RESULT@@'));
if (!marker) {
  console.error('上传脚本没有返回结果。stdout/stderr 末尾：');
  console.error(((run && run.stdout) || '').slice(-800));
  console.error(((run && run.stderr) || '').slice(-800));
  process.exit(1);
}
const res = JSON.parse(marker.slice('@@UPLOAD_RESULT@@'.length));
console.log(JSON.stringify(res, null, 2));
process.exitCode = Object.values(res).every((v) => v && v.ok) ? 0 : 1;
