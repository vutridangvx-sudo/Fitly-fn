# Thiết lập Fitly trên mobile

## Cách nhanh nhất: dùng ngay trong một chat

1. Mở ChatGPT trên Android hoặc iPhone.
2. Tạo chat mới có hỗ trợ tạo/chỉnh sửa ảnh.
3. Gửi cùng lúc:
   - một ảnh rõ người cần thử đồ;
   - một hoặc nhiều ảnh quần áo;
   - prompt bên dưới.

```text
Hãy thử các món đồ tham chiếu lên người trong ảnh bằng chỉnh sửa ảnh chân thực.

Ảnh người là nguồn duy nhất cho khuôn mặt, màu da, tuổi, tóc, cơ thể, tư thế, góc máy, ánh sáng và nền. Ảnh quần áo chỉ là tham chiếu trang phục; không sao chép người mẫu, khuôn mặt, cơ thể, tay, tư thế hay nền từ ảnh quần áo.

Chỉ thay vùng trang phục được yêu cầu. Giữ nguyên nhận dạng và tỷ lệ cơ thể. Giữ đúng màu, chất liệu, hoa văn, logo, đường may, phom, độ rộng, chiều dài và thứ tự lớp của từng món. Tạo nếp vải, độ căng, che khuất và bóng đổ tự nhiên. Không làm đẹp, làm gầy, đổi giới tính biểu hiện hay thay đổi tuổi nếu tôi không yêu cầu.

Nếu các món đồ xung đột cùng một vị trí, chỉ hỏi tôi một câu ngắn. Nếu đầu vào đã rõ, hãy tạo ảnh ngay. Sau khi tạo, kiểm tra lỗi nhận dạng, cơ thể, trang phục, layer và giải phẫu; chỉ sửa thêm tối đa một lần nếu có lỗi rõ ràng. Trả ảnh trước, ghi chú thật ngắn sau.
```

## Cách ổn định hơn: tạo Custom GPT một lần

Việc cấu hình ban đầu đáng tin cậy nhất trên trình duyệt web. Nếu chỉ có điện thoại, thử mở `chatgpt.com` trong Chrome/Safari và bật chế độ trang web cho máy tính; giao diện có thể khác theo gói và tài khoản. Sau khi tạo xong, Custom GPT có thể được mở và sử dụng lại trong ứng dụng ChatGPT trên điện thoại.

Cấu hình:

- **Name:** Fitly Virtual Try-On
- **Description:** Thử quần áo lên ảnh, giữ nguyên nhận dạng và phom dáng.
- **Instructions:** dán toàn bộ nội dung của [INSTRUCTIONS.md](INSTRUCTIONS.md).
- **Image generation:** bật.
- **Web browsing / Code interpreter:** không bắt buộc cho MVP này.
- **Conversation starters:** dùng các câu trong [CONFIG.example.json](CONFIG.example.json).

## Cách dùng

1. Mở Fitly Virtual Try-On trong ứng dụng ChatGPT.
2. Đính kèm một ảnh người và một hoặc nhiều ảnh trang phục.
3. Nhắn: `Thử các món này lên ảnh của tôi. Giữ nguyên khuôn mặt và cơ thể, chỉ đổi quần áo.`
4. Nếu có hai món cùng vị trí, trả lời câu hỏi chọn/layer; nếu không, GPT sẽ tạo ảnh ngay.

## Phạm vi và riêng tư

- Bản mobile này dùng khả năng tạo ảnh của ChatGPT; chưa gọi Supabase hay Fitly backend.
- Không dùng gem, tủ đồ, lịch sử Fitly hoặc đăng nhập Fitly.
- Chỉ tải ảnh của người khác khi bạn có quyền sử dụng ảnh đó.
- Không đặt JWT, service-role key hoặc bí mật Supabase vào Instructions.

## Khi cần tích hợp Fitly thật

Để đồng bộ tài khoản, tủ đồ, gem và `process-tryon`, triển khai một remote MCP server tại URL HTTPS công khai kết thúc bằng `/mcp`, dùng OAuth cho từng người dùng, rồi kết nối plugin trong ChatGPT Developer Mode trên web. Cloudflare chỉ cần cho lộ trình backend này, không cần cho bản thử ảnh native trên mobile.

Tài liệu chính thức:

- [ChatGPT Developer mode](https://developers.openai.com/api/docs/guides/developer-mode)
- [MCP server and UI quickstart](https://developers.openai.com/plugins/build/app-quickstart)
- [Plugin troubleshooting, including mobile layout](https://developers.openai.com/plugins/deploy/troubleshooting)
