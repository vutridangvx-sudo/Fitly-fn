# Wardrobe Manager - Performance Optimization Plan

## Tổng quan vấn đề

Trang Wardrobe trong Fitly extension bị **lag/chậm** khi có nhiều items do:
- Full DOM re-render mỗi lần thay đổi (filter, sort, favorite, delete)
- Không có virtual scrolling — render tất cả items cùng lúc
- Image error retry cascade (4 tầng retry/image)
- Synchronous dedup O(n) trước mỗi render
- `chrome.storage.local` serialize toàn bộ wardrobe array mỗi lần write

## Kiến trúc hiện tại

```mermaid
flowchart TD
    A[User Action] --> B[renderWardrobeGrid]
    B --> C[Filter state.recentClothing]
    C --> D[Sort by date + favorites]
    D --> E[Dedup by id/url/origUrl/srcUrl]
    E --> F[innerHTML = items.map - HTML string -]
    F --> G[Re-attach ALL img error handlers]
    G --> H[Grid visible]
    
    I[Quick Carousel] --> J[renderQuickWardrobeCarousel]
    J --> K[innerHTML = 20 items]
    K --> L[forEach: attach click/hover/delete listeners]
```

## Files liên quan

| File | Dòng | Vai trò |
|------|------|---------|
| [`manage_wardrobe_page.js`](sidebar/modules/manage_wardrobe_page.js) | 1505 | UI rendering, grid, carousel, event handlers |
| [`background/wardrobe_manager.js`](background/wardrobe_manager.js) | 956 | CRUD operations, storage, dedup |
| [`sidebar/wardrobe_manager.js`](sidebar/wardrobe_manager.js) | 574 | Supabase API layer |
| [`image_cache_db.js`](sidebar/image_cache_db.js) | 313 | IndexedDB image cache |
| [`storage_quota_manager.js`](background/storage_quota_manager.js) | 205 | chrome.storage quota management |
| [`wardrobe.css`](sidebar/css/wardrobe.css) | 2578 | Wardrobe styles |

---

## Kế hoạch cải thiện (ưu tiên theo impact)

### 1. Virtual Scrolling cho Wardrobe Grid
**Impact: ⭐⭐⭐⭐⭐ | Risk: Medium**

**Vấn đề:** [`renderWardrobeGrid()`](sidebar/modules/manage_wardrobe_page.js:615) render TẤT CẢ items vào DOM cùng lúc. Với 100+ items, mỗi item có ~60 dòng HTML phức tạp (buttons, badges, overlays), trình duyệt phải layout/paint hàng nghìn DOM nodes.

**Giải pháp:** Implement lightweight virtual scroll:
- Chỉ render items đang visible trong viewport + buffer (ví dụ 2 rows trên/dưới)
- Dùng container có `height` = tổng chiều cao ước tính của tất cả items
- Khi scroll, chỉ thay đổi items trong viewport
- Giữ CSS grid layout hiện tại

**Chi tiết kỹ thuật:**
- Tạo helper class `VirtualGrid` trong file mới [`sidebar/modules/virtual_grid.js`](sidebar/modules/virtual_grid.js)
- Mỗi item card có chiều cao cố định (~200px) → dễ tính toán
- Render ~20-30 items thay vì toàn bộ
- Sử dụng `requestAnimationFrame` để debounce scroll handler

**Files cần sửa:**
- [`sidebar/modules/manage_wardrobe_page.js`](sidebar/modules/manage_wardrobe_page.js) — thay `renderWardrobeGrid()` dùng VirtualGrid
- [`sidebar/css/wardrobe.css`](sidebar/css/wardrobe.css) — thêm styles cho virtual container

---

### 2. Tối ưu renderWardrobeGrid — DOM Diffing
**Impact: ⭐⭐⭐⭐ | Risk: Low**

**Vấn đề:** Mỗi lần render dùng `grid.innerHTML = ...` để destroy + rebuild toàn bộ DOM tree. Ngay cả khi chỉ thay đổi 1 item (toggle favorite), vẫn re-render ALL items.

**Giải pháp:**
- **Phase 1:** Khi chỉ thay đổi 1 item (favorite, rename, ownership), chỉ update DOM node đó thay vì full re-render
- **Phase 2:** Dùng `DocumentFragment` + key-based reconciliation cho full renders

**Files cần sửa:**
- [`sidebar/modules/manage_wardrobe_page.js`](sidebar/modules/manage_wardrobe_page.js:615) — refactor `renderWardrobeGrid()`
- [`sidebar/modules/manage_wardrobe_page.js`](sidebar/modules/manage_wardrobe_page.js:826) — `setupWardrobeGridDelegation()` cần partial update

---

### 3. Debounce Search/Filter Operations
**Impact: ⭐⭐⭐ | Risk: Low**

**Vấn đề:** [`searchInput.addEventListener('input')`](sidebar/modules/manage_wardrobe_page.js:170) gọi `renderWardrobeGrid()` trên **mỗi keystroke** — mỗi ký tự = 1 lần full re-render.

**Giải pháp:**
- Debounce search input 250ms
- Debounce sort/filter changes 100ms  

**Files cần sửa:**
- [`sidebar/modules/manage_wardrobe_page.js`](sidebar/modules/manage_wardrobe_page.js:170) — wrap render calls trong debounce

---

### 4. Intersection Observer cho Lazy Image Loading
**Impact: ⭐⭐⭐⭐ | Risk: Low**

