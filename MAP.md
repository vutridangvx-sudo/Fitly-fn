# Fitly — Codebase Map

> Chrome Extension v1.1.15 · Manifest V3 · Virtual Try-On
> Cập nhật: 2026-09-30

---

## 1. Các module/folder chính

| Folder/File | Vai trò |
|---|---|
| `service_worker.js` | Entry point của extension — bootstrap toàn bộ background, route messages, xử lý context menu clicks, region capture |
| `background/` | Tập hợp các handler & service chạy trong Service Worker: auth, wardrobe, try-on, sync, payment |
| `content_scripts/` | Scripts inject vào trang web: phát hiện ảnh thời trang, hover button, floating popup kết quả, region capture |
| `sidebar/` | UI panel chính (HTML + JS modules): wardrobe, try-on workflow, outfit gallery, auth, settings |
| `sidebar/modules/` | 33 module JS của sidebar — mỗi file quản lý một màn hình hoặc modal cụ thể |
| `popup/` | Popup nhỏ khi click icon extension (popup.html + popup.js) và result-popup.html |
| `lib/` | Shared libraries dùng chung giữa sidebar và content scripts: i18n, Supabase client, icons, validator |
| `lib/locales/` | 9 file ngôn ngữ (en, vi, ja, ko, zh, th, id, es, fr) — được load vào trang qua manifest |
| `extension/config.js` | Khởi tạo Supabase client dùng chung cho toàn bộ background modules |
| `supabase/` | Backend: 13 Edge Functions (Deno) + `functions/lib` shared, 24 DB migrations, RLS policies, Polar payment setup |
| `supabase/functions/` | Edge Functions: process-tryon, upload-image, check-and-deduct-gems, polar-webhook, v.v. |
| `supabase/migrations/` | Lịch sử schema DB — từ initial schema đến rate limits, refund reports |
| `tests/` | ~75 unit test files (Vitest + Playwright e2e) bao gồm unit tests cho từng module |
| `control-server/` | Local dev server phục vụ automation / test harness cho try-on pipeline |
| `web/` | Landing page `index.html` cho fitly.app (standalone, không phải extension) |
| `_locales/` | Chrome extension i18n manifest strings (`__MSG_extension_name__`, v.v.) |
| `assets/` | Ảnh/icon tĩnh của extension |
| `docs/` | Tài liệu nội bộ (getting-started, v.v.) |
| `plans/` | Spec và planning docs cho các feature |
| `.agents/` | Workflow và session log của AI agents (compress/resume/review) |

---

## 2. Luồng chính của app

### Luồng A: Hover-click "Try On" trên trang web

```
User hover vào ảnh sản phẩm trên web
  → content_scripts/detect_fashion_page.js          # phát hiện trang fashion
    → gửi INJECT_FASHION_SCRIPTS → service_worker.js
      → inject: strategies/platform_detector.js
                strategies/semantic_analyzer.js
                strategies/visual_heuristic.js
                detect_clothing_image.js
                image_detection_orchestrator.js
                extract_product_metadata.js
                inject_image_hover_button.js          # render nút Try On trên ảnh

User click nút "Try On"
  → inject_image_hover_button.js sends CONTEXT_TRYON_IMAGE
    → service_worker.js
      → chrome.sidePanel.open() [NGAY LẬP TỨC - giữ user gesture]
      → background/context_menus.js::handleContextTryonImage()
        → lưu pending_clothing_image vào chrome.storage.session
        → gửi CAPTURE_IMAGE + SHOW_PENDING_CLOTHING đến sidebar

Sidebar nhận được
  → sidebar/modules/message_listener.js             # lắng nghe CAPTURE_IMAGE
    → sidebar/modules/handle_upload_clothing_modal.js  # hiển thị modal upload
      → sidebar/modules/validate_clothing_image_quality.js  # kiểm tra chất lượng ảnh
        → sidebar/modules/quick_category_picker.js   # chọn category (nếu cần)
```

### Luồng B: Thực hiện Try On

### Try-on chính

