# Cài Fitly vào ChatGPT

## Vì sao ChatGPT báo không thấy `fitly-try-on`

Thông báo `fitly-try-on is not in the available Skill library yet` có nghĩa là skill chưa được cài hoặc chưa được xuất bản cho tài khoản/workspace của bạn. Tải ZIP xuống hoặc gửi ZIP vào một cuộc chat chỉ làm ChatGPT đọc tệp; việc đó không đăng ký skill vào thư viện. Refresh cũng không giải quyết được trước khi hoàn tất bước cài hoặc xuất bản.

## Hai gói trong repo

- `fitly-try-on-skill.zip`: skill độc lập cho các môi trường desktop/Codex hỗ trợ skill local.
- `fitly-virtual-try-on-plugin.zip`: plugin portable chứa skill để phân phối.

Đây là gói phân phối, không phải file APK hay trình cài trực tiếp trên ChatGPT mobile.

## Cài thử bằng ChatGPT desktop/Codex

Nhánh hiện tại có marketplace manifest tại `.agents/plugins/marketplace.json`.

```bash
codex plugin marketplace add dangvu008/Fitly-fn \
  --ref codex/fitly-chatgpt-plugin-mvp

codex plugin add fitly-virtual-try-on@fitly
```

Sau đó:

1. Khởi động lại ChatGPT desktop.
2. Mở Plugins Directory và chọn nguồn `Fitly`.
3. Cài hoặc bật `Fitly Virtual Try-On`.
4. Tạo cuộc chat mới.
5. Gõ `@` và chọn skill/plugin, hoặc yêu cầu thử đồ trực tiếp.

Nếu repo private, máy chạy Codex cần đăng nhập GitHub để tải repo.

## Đưa lên mobile

ChatGPT mobile không cài trực tiếp skill local hoặc ZIP private. Có hai đường hợp lệ:

1. Cài plugin bằng desktop, rồi nếu bạn là workspace admin, mở ChatGPT Plugins > Personal > menu ba chấm > Publish để xuất bản cho workspace. Sau đó mở một chat mới trên mobile.
2. Gửi plugin lên universal Plugins Directory để cài từ cả web, desktop và mobile.

Nếu chỉ có điện thoại và chưa thể xuất bản plugin, hãy dùng workflow Custom GPT/prompt trong `mobile-gpt/SETUP.md`; nó chạy bằng ChatGPT Image nhưng không xuất hiện dưới tên skill `fitly-try-on`.

## Kiểm tra sau khi cài

- Bắt đầu một cuộc chat mới; cuộc chat đang mở có thể giữ danh sách skill cũ.
- Gõ `@` và tìm `Fitly Virtual Try-On`.
- Nếu vẫn không thấy, kiểm tra plugin đã ở trạng thái installed/enabled trong Plugins Directory. Đừng chỉ gửi lại ZIP.

## Tài liệu chính thức

- https://learn.chatgpt.com/docs/build-skills
- https://developers.openai.com/plugins/build/plugins
