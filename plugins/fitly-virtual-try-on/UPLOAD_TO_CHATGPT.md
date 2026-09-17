# Tải Fitly lên ChatGPT

## Gói nên dùng

- `fitly-try-on-skill.zip`: skill độc lập, có `SKILL.md` ở thư mục gốc của ZIP.
- `fitly-virtual-try-on-plugin.zip`: plugin portable chứa skill, phù hợp để phân phối cho ChatGPT trên web, desktop và mobile.

## Trên điện thoại

ChatGPT mobile không cài trực tiếp một skill local. Theo tài liệu OpenAI, skill độc lập hiện dành cho ChatGPT desktop, Codex CLI và IDE; skill được đóng trong plugin mới dùng được trên ChatGPT mobile.

Vì vậy:

1. Dùng `fitly-virtual-try-on-plugin.zip` để đưa plugin vào quy trình kiểm thử hoặc xuất bản plugin.
2. Sau khi plugin được cài hoặc xuất bản cho tài khoản/workspace, mở ChatGPT trên điện thoại.
3. Chọn `Fitly Virtual Try-On`, tải một ảnh người và ít nhất một ảnh trang phục.
4. Nhắn: `Thử các món này lên ảnh của tôi. Giữ nguyên khuôn mặt và cơ thể, chỉ đổi quần áo.`

Nếu tài khoản chưa có giao diện cài plugin từ gói ZIP, cần cài qua marketplace trên ChatGPT desktop hoặc xuất bản plugin cho workspace/universal directory trước. Việc chỉ gửi ZIP như tệp đính kèm trong một chat không tự cài skill.

## Tài liệu chính thức

- https://learn.chatgpt.com/docs/build-skills
- https://developers.openai.com/plugins/build/plugins
