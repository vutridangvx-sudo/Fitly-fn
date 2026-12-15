# Project Context — Fitly

## Current Status

Chrome extension cho virtual try-on thời trang. Extension hoạt động với MV3, sử dụng:
- Sidebar UI cho wardrobe management, try-on results
- Background service worker cho API calls, image processing
- Content scripts cho image detection, hover buttons, region capture
- Supabase backend (auth, storage, edge functions)
- Multi-language support (9 locales: en, es, fr, id, ja, ko, th, vi, zh)

## Recent Decisions

- 2026-05-18: Cài đặt CPR (Compress, Preserve, Resume) cho Claude Code và adapt pattern cho Roo Code
- 2026-05-18: Cài đặt Code Insights CLI để phân tích AI coding sessions
- 2026-06-01: Tạo script tests/tryon_ai_judge.mjs, workflow /test-tryon và skill virtual-tryon-regression-tester để tự động hóa regression testing và visual prompt evaluation.
- 2026-12-16: fitly.app đang được rao bán, không thuộc dự án → gỡ bridge đăng nhập `auth_listener.js` (lỗ hổng đẩy phiên lạ), nút web app, link chia sẻ giả. Đăng nhập chỉ qua `chrome.identity` / Edge Function.

## Next Steps

- Chạy test và chấm điểm visual results bằng AI-as-a-Judge
- Tối ưu hóa modular prompt engine dựa trên diagnostics và prompt suggestions của AI Judge
- Tiếp tục phát triển features theo roadmap
- Sử dụng `/compress` cuối mỗi session để lưu context
- Sử dụng `/resume` đầu mỗi session để restore context
- Chạy `code-insights` weekly để phân tích patterns

## Known Issues

- Email `support@` / `privacy@fitly.app` (sidebar, privacy.html, locales) chưa thay bằng email thật.
- Header `HTTP-Referer: https://fitly.app` trong Edge Functions gọi OpenRouter (chỉ để ghi nhận nguồn) và `web/index.html` vẫn còn tham chiếu domain cũ.

## Session History (last 5)

- (Chưa có session logs — sẽ được tạo khi dùng `/compress`)
