#!/bin/bash
# init-session-memory.sh
# Bootstrap session memory cho project mới
# Usage: curl -sL <url> | bash  HOẶC  bash ~/scripts/init-session-memory.sh

set -e

echo "🧠 Initializing Session Memory for: $(basename $(pwd))"
echo "=================================================="

# 1. Tạo CONTEXT.md
if [ ! -f "CONTEXT.md" ]; then
  cat > CONTEXT.md << 'EOF'
# Project Context

## Current Status
[Mô tả trạng thái hiện tại của project]

## Recent Decisions
[Quyết định gần đây kèm lý do]

## Next Steps
[Việc cần làm tiếp]

## Known Issues
[Vấn đề đã biết]

## Session History (last 5)
[Link đến 5 session logs gần nhất]
EOF
  echo "✅ Created CONTEXT.md"
else
  echo "⏭️  CONTEXT.md already exists, skipping"
fi

# 2. Tạo .agents/session-logs/
mkdir -p .agents/session-logs
touch .agents/session-logs/.gitkeep
echo "✅ Created .agents/session-logs/"

# 3. Copy rules & workflows vào project (nếu chưa có)
mkdir -p .agents/rules .agents/workflows

if [ ! -f ".agents/rules/session-memory.md" ] && [ -f "$HOME/.roo/rules/session-memory.md" ]; then
  cp "$HOME/.roo/rules/session-memory.md" .agents/rules/
  echo "✅ Copied session-memory rule"
else
  echo "⏭️  session-memory rule already exists or not found globally"
fi

for workflow in compress resume preserve; do
  if [ ! -f ".agents/workflows/${workflow}.md" ] && [ -f "$HOME/.roo/workflows/${workflow}.md" ]; then
    cp "$HOME/.roo/workflows/${workflow}.md" ".agents/workflows/"
    echo "✅ Copied ${workflow} workflow"
  else
    echo "⏭️  ${workflow} workflow already exists or not found globally"
  fi
done

# 4. Thêm session-logs vào .gitignore (nếu chưa có)
if [ -f ".gitignore" ]; then
  if ! grep -q "session-logs" .gitignore 2>/dev/null; then
    echo "" >> .gitignore
    echo "# Session memory logs (local only)" >> .gitignore
    echo ".agents/session-logs/" >> .gitignore
    echo "✅ Added session-logs to .gitignore"
  else
    echo "⏭️  session-logs already in .gitignore"
  fi
fi

echo ""
echo "=================================================="
echo "🎉 Session Memory initialized!"
echo ""
echo "Usage:"
echo "  /resume    — Restore context at start of session"
echo "  /preserve  — Save key learnings to CONTEXT.md"
echo "  /compress  — Save full session log"
echo ""
echo "Global tools (if installed):"
echo "  code-insights stats  — Weekly AI coding analytics"
echo "=================================================="