**Vấn đề:** Tất cả `<img>` đều có `src` set ngay khi render. Dù có `loading="lazy"`, browser vẫn phải parse và queue tất cả image requests. Error handlers cũng fire ngay cho tất cả broken images.

**Giải pháp:**
- Render `<img>` với `data-src` thay vì `src`
- Dùng IntersectionObserver để chỉ set `src` khi item gần viewport
- Error retry chỉ trigger cho images đang visible

**Files cần sửa:**
- [`sidebar/modules/manage_wardrobe_page.js`](sidebar/modules/manage_wardrobe_page.js:692) — thay đổi img render
- [`sidebar/modules/manage_wardrobe_page.js`](sidebar/modules/manage_wardrobe_page.js:774) — move error handlers vào observer

---

### 5. Cache Dedup Results
**Impact: ⭐⭐⭐ | Risk: Low**

**Vấn đề:** [Dedup block](sidebar/modules/manage_wardrobe_page.js:657) chạy trên TOÀN BỘ `filteredItems` mỗi lần render — tạo `Set()`, iterate 4 fields/item. Với 200 items = 800 set lookups/render.

**Giải pháp:**
- Cache filtered + deduped results trong module-level variable
- Invalidate cache chỉ khi `state.recentClothing` thay đổi (add/delete/update)
- Filter/sort chạy trên cached deduped list

**Files cần sửa:**
- [`sidebar/modules/manage_wardrobe_page.js`](sidebar/modules/manage_wardrobe_page.js:615) — extract dedup thành cached function

---

### 6. Tối ưu Quick Carousel — Event Delegation
**Impact: ⭐⭐ | Risk: Low**

**Vấn đề:** [`renderQuickWardrobeCarousel()`](sidebar/modules/manage_wardrobe_page.js:528) dùng `forEach` để attach riêng click/mouseenter/mouseleave cho TỪNG item (20 items × 5 events = 100 listeners).

**Giải pháp:**
- Dùng event delegation trên container (giống `setupWardrobeGridDelegation()` cho grid)
- Giảm từ 100 listeners → 3-5 listeners trên container

**Files cần sửa:**
- [`sidebar/modules/manage_wardrobe_page.js`](sidebar/modules/manage_wardrobe_page.js:428) — refactor carousel event handling

---

### 7. Tối ưu Image Error Retry
**Impact: ⭐⭐⭐ | Risk: Low**

**Vấn đề:** Mỗi broken image có **4 tầng retry** cascade. Với 20 broken images = 80 async operations chạy đồng thời. Không có rate limiting.

**Giải pháp:**
- Maintain Set of known-broken URLs → skip retry cho URLs đã fail
- Rate-limit concurrent retry requests (max 3 đồng thời)
- Batch retry với `requestIdleCallback`

**Files cần sửa:**
- [`sidebar/modules/manage_wardrobe_page.js`](sidebar/modules/manage_wardrobe_page.js:774) — grid image error handlers
- [`sidebar/modules/manage_wardrobe_page.js`](sidebar/modules/manage_wardrobe_page.js:473) — carousel image error handlers

---

### 8. Tối ưu chrome.storage Writes
**Impact: ⭐⭐⭐ | Risk: Medium**

**Vấn đề:** [`quotaAwareWardrobeWrite()`](background/storage_quota_manager.js:147) serialize **toàn bộ wardrobe array** thành JSON mỗi lần write. Với 100 items (mỗi item có thumbnail base64), serialization có thể > 5MB → 500ms+ blocking.

**Giải pháp:**
- Debounce wardrobe writes — batch multiple rapid changes (favorite toggles, renames)
- Tách `demo_wardrobe` thành `wardrobe_metadata` (small, frequent writes) + `wardrobe_images` (large, rare writes)
- Sử dụng IndexedDB thay cho `chrome.storage.local` cho image data

**Files cần sửa:**
- [`background/storage_quota_manager.js`](background/storage_quota_manager.js) — add debounced write
- [`background/wardrobe_manager.js`](background/wardrobe_manager.js) — tách metadata/images

---

## Thứ tự triển khai đề xuất

```mermaid
flowchart LR
    A[3. Debounce Search] --> B[5. Cache Dedup]
    B --> C[6. Carousel Delegation]
    C --> D[4. Lazy Image Loading]
    D --> E[7. Error Retry Optimization]
    E --> F[2. DOM Diffing]
    F --> G[1. Virtual Scrolling]
    G --> H[8. Storage Optimization]
```

**Lý do thứ tự:**
1. **Debounce + Cache Dedup + Carousel** — Quick wins, ít risk, cải thiện ngay
2. **Lazy Image + Error Retry** — Giảm network/CPU load đáng kể
3. **DOM Diffing + Virtual Scroll** — Thay đổi lớn nhất, cần test kỹ
4. **Storage Optimization** — Background task, ít ảnh hưởng UX trực tiếp

---

## Metrics đo lường

Trước và sau khi optimize, đo:
- **First render time** — thời gian từ `openWardrobe()` đến grid hiển thị
- **Re-render time** — thời gian `renderWardrobeGrid()` với 50/100/200 items
- **Memory usage** — `performance.memory` hoặc Chrome DevTools Memory tab
- **Scroll jank** — FPS khi scroll qua grid (target: 60fps)
- **Search responsiveness** — thời gian từ keystroke đến UI update