User bam Try On trong sidebar -> `sidebar/modules/handle_tryon_processing.js` resolve `tryOnMode` (qua ham `resolveTryOnMode()`): neu item duoc danh dau `full_outfit` hoac `transferMode='full_outfit'` thi mode = `copy_outfit`, con lai = `style_items` -> validate model/clothing/gems va dedupe -> `chrome.runtime.sendMessage({ type: 'PROCESS_TRYON', tryOnMode })` -> `background/message_routing.js` route vao `background/process_tryon.js` -> `resolve_tryon_auth.js` lay auth/demo/guest mode -> `image_compressor.js` nen anh -> `call_edge_with_retry.js` goi Supabase Edge Function voi tham so `tryon_mode` -> `supabase/functions/process-tryon/index.ts` xu ly auth, rate limit, cache, prompt (`copy_outfit` dung `TRYON_OUTFIT_PROMPT` (full outfit transfer) thay vi `TRYON_PROMPT` (individual items)), AI provider, guards va persist -> response quay lai `process_tryon.js` -> `upload_tryon_result.js` co the upload/persist ket qua -> sidebar `handle_tryon_processing.js` them result vao UI va cap nhat gems.

**tryOnMode routing summary:**
- `style_items` (default): ghep tung mon do len nguoi, dung `TRYON_PROMPT`.
- `copy_outfit`: copy toan bo outfit tu anh tham chieu (hat, giay, phu kien), dung `TRYON_OUTFIT_PROMPT`. Auto-detect khi item category = `outfit` hoac user chon "Full Outfit" trong `validate_clothing_image_quality.js`.

Nhận kết quả
  → service_worker.js gửi TRYON_RESULT đến sidebar
    → sidebar/modules/message_listener.js
      → sidebar/modules/render_gallery_and_results.js  # render thumbnail
        → sidebar/modules/handle_result_actions.js    # save, share, lightbox

### Luồng C: Region Capture (chụp vùng trang)

```
User click "Capture Region" (context menu / hover button)
  → service_worker.js inject content_scripts/region_capture_mode.js
    → user vẽ vùng chọn trên trang
      → gửi CAPTURE_REGION → service_worker.js
        → chrome.tabs.captureVisibleTab()
        → background/crop_screenshot.js              # crop theo tọa độ
        → lưu pending_clothing_image
        → mở sidePanel → luồng tiếp tục như Luồng A
```

### Luồng D: Auth (Email / Google)

```
User chưa login → sidebar hiển thị auth section
  → sidebar/modules/manage_auth_and_profile.js
    → gửi GOOGLE_SIGN_IN hoặc EMAIL_LOGIN
      → service_worker.js → message_routing.js
        → background/auth_handlers.js
          → background/auth_state_manager.js         # quản lý JWT, refresh token
          → background/auth_social.js / auth_email.js
          → lib/supabase_service.js / extension/config.js (Supabase client)
        → lưu session vào chrome.storage.local
        → updateCachedAuthState() → thông báo sidebar
```

### Luồng E: Wardrobe Management

```
User mở Wardrobe tab
  → sidebar/modules/manage_wardrobe_page.js
    → gửi GET_WARDROBE → service_worker.js
      → background/wardrobe_manager.js               # CRUD wardrobe items
        → extension/config.js (Supabase)             # query DB

Upload item mới
  → sidebar/modules/handle_upload_clothing_modal.js
    → image_compressor.js (background)               # nén ảnh
    → gửi UPLOAD_CLOTHING_TO_WARDROBE
      → background/wardrobe_manager.js
        → supabase/functions/add-wardrobe-with-quota/  # kiểm tra quota
```

---

## 3. Files được gọi nhiều nhất (Core)

Được xác định từ số lượng `import` trong toàn bộ `background/` và `service_worker.js`.

### Background Layer (ES Modules)

