# Project Context — Fitly

## Current Status

Chrome extension cho virtual try-on thời trang. Extension hoạt động với MV3, sử dụng:
- Sidebar UI cho wardrobe management, try-on results
- Background service worker cho API calls, image processing
- Content scripts cho image detection, hover buttons, region capture
- Supabase backend (auth, storage, edge functions)
- Multi-language support (9 locales: en, es, fr, id, ja, ko, th, vi, zh)

## Recent Decisions

- 2026-12-16: Phối màu offline dùng Canvas 2D và Rust WASM đóng gói sẵn, không gọi AI. Chỉ lưu màu và tỷ lệ trên thiết bị. Biên dịch lại bằng `npm run build:offline` với target wasm32-unknown-unknown.

- 2026-12-16: Thử đồ mặc định Auto ưu tiên CheaperGen cho Seedream Flash, dự phòng OpenRouter. Giữ lựa chọn thủ công và không gửi lại khi chưa rõ trạng thái tính phí.

- 2026-05-18: Cài đặt CPR (Compress, Preserve, Resume) cho Claude Code và adapt pattern cho Roo Code
- 2026-05-18: Cài đặt Code Insights CLI để phân tích AI coding sessions
- 2026-06-01: Tạo script tests/tryon_ai_judge.mjs, workflow /test-tryon và skill virtual-tryon-regression-tester để tự động hóa regression testing và visual prompt evaluation.
- 2026-12-16: fitly.app đang được rao bán, không thuộc dự án → gỡ bridge đăng nhập `auth_listener.js` (lỗ hổng đẩy phiên lạ), nút web app, link chia sẻ giả. Đăng nhập chỉ qua `chrome.identity` / Edge Function.
- 2026-12-16: `origin` chuyển sang `vutridangvx-sudo/Fitly-fn` (repo cũ dangvu008 không còn). Merge `perf/tryon-cache-v2`: đọc DB song song, cache key v2 theo model/provider/prompt/garment và lọc `user_id` (vá lộ kết quả giữa người dùng). `feat/offline-dressing-room` chưa merge vì trùng `sidebar/offline/`.

## Next Steps

- Deploy process-tryon sau merge cache v2: cache cũ mất hiệu lực một lần, theo dõi chi phí AI tăng tạm thời.
- Quyết định gộp hay bỏ `feat/offline-dressing-room` (ghép ảnh quần áo thật) với studio màu `sidebar/offline/`; nếu giữ, đổi tên file, thêm i18n, header doc, bỏ inline style.

- Kiểm tra trên extension đã tải lại với máy cấu hình thấp. Test Chrome tắt GPU đã qua trên sidebar cô lập.

- Cấu hình hai khóa và deploy process-tryon theo README, kiểm tra một lượt mới và chi phí thật trên cả hai dashboard.

- Chạy test và chấm điểm visual results bằng AI-as-a-Judge
- Tối ưu hóa modular prompt engine dựa trên diagnostics và prompt suggestions của AI Judge
- Tiếp tục phát triển features theo roadmap
- Sử dụng `/compress` cuối mỗi session để lưu context
- Sử dụng `/resume` đầu mỗi session để restore context
- Chạy `code-insights` weekly để phân tích patterns

## Known Issues

- Avatar minh họa màu, không mô phỏng độ vừa hoặc họa tiết. Ảnh URL chưa cache cần chọn tệp cục bộ hoặc màu thủ công.

- CheaperGen đã kiểm thử bằng mock. Khi mất phản hồi, tác vụ có thể vẫn chạy phía nhà cung cấp.
- E2E `check_studio_offline` đôi khi fail do timing (cần `FITLY_BROWSER=chrome` nếu chưa `npx playwright install`). Máy dev chưa đặt git identity.

- Email `support@` / `privacy@fitly.app` (sidebar, privacy.html, locales) chưa thay bằng email thật.
- Header `HTTP-Referer: https://fitly.app` trong Edge Functions gọi OpenRouter (chỉ để ghi nhận nguồn) và `web/index.html` vẫn còn tham chiếu domain cũ.

## Session History (last 5)

- (Chưa có session logs — sẽ được tạo khi dùng `/compress`)
