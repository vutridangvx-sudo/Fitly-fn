# Fitly Debug Rules

> Áp dụng theo ngữ cảnh. Không ép mọi lỗi đi qua cùng một workflow.

## 1. Data Before Fix

- Lấy ít nhất một tín hiệu lỗi cụ thể trước khi sửa: message, stack, HTTP status, `chrome.runtime.lastError`, hoặc bước tái hiện.
- Trả lời trước câu hỏi: lỗi nằm ở browser/UI, extension runtime, network, Supabase gateway, hay Edge Function code.

## 2. Map The Failure Layer

| Dấu hiệu | Layer ưu tiên kiểm tra |
|---|---|
| `401` / `403` từ Supabase | Auth / Gateway / JWT |
| JSON lỗi từ function hoặc `5xx` | Edge Function code |
| CORS / request bị chặn / fetch fail | Browser / request construction |
| `chrome.runtime.lastError`, service worker chết, message timeout | Extension runtime |
| UI không render đúng, state rỗng, bubble/history sai | Client state / DOM |

Không sửa sai layer chỉ vì đó là nơi dễ đụng nhất.

## 3. Use The Right Workflow

- Auth, token, refresh, `401`, `403`: xem `.agents/workflows/debug-auth.md`
- Edge Function `500`, timeout, output sai: xem `.agents/workflows/debug-edge-function.md`
- Sidebar, popup, content script, service worker: xem `.agents/workflows/debug-extension.md`

Workflow là điểm bắt đầu. Chỉ đi sâu thêm khi lỗi thực tế yêu cầu.

## 4. JWT Checks Are Conditional

Chỉ chạy chuỗi decode JWT khi lỗi có dấu hiệu auth:

1. Decode header để xem `alg`
2. Decode payload để xem `sub`, `exp`, TTL
3. So sánh với loại token/header đang gửi
4. Kết luận lỗi do token, gateway verify, hay function logic

Nếu lỗi là UI, DOM, storage, layout, hoặc extension runtime thì bỏ qua các bước JWT này.

## 5. Supabase Deploy Guidance

Với các Edge Function của Fitly tự xác thực user trong code, ưu tiên deploy bằng:

```bash
npx -y supabase functions deploy <name> --no-verify-jwt --project-ref lluidqwmyxuonvmcansp
```

Chỉ dùng rule này khi thực sự đang làm việc với deploy/auth contract của function. Không dùng như phản xạ cho mọi bug.

## 6. Fix Only After Narrowing The Cause

- Loại trừ nguyên nhân theo dấu hiệu thật, không đoán.
- Chỉ sửa sau khi đã thu hẹp được lớp lỗi và có giả thuyết kiểm chứng được.
- Sau khi sửa, verify lại đúng bề mặt vừa thay đổi.
