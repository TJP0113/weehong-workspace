#!/usr/bin/env bash
# Claude Code 云端工作阶段开始时安装依赖（由 .claude/settings.json 的 SessionStart hook 执行）。
# 本机（不是云端）直接跳过；package-lock 和这支脚本没变就不重装。
[ "$CLAUDE_CODE_REMOTE" = "true" ] || exit 0
cd "$CLAUDE_PROJECT_DIR" || exit 1
stamp=node_modules/.install.sha256
if ! sha256sum --check --status "$stamp" 2>/dev/null; then
  rm -f "$stamp"
  npm ci --no-audit --no-fund && (cd worker && npm ci --no-audit --no-fund) \
    && sha256sum package-lock.json worker/package-lock.json scripts/claude/install.sh > "$stamp"
fi
# 截图测试和读 Excel 用；浏览器用环境预装的 Chrome（CHROME_PATH），不下载 Playwright 浏览器
python3 -c "import playwright, openpyxl" 2>/dev/null || pip install -q playwright openpyxl 2>/dev/null || pip install -q --break-system-packages playwright openpyxl
exit 0
