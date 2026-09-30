# Fitly - Claude Code Guidelines

## Optimization & Token Saving
- **Disable Large Contexts**: Limit context to 200k tokens unless performing full-repo architectural refactoring.
- **Prune Inputs**: Use text-based tools (e.g., `grep`, `cat` for specific lines) over reading entire files.
- **PDF Handling**: Always convert PDFs to text using `pdftotext` before reading. Avoid rendering as images.
- **Web Browsing**: Prefer accessibility tree snapshots or `WebFetch` text-only views over full visual page renders.

## Subagent Delegation
- Offload mechanical tasks (e.g., translation string formatting, simple tests) to cheaper subagents (Haiku/Sonnet).
- Parent agent maintains overall architectural consistency and logic boundaries.

## Fitly Architecture & Code Maxims
- **Domain Bounded**: Keep UI and DB logic strictly separated. No mixed layers.
- **File Limits**: Prefer micro-files (100-250 lines). Avoid creating or growing files beyond 350 lines. Split them.
- **Semantic Naming**: Files must use `verb_noun_condition.ext` naming pattern. No generic files like `utils.js` or `main.js`.
- **Header Docs**: Every file must contain a header comment:
  `/** File: X | Purpose: Y | Layer: Z | Domain: W | Deps: U */`
- **Chrome Extension Scope**: Adhere to Manifest V3 guidelines, isolated service worker context, and clean message-passing protocols.

## UI & Styling Standards
- Use Vanilla CSS for maximum flexibility. Do not use TailwindCSS unless explicitly requested.
- Ensure all interactive elements have unique, descriptive IDs for browser testing.
- UI elements must support 4 interactive states (default, hover, focus, active/disabled) and adhere to WCAG AA guidelines.

## Session Bootstrap (đọc trước, đừng quét lại cả repo)
Hai file dưới đây được nạp tự động vào mọi chat mới — dùng chúng để định vị file cần mở thay vì grep/đọc toàn bộ repo:

@MAP.md
@CONTEXT.md

- Chi tiết sâu hơn (chỉ mở khi cần): `.planning/codebase/` (ARCHITECTURE, STRUCTURE, CONVENTIONS, TESTING, INTEGRATIONS, CONCERNS).
- Lệnh thường dùng: `npm test` (Vitest unit), `npm run test:e2e` (Playwright), `npm run build` (bundle supabase-js vào `lib/supabase.min.js`). Edge Functions ở `supabase/functions/*` (Deno), migrations ở `supabase/migrations/`.

## Giữ trí nhớ giữa các chat
- Cuối mỗi phiên làm việc có thay đổi đáng kể: cập nhật `CONTEXT.md` (Recent Decisions, Next Steps, Known Issues) — ngắn gọn, tối đa ~5 dòng mỗi phiên.
- Khi thêm/xóa/đổi tên file hoặc thay đổi luồng chính: cập nhật mục tương ứng trong `MAP.md` ngay trong cùng commit.
