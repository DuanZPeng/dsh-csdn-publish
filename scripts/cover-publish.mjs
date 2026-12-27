/**
 * csdn-publish / 阶段 B：在 CSDN 编辑器里上传封面并落库（ego-browser，真实登录态）。
 * 用法：ego-browser nodejs -e "await import('file:///C:/Users/dzp/.dsh/skills/csdn-publish/scripts/cover-publish.mjs')"
 * 环境变量：
 *   CSDN_ARTICLE_ID  必填
 *   CSDN_COVER       可选，封面 PNG 绝对路径；不给则只重新发布一次
 *   EGO_GOAL         可选，ego 任务空间名，默认 csdn-cover-<id>
 */
// ego 的 nodejs 运行器不继承 shell 环境变量，所以配置从固定文件读：
//   %USERPROFILE%\.dsh\csdn-cover-task.json   { "articleId": "173101237", "cover": "E:/path/cover.png" }
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const TASK_FILE = path.join(os.homedir(), '.dsh', 'csdn-cover-task.json');
let conf = {};
try {
  if (fs.existsSync(TASK_FILE)) conf = JSON.parse(fs.readFileSync(TASK_FILE, 'utf8'));
} catch (e) {
  console.log(JSON.stringify({ ok: false, error: `任务文件解析失败: ${e.message}` }));
}

const ID = String(conf.articleId || process.env.CSDN_ARTICLE_ID || '');
const COVER = conf.cover || process.env.CSDN_COVER || '';
const GOAL = process.env.EGO_GOAL || `csdn-cover-${ID}`;

if (!ID) {
  console.log(JSON.stringify({ ok: false, error: `缺少 articleId：请先写 ${TASK_FILE}` }));
} else {
  const entries = await listTaskSpaces();
  const found = entries.find((s) => s.name === GOAL);
  const task = found ? await useTaskSpace(GOAL) : await createTaskSpace(GOAL);

  try {
    const page = await task.newPage();
    await page.goto(`https://editor.csdn.net/md/?not_checkout=1&articleId=${ID}`);
    await page.waitForSelector('role:button[name="发布文章"]', { timeout: 25000 });
    await page.click('role:button[name="发布文章"]');
    await page.waitForFunction(() => document.body.innerText.includes("添加封面"), undefined, { timeout: 15000 });

    let coverUrl = null;
    if (COVER) {
      // 上传控件是懒渲染的：先看有没有文件输入框，没有就点一次“从本地上传”再等
      const hasInput = async () =>
        page.evaluate(() => document.querySelectorAll("input[type=file]").length > 0);
      if (!(await hasInput())) {
        await page.evaluate(() => {
          const btn = [...document.querySelectorAll("button, div, span")]
            .filter((e) => (e.textContent || "").trim().includes("从本地上传"))
            .pop();
          if (btn) btn.click();
        });
      }
      await page
        .waitForFunction(() => document.querySelectorAll("input[type=file]").length > 0, undefined, {
          timeout: 15000,
        })
        .catch(() => {});
      const sel = await page.evaluate(() => {
        const ins = [...document.querySelectorAll("input[type=file]")];
        const img = ins.find((e) => /\.png|image\//.test(e.getAttribute("accept") || ""));
        if (!img) return null;
        img.setAttribute("data-csdn-cover", "1");
        return "input[data-csdn-cover='1']";
      });
      if (!sel) throw new Error("找不到封面文件输入框（input[type=file] 未出现）");
      await page.setInputFiles(sel, [COVER]);
      await page.waitForFunction(
        () => [...document.querySelectorAll("span,button,div,p")].some((e) => (e.textContent || "").trim() === "确认上传"),
        undefined,
        { timeout: 20000 }
      );
      // 只点一次“确认上传”：连点父节点会把弹窗关掉，封面丢失
      await page.evaluate(() => {
        const el = [...document.querySelectorAll("span,button,div,p")]
          .filter((e) => (e.textContent || "").trim() === "确认上传")
          .pop();
        if (el) el.click();
      });
      // 等封面预览换成图床地址（“确认上传”有可能顺手把弹窗关掉）
      await page
        .waitForFunction(
          () =>
            [...document.querySelectorAll("img")].some(
              (i) => /i-blog\.csdnimg\.cn|csdnimg\.cn\/direct/i.test(i.src) && !/profile-avatar/.test(i.src)
            ),
          undefined,
          { timeout: 30000 }
        )
        .catch(() => {});
      // 弹窗被关掉就重开：封面此时已进入编辑器状态
      const stillOpen = await page.evaluate(() => document.body.innerText.includes("添加封面"));
      if (!stillOpen) {
        await page.click('role:button[name="发布文章"]').catch(() => {});
        await page
          .waitForFunction(() => document.body.innerText.includes("添加封面"), undefined, { timeout: 15000 })
          .catch(() => {});
      }
      coverUrl = await page.evaluate(() => {
        const img = [...document.querySelectorAll("img")].find(
          (i) => /i-blog\.csdnimg\.cn|csdnimg\.cn\/direct/i.test(i.src) && !/profile-avatar/.test(i.src)
        );
        return img ? img.src : null;
      });
    }

    const clicked = await page.evaluate(() => {
      const cands = [...document.querySelectorAll(".el-dialog, dialog, [role=dialog]")];
      const dlg =
        cands.find((d) => (d.innerText || "").includes("添加封面")) ||
        [...document.querySelectorAll("div")].find(
          (d) => (d.innerText || "").includes("添加封面") && (d.innerText || "").includes("文章摘要")
        );
      if (!dlg) return "no-dialog";
      const btns = [...dlg.querySelectorAll("button")].filter((b) => (b.innerText || "").trim() === "发布文章");
      if (!btns.length) return "no-button";
      btns[btns.length - 1].click();
      return "clicked";
    });

    await page
      .waitForFunction(() => !document.body.innerText.includes("添加封面"), undefined, { timeout: 30000 })
      .catch(() => {});

    // 落库校验：抓文章页看封面是否真的写进去了
    let verified = true;
    if (COVER) {
      verified = false;
      try {
        const ck = fs.readFileSync(path.join(os.homedir(), ".dsh", "csdn-cookie.txt"), "utf8");
        const user = (ck.match(/UserName=([^;]+)/) || [])[1] || "";
        const html = await (
          await fetch(`https://blog.csdn.net/${user}/article/details/${ID}?ts=${Date.now()}`, {
            headers: { "User-Agent": "Mozilla/5.0", Cookie: ck },
          })
        ).text();
        verified = html.includes("i-blog.csdnimg.cn/direct/");
      } catch {}
    }

    console.log(
      JSON.stringify({
        ok: clicked === "clicked" && verified,
        id: ID,
        cover: coverUrl,
        click: clicked,
        verified,
        hint: verified ? undefined : "封面未在文章页生效：把 CSDN_COVER 路径确认后重跑一次",
      })
    );
  } catch (e) {
    console.log(JSON.stringify({ ok: false, id: ID, error: String(e && e.message ? e.message : e) }));
  }

  await task.finish({ keep: [] });
}