| File | Import count | Vai trò |
|---|---|---|
| `background/ENVIRONMENT_CONFIG.js` | **19** | Feature flags, env vars, demo state — mọi module đều dùng |
| `background/debug_logger.js` | **18** | Logging wrapper dùng bởi 17 background modules |
| `background/auth_state_manager.js` | **17** | JWT, token refresh, session restore — trái tim của auth |
| `background/auth_handlers.js` | **7** | Xử lý login/logout/register, được dùng bởi message_routing + process flows |
| `background/image_compressor.js` | **5** | Nén ảnh, tạo thumbnail, hash — dùng ở wardrobe, tryon, recent |
| `background/wardrobe_manager.js` | **3** | CRUD wardrobe — dùng bởi context_menus, message_routing, process_tryon |
| `background/recent_clothing_manager.js` | **3** | Lịch sử quần áo gần đây — dùng bởi wardrobe + message_routing |
| `background/outfit_manager.js` | **3** | CRUD outfits — dùng bởi context_menus, message_routing, cloud_sync |
| `background/cloud_sync.js` | **4** | Sync dữ liệu lên Supabase — được start/stop theo auth state |
| `background/process_tryon.js` | **4** | Orchestrate toàn bộ AI try-on pipeline |
| `extension/config.js` (Supabase client) | **13** | Supabase client dùng bởi 13 background modules |

### Sidebar Layer (loaded via `<script>` trong index.html)

Tất cả 33 modules trong `sidebar/modules/` đều được load. Modules quan trọng nhất:

| File | Kích thước | Vai trò |
|---|---|---|
| `manage_outfit_detail.js` | **117 KB** | Màn hình chi tiết outfit — phức tạp nhất |
| `handle_tryon_processing.js` | **61 KB** | Điều phối try-on flow phía sidebar |
| `manage_auth_and_profile.js` | **75 KB** | Toàn bộ auth UI và profile management |
| `manage_selected_clothing_items.js` | **77 KB** | Quản lý clothing items đã chọn |
| `manage_wardrobe_page.js` | **72 KB** | UI wardrobe chính |
| `validate_clothing_image_quality.js` | **49 KB** | Kiểm tra chất lượng ảnh đầu vào |
| `setup_event_listeners_and_drag_drop.js` | **43 KB** | Gắn toàn bộ event listeners và drag-drop |
| `manage_outfit_slots.js` | **37 KB** | Quản lý outfit slots (mix & match) |
| `handle_upload_clothing_modal.js` | **36 KB** | Modal upload clothing |
| `state_and_config.js` | **7.8 KB** | Global state + i18n helpers — mọi module sidebar đều phụ thuộc |
| `message_listener.js` | **19 KB** | Nhận tất cả messages từ service worker |

#### Các module sidebar còn lại (tra nhanh theo tên)

| File | Vai trò |
|---|---|
| `collection_picker.js` | Modal chọn collection để thêm item |
| `compare_outfit_side_by_side.js` | So sánh 2 outfit side-by-side (drag & drop, carousel, share) |
| `confirm_dialog.js` | Dialog xác nhận thay thế `window.confirm()` |
| `handle_add_wardrobe_modal.js` | Modal xác nhận + chọn category khi thêm vào tủ đồ từ context menu |
| `image_crop_modal.js` | Modal crop vùng ảnh khi ảnh quá phức tạp |
| `image_lightbox.js` | Lightbox phóng to kết quả (zoom, pan, phím tắt) |
| `manage_all_outfits_page.js` | Màn hình "All Outfits" — grid, filter, select, compare, lookbook |
| `manage_gems_and_language_panel.js` | Panel mua Gems + đổi ngôn ngữ |
| `manage_help_page.js` | Help page + FAQ accordion |
| `manage_lookbook_editor_v2.js` | Lookbook Editor v2 (text layer, sticker, background, export PNG) |
| `manage_provider_settings.js` | UI + logic AI Provider Settings |
| `manage_share_lookbook.js` | Chia sẻ Lookbook — outfit swap, text, social share, canvas export |
| `manage_user_models.js` | Ảnh model của user — load, render, add, delete, set default |
| `outfit_history.js` | Outfit history — persistence, CRUD, render danh sách |
| `overlay_helpers.js` | Loading/error/success overlay, toast |
| `page_image_picker.js` | Chọn ảnh từ trang web đang mở (bỏ qua các trang bị hạn chế) |
| `privacy_consent_manager.js` | Consent upload ảnh sinh trắc học (GDPR Art.9) |
| `purchase_gems_handler.js` | Mua Gems qua Polar.sh, đồng bộ tiền tệ theo ngôn ngữ |
| `share_result_modal.js` | Modal share mạng xã hội thay `navigator.share` |

