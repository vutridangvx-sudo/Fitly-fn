import re

with open('sidebar/index.html', 'r', encoding='utf-8') as f:
    content = f.read()

replacements = [
    (r'>Bấm vào đây, kéo thả hoặc dán URL ảnh<', r' data-i18n="upload_hint">Bấm vào đây, kéo thả hoặc dán URL ảnh<'),
    (r'>Áo Polo<', r' data-i18n="polo_shirt">Áo Polo<'),
    (r'>Quần Tây<', r' data-i18n="trousers">Quần Tây<'),
    (r'>Đổi<', r' data-i18n="change">Đổi<'),
    (r'>Kiểu tóc<', r' data-i18n="hairstyle">Kiểu tóc<'),
    (r'id="slot-dropdown-title" class="slot-dropdown-title">Áo<', r'id="slot-dropdown-title" class="slot-dropdown-title" data-i18n="top">Áo<'),
    (r'>AI tự tạo<', r' data-i18n="ai_auto_create">AI tự tạo<'),
    (r'<p>Chưa có item nào</p>', r'<p data-i18n="no_items">Chưa có item nào</p>'),
    (r'>AI tự tạo kiểu tóc<', r' data-i18n="ai_auto_create_hairstyle">AI tự tạo kiểu tóc<'),
    (r'>Thử 2 món đồ ngay<', r' data-i18n="try_items_now">Thử 2 món đồ ngay<'),
    (r'>Item đã chọn với ảnh mẫu hiện tại đã được thử rồi\. Đổi item\s*hoặc đổi mẫu để tạo kết quả mới\.<', r' data-i18n="tryon_duplicate_warning">Item đã chọn với ảnh mẫu hiện tại đã được thử rồi. Đổi item hoặc đổi mẫu để tạo kết quả mới.<'),
    (r'>Đang xử lý<', r' data-i18n="processing">Đang xử lý<'),
    (r'>Lỗi<', r' data-i18n="error">Lỗi<'),
    (r'>0 đã chọn<', r' data-i18n="selected_count">0 đã chọn<'),
    (r'>0 bộ sưu tập<', r' data-i18n="collections_count">0 bộ sưu tập<'),
    (r'>Vừa tạo<', r' data-i18n="just_created">Vừa tạo<'),
    (r'>Giữa<', r' data-i18n="center">Giữa<'),
    (r'>Đang hô biến\.\.\. ✨<', r' data-i18n="magic_loading">Đang hô biến... ✨<'),
    (r'>Chuẩn bị<', r' data-i18n="prep_stage">Chuẩn bị<'),
    (r'>Gửi ảnh<', r' data-i18n="send_stage">Gửi ảnh<'),
    (r'>Tạo ảnh<', r' data-i18n="gen_stage">Tạo ảnh<'),
    (r'>Hoàn tất<', r' data-i18n="finish_stage">Hoàn tất<'),
    (r'>Đang chuẩn bị ảnh và yêu cầu chỉnh đồ\.<', r' data-i18n="loading_stage_note">Đang chuẩn bị ảnh và yêu cầu chỉnh đồ.<'),
    (r'>💡 AI đang thử đồ cho bạn đó!<', r' data-i18n="loading_tip">💡 AI đang thử đồ cho bạn đó!<'),
    (r'>Dừng thử đồ<', r' data-i18n="stop_tryon">Dừng thử đồ<'),
    (r'>Thành công! ✨<', r' data-i18n="success_title">Thành công! ✨<'),
    (r'>Outfit này trông tuyệt vời!<', r' data-i18n="success_desc">Outfit này trông tuyệt vời!<'),
    (r'>Xem kết quả<', r' data-i18n="view_result">Xem kết quả<'),
    (r'>AI không thể xử lý ảnh này được\.<', r' data-i18n="error_desc">AI không thể xử lý ảnh này được.<')
]

for old, new in replacements:
    content = re.sub(old, new, content)

with open('sidebar/index.html', 'w', encoding='utf-8') as f:
    f.write(content)

print("Patched sidebar/index.html")
