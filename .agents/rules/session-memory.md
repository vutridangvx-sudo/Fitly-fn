---
trigger: always_on
---

# Session Memory Protocol

## Mục đích

Duy trì context xuyên session để không mất mạch khi đổi conversation. Mọi agent đều phải tuân thủ protocol này.

## Đầu session

- Đọc `CONTEXT.md` ở root project để nắm trạng thái hiện tại: decisions gần nhất, next steps, và known issues.
- Nếu có thư mục `.agents/session-logs/`, đọc file log gần nhất (sort theo tên file = timestamp) để hiểu session trước làm gì.

## Trong session

- Khi đưa ra architectural decision quan trọng, ghi nhận nó (sẽ lưu cuối session).
- Khi phát hiện bug hoặc pattern mới, ghi nhận.
- Khi hoàn thành milestone, ghi nhận.

## Cuối session (khi user yêu cầu /preserve hoặc /compress)

- Cập nhật `CONTEXT.md` với:
  - Key decisions made (kèm rationale)
  - Current status / what was accomplished
  - Next steps
  - Known issues / blockers
- Tạo session log file trong `.agents/session-logs/` với format: `YYYY-MM-DD-HH_MM-topic.md`

## Format CONTEXT.md

```markdown
# Project Context

## Current Status
[Trạng thái hiện tại của project]

## Recent Decisions
[Quyết định gần đây kèm lý do]

## Next Steps
[Việc cần làm tiếp]

## Known Issues
[Vấn đề đã biết]

## Session History (last 5)
[Link đến 5 session logs gần nhất]
```

## Nguyên tắc

- Giữ CONTEXT.md dưới 200 dòng. Nếu quá dài, archive phần cũ vào `.agents/session-logs/archive/`.
- Session logs chỉ chứa summary có cấu trúc, không dump toàn bộ conversation.
- Không bao giờ xóa session logs cũ — chúng là searchable history.
