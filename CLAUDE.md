# WEE HONG 工作系统 · 给 Claude 的工作规则

WEE HONG（马来西亚）设备与货车维修管理系统。永远用**中文**回复使用者。
- 前端：React + Vite，部署在 Cloudflare Worker `weehong-workspace`（workspace.weehong.co）。
- API：`worker/`（Cloudflare Worker `weehong-api`，每分钟 cron 发推送通知、AutoCount 同步）。
- Firebase：Auth（Google 或 email + 密码）、Firestore、Storage、FCM。

## 介面（UI）修改：一定先调用 skill
每次修改系统画面（版面、颜色、字体、卡片、按钮、动效、手机版排版等），动手前先用 Skill 工具载入 `frontend-design`，
按它的原则检查并完成修改；画图表时另外载入 `dataviz`（有的话）。改完后用 Playwright 截图（电脑 1280 宽、手机 390 宽）看过才提交。

每次修改介面也要载入 `ui-ux-pro-max` skill，并运行它的 `scripts/search.py`（在 `.claude/skills/ui-ux-pro-max` 目录下执行，`python3`）：
- 整页或新页面：`python3 scripts/search.py "<页面用途 关键字>" --design-system -p "WEE HONG"`
- 单个问题：`python3 scripts/search.py "<2–5 个关键字>" --domain ux`（需要时再加 `--domain style/color/chart` 等）
- 查到的建议只作参考：颜色、字体、玻璃风格以下面「设计方向」为准，不照它的配色改。
- 在回复里简短说明这次查了什么、采用了哪几条。

两个 skill 都放在 repo 的 `.claude/skills/`，Claude Code 打开项目会自动载入。

## 设计方向（保持一致）
- 液态玻璃风格：蓝色渐层 + 工厂背景照片、玻璃卡片、下方深蓝区（DarkZone）、莱姆绿 #D2F45C 作强调。
- 内页标题一行（PageHero），概况卡在右；「我的工作」保留大标题。
- 列表用 Rows（一行一项，点开右侧滑出 Sheet；手机从下方滑上 3/4 高）。
- 手机断点 ≤760px（`useIsPhone()` 在 `src/components/glass.tsx`）；触控目标至少 44px，手机输入框 16px。

## 开发惯例
- 以正式资料直接部署为前提：Firestore 规则（firestore.rules）、索引（firestore.indexes.json）、Storage 规则（storage.rules）、Worker 要一起改。
  规则由使用者在 Firebase 控制台手动发布：改了规则要在回复里提醒他发布哪一份。
- 权限：`src/lib/defaults.ts` 的 DEFAULT_PERMISSIONS 要和 `firestore.rules` 里 `can()` 的默认值一致；按钮显示条件要和规则一致。
- 文字用中文写在代码里，翻译加到 `src/lib/dict.json`：用 `python3 scripts/dev/adddict.py`（stdin 给 JSON，一行一条追加，不要整份重排）。
  句子里有变数时 key 用 `{0}`、`{1}`，例如 `"共 {0} 笔": ["{0} rows", "{0} baris"]`。
- 输入框会自动转大写；讯息、范本之类不该大写的 textarea 加 `data-nocaps`。
- 用逗号输入多个选项的栏位用 `src/components/ListInput.tsx`，不要写 `value={list.join('，')}`（刚打的逗号会被吃掉）。
- 会上下捲动的 flex 直排容器（弹窗、侧栏）子元素要 `flex-shrink: 0`，不然可横向滑动的 `.seg` / `.tabs` 会被压扁。
- 提交讯息用中文，结尾加上 Co-Authored-By；推送：`git -c push.negotiate=true push origin HEAD:main`（推上 main 就会自动部署）。

## TrustInsure 连接：只有指定的对话可以改
使用者规定：TrustInsure 相关的代码**只能在这个对话里修改**：https://claude.ai/code/session_01C7grEBNgpvex84EZn2pGPc
其他对话可以看，但不要改；需要改动时先停下来，请使用者回到上面那个对话处理。范围：
- 另一个项目 `TJP0113/trustinsure-workbench` 的全部代码。
- 本项目的 `worker/src/trustinsure.ts`，以及 `worker/src/index.ts`、`worker/src/env.ts`、`worker/wrangler.jsonc` 里和 TrustInsure 有关的部分。
- 网页里的 `InspTrust` / `ti` 栏位、`tiQueue` / `tiCanSend` / `tiText` / `tiPush` / `tiSend` / `skipRenew`、`insp.ti*` 通知、`.tiline` 样式、「设置 → 连接」的 TrustInsure 卡片。
- 改验车流程（`src/pages/Inspections.tsx` 等）的其他部分没问题，但上面这些要原样保留，不要删掉或改变行为。

## 测试
- 示范模式（不连 Firebase，资料在浏览器里）：`./scripts/dev/preview.sh` → http://localhost:4173（预览常会停，重跑即可）。
- 示范帐号（登录页按名字）：张 管理员、陈 货仓管理员、林 文员、黄 / 李 维修员。
- 截图与检查用 `scripts/dev/pw.py`（`browser()`、`login()`、`shot()`、`overflow()`、`squashed()`、`clipped()`、`overlaps()`、`hidden_at_end()`）；改了版面要打开相关弹窗 / 侧栏，`squashed()`、`clipped()`（文字超出框）、`overlaps()`（文字叠在一起 / 被盖住）、`hidden_at_end()`（捲到底还被底部导航盖住）都回传空清单才对；英文画面字比较长，中英文都要看；云端环境用预装的 Chrome（`CHROME_PATH`）。
- 型别检查：`npx tsc --noEmit -p .`；正式版建置：`npx vite build`（需要 `.env.local` 的 Firebase 设定，没有就会自动变示范模式）。

## 机密
- 服务帐号 JSON、Google Client secret、AutoCount API Key 只放在 Cloudflare Secrets，绝不进 repo、对话或环境变数。
- Google 登录、Firebase / Cloudflare 控制台的操作由使用者自己做。
