# WEE HONG 工作系统 · 给 Claude 的工作规则

## 介面（UI）修改：一定先调用 skill
每次修改系统画面（版面、颜色、字体、卡片、按钮、动效、手机版排版等），动手前先用 Skill 工具载入 `frontend-design`，
按它的原则检查并完成修改；画图表时另外载入 `dataviz`。改完后用 Playwright 截图（电脑 1280 宽、手机 390 宽）看过才提交。

## 设计方向（保持一致）
- 液态玻璃风格：蓝色渐层 + 工厂背景照片、玻璃卡片、下方深蓝区（DarkZone）、莱姆绿 #D2F45C 作强调。
- 内页标题一行（PageHero），概况卡在右；「我的工作」保留大标题。
- 列表用 Rows（一行一项，点开右侧滑出 Sheet；手机从下方滑上 3/4 高）。

## 开发惯例
- 以正式资料直接部署为前提：Firestore 规则（firestore.rules）、索引（firestore.indexes.json）、Worker 要一起改。
- 文字用中文写在代码里，翻译加到 `src/lib/dict.json`（用脚本追加，一行一条，不要整份重排）。
- 测试：`VITE_DEMO=1 npx vite build` → `npx vite preview --port 4173`，示范帐号 zhang / chen / huang / li / lin。
- 提交讯息用中文，推送：`git -c push.negotiate=true push origin HEAD:main`。