### Content Scripts (luôn inject vào mọi trang)

| File | Vai trò |
|---|---|
| `inject_sidebar.js` | Mount sidebar panel, handle sidebar messages |
| `detect_fashion_page.js` | Phát hiện trang thời trang, trigger lazy inject |
| `floating_result_popup.js` | Popup nổi hiển thị kết quả try-on |
| `google_login_overlay.js` | Overlay đăng nhập Google |
| `lib/i18n.js` | i18n engine, load trước mọi script khác |

---

## 4. Files có thể là dead code

Những files không được file nào khác `import` hoặc reference.

### Xác nhận là dead code / dev-only

| File | Lý do |
|---|---|
| `background/call_gemini_direct.js` | **DEV/TESTING ONLY** (header file tự ghi chú rõ), không được import trong production runtime. Tuy nhiên đây là file có logic đầy đủ: auto-discover Gemini image models, smart fallback, cache working model 30 phút. Vừa được cập nhật thêm `TRYON_OUTFIT_PROMPT` và routing `tryOnMode === 'copy_outfit'` (diff 2026-05-19). Có thể dùng để test trực tiếp Gemini API mà không cần Edge Function/auth/gems. |
| `background/detect_api_environment_and_port.js` | Không được import bởi bất kỳ file nào — chức năng có thể đã được inline vào `ENVIRONMENT_CONFIG.js` |
| `background/plugin_loader.js` | Skeleton class chưa hoàn thiện — hàm `listPluginDirectories()` trả về `[]` cứng, không có plugin path thực. Không được import |
| `background/plugin_registry.js` | Cùng nhóm với `plugin_loader.js` — không được import |

### Nghi ngờ / cần xem xét

| File | Lý do nghi ngờ |
|---|---|
| `fix_studio_page.mjs` (root) | Script fix one-time (20KB) ở root — không có reference trong package.json scripts |
| `fix_missing_i18n.py` (root) | Script Python utility — không liên quan đến runtime |
| `find_untranslated.py` (root) | Script Python utility — không liên quan đến runtime |
| `patch_html.py` (root) | Script Python utility — không liên quan đến runtime |
| `web/index.html` | Landing page độc lập, không phải một phần của extension |
| `control-server/` | Dev/test harness — không phải extension code |

### Files trong sidebar không load trong index.html

Tất cả 33 modules trong `sidebar/modules/` **đều được load** trong `sidebar/index.html` — không có dead code ở sidebar layer.

---

## 5. Sơ đồ phụ thuộc tổng quan

```
manifest.json
├── service_worker.js (Entry Point)
│   ├── background/message_routing.js ──→ tất cả handlers
│   ├── background/context_menus.js
│   ├── background/auth_state_manager.js ← được import nhiều nhất (17x)
│   ├── background/ENVIRONMENT_CONFIG.js ← được import nhiều nhất (19x)
│   ├── background/debug_logger.js       ← được import nhiều nhất (18x)
│   └── extension/config.js (Supabase)  ← được import nhiều nhất (13x)
│
├── sidebar/index.html
│   ├── lib/i18n.js + lib/locales/*.js
│   ├── lib/supabase_service.js
│   ├── sidebar/modules/state_and_config.js  ← foundation của sidebar
│   ├── sidebar/modules/message_listener.js  ← bridge SW ↔ UI
│   ├── sidebar/modules/handle_tryon_processing.js
│   └── ... (29 modules khác)
│
├── content_scripts/ (inject vào mọi trang)
│   ├── lib/i18n.js + lib/locales/*.js  [injected first]
│   ├── inject_sidebar.js
│   ├── floating_result_popup.js
│   ├── google_login_overlay.js
│   └── detect_fashion_page.js          ← trigger lazy inject
│       └── [lazy] inject_image_hover_button.js + strategies/*
│
└── popup/popup.html (khi click icon extension)
    └── popup/popup.js
```

---

*MAP.md — phân tích tĩnh, không sửa code. Dead code cần xác nhận thêm trước khi xóa.*
