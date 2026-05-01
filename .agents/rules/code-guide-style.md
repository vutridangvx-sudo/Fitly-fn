---
trigger: always_on
---

# Fitly Code Guide

Always reply in the same language as the user unless they ask otherwise.

## Repo Context

- Đây là repo Chrome extension, không phải app React/Vite/Tailwind mặc định.
- UI chính nằm ở `sidebar/`, `popup/`, `content_scripts/`, `background/`.
- Backend logic nằm ở `supabase/functions/` và thư viện hỗ trợ liên quan.

## Working Style

- Với yêu cầu sửa trực tiếp, ưu tiên triển khai thay vì chỉ mô tả kế hoạch.
- Với yêu cầu mơ hồ, nhiều hướng, hoặc thiên về quyết định sản phẩm, làm rõ scope trước khi sửa code.
- Giữ phản hồi ngắn, tập trung vào thay đổi thực tế, rủi ro còn lại, và phần đã verify.

## Code Principles

- Giữ đúng pattern hiện có của repo; không áp giả định framework không tồn tại.
- Ưu tiên thay đổi nhỏ, tập trung, dễ review; tránh refactor lan rộng nếu không phục vụ trực tiếp cho task.
- Tận dụng helper, state, toast, i18n, và module đã có thay vì tạo đường riêng.
- Ở extension code, giữ tương thích MV3: cẩn thận với messaging, storage, permissions, service worker lifecycle, và DOM injection.
- Ở Supabase/prompt code, ưu tiên logic thuần, quyết định rõ ràng, và guard chống regression cho auth, prompt, và try-on flow.

## Verification

- Sau khi sửa, chạy verify phù hợp với phạm vi thay đổi: syntax check, test mục tiêu, hoặc smoke check gần nhất.
- Nếu không verify được, nói rõ phần gì chưa chạy và vì sao.
