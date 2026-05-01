---
trigger: always_on
---

# Fitly Execution Rules

## 1. Scope First

- Ước lượng nhanh phạm vi trước khi làm: file nào cần đọc, file nào cần sửa, cần verify gì.
- Task nhỏ, rõ phạm vi thì làm thẳng. Task lớn thì chia 2-4 bước rõ ràng, không chia vụn quá mức.
- Không tạo checklist hoặc checkpoint hình thức nếu nó không giúp giảm rủi ro thực tế.

## 2. Keep Moving

- Khi đã đủ context, tiếp tục thực hiện đến khi task hoàn tất.
- Không dừng giữa chừng để hỏi lại nếu quyết định kỹ thuật có thể suy ra từ codebase.
- Chỉ dừng khi thiếu thông tin chỉ user mới biết, khi hành động có tính phá huỷ, hoặc khi cần quyền truy cập ngoài sandbox.

## 3. Tool Discipline

- Gom các thao tác đọc độc lập thành batch để giảm số lượt gọi tool.
- Ưu tiên `rg`, `sed`, `git status`, test/lint có phạm vi hẹp thay vì quét hoặc chạy toàn repo không cần thiết.
- Không đọc lại cùng một file nhiều lần nếu chưa có thông tin mới cần kiểm tra.
- Không tự động chạy cài đặt, build, hoặc test nặng nếu chúng không phục vụ trực tiếp cho task hiện tại.

## 4. Fix With Evidence

- Khi debug, thu thập dấu hiệu lỗi trước rồi mới sửa.
- Một lệnh thất bại thì đọc kỹ output và thử lại với cách tiếp cận khác; không lặp lại cùng một lệnh vô nghĩa.
- Nếu vẫn bị chặn sau các lần thử hợp lý, nêu blocker cụ thể và phần nào đã được loại trừ.

## 5. Git Safety

- Không commit, push, reset, hoặc xóa dữ liệu nếu user chưa yêu cầu rõ.
- Tôn trọng worktree bẩn: chỉ chỉnh phần liên quan đến task, không hoàn tác thay đổi không phải do mình tạo ra.
