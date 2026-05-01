# Antigravity Multi-Model Launcher

Tài liệu này mô tả cách vận hành nhiều cửa sổ Antigravity với nhiều model khác nhau mà không để các chat tranh nhau cùng một model state.

## Mục tiêu

- Tách `Opus`, `Sonnet`, `Gemini` thành 3 profile riêng.
- Tách mỗi profile sang một git worktree riêng để profile state không bị buộc vào cùng một workspace path.
- Luôn mở Antigravity qua launcher thay vì mở repo bằng cửa sổ mặc định.

## Thành phần

- `scripts/antigravity/bootstrap-worktrees.sh [repo_root]`
- `scripts/antigravity/open-multi-model.sh [repo_root]`

Hai script đều tự resolve `git root` từ path bạn truyền vào. Nếu không truyền tham số, chúng dùng thư mục hiện tại.

## Chính sách cố định của v1

- Profile `Opus` dùng worktree `../virtual-tryon-opus`
- Profile `Sonnet` dùng worktree `../virtual-tryon-sonnet`
- Profile `Gemini` dùng worktree `../virtual-tryon-gemini`
- Branch tương ứng:
  - `antigravity/opus`
  - `antigravity/sonnet`
  - `antigravity/gemini`

Launcher sẽ fail nếu mapping này bị lệch.

## One-Time Setup

1. Tạo hoặc kiểm tra worktree:

```bash
bash scripts/antigravity/bootstrap-worktrees.sh
```

2. Mở 3 cửa sổ Antigravity:

```bash
bash scripts/antigravity/open-multi-model.sh
```

3. Trong từng cửa sổ, chọn model đúng với profile:
   - `Opus` chọn model Opus
   - `Sonnet` chọn model Sonnet
   - `Gemini` chọn model Gemini

`--profile` của Antigravity sẽ tự tạo profile rỗng nếu profile chưa tồn tại.

## Daily Workflow

Mỗi lần bắt đầu làm việc:

```bash
bash scripts/antigravity/open-multi-model.sh
```

Không mở repo này bằng cửa sổ Antigravity mặc định nếu bạn muốn giữ isolation theo profile.

## Lưu ý quan trọng

- `git worktree` chỉ lấy từ commit `HEAD` hiện tại. Các thay đổi chưa commit ở worktree gốc sẽ không tự xuất hiện ở 3 worktree mới.
- Nếu cần cùng một thay đổi ở nhiều cửa sổ, hãy commit trước rồi merge/cherry-pick/sync sang các branch `antigravity/*`.
- Script bootstrap không sửa branch hiện tại của worktree gốc. Nó chỉ tạo branch mới khi cần.
- Launcher chỉ validate và mở app. Nó không chỉnh model trong UI và không sửa file cấu hình nội bộ của Antigravity.
- `MCP` vẫn có thể dùng như tool phụ, nhưng không thay thế model nền của chat.

## Override đường dẫn Antigravity

Nếu Antigravity không nằm ở một trong các vị trí mặc định, export biến môi trường:

```bash
export ANTIGRAVITY_APP="/path/to/Antigravity.app"
bash scripts/antigravity/open-multi-model.sh
```

## Dry Run Launcher

Để kiểm tra command mà không mở app:

```bash
DRY_RUN=1 bash scripts/antigravity/open-multi-model.sh
```

## Xử lý lỗi thường gặp

### 1. `Missing worktree directory`

Chạy lại bootstrap:

```bash
bash scripts/antigravity/bootstrap-worktrees.sh
```

### 2. `Path already exists but is not a registered worktree`

Path đích đã tồn tại nhưng không thuộc `git worktree`. Cần dọn path đó hoặc đổi sang layout khác trước khi bootstrap lại.

### 3. `ANTIGRAVITY_APP does not exist`

Đường dẫn app override sai. Kiểm tra lại `.app` path rồi export lại `ANTIGRAVITY_APP`.

### 4. Worktree mở đúng nhưng model vẫn bị dùng chung

Thử lại theo thứ tự:

1. Đảm bảo từng cửa sổ đang mở đúng profile, không phải `Default`.
2. Đảm bảo từng cửa sổ đang mở đúng worktree `virtual-tryon-opus|sonnet|gemini`.
3. Đóng hết Antigravity, mở lại bằng launcher.
4. Nếu vẫn còn rò state, bước tiếp theo là tách thêm bằng `--user-data-dir`, nhưng đó không nằm trong phạm vi v1 này.
