# Edge Functions Deployment Guide

## Prerequisites

1. Supabase CLI installed:
```bash
npm install -g supabase
```

2. Supabase project đã được setup (xem `supabase/README.md`)

3. Environment variables configured trong Supabase Dashboard

## Deploy Single Function

### Deploy upload-image
```bash
supabase functions deploy upload-image
```

### Deploy với custom project
```bash
supabase functions deploy upload-image --project-ref YOUR_PROJECT_REF
```

## Deploy All Functions

```bash
supabase functions deploy
```

## Gem Security Hardening (migration 021) — thứ tự deploy bắt buộc

Migration `021_harden_gem_security.sql` thu hồi quyền ghi gem của client. Deploy theo đúng thứ tự,
thử trên staging trước:

```bash
# 1. Database
supabase db push            # hoặc chạy 021_harden_gem_security.sql trong SQL Editor

# 2. Edge Functions dùng service role cho deduct/refund
supabase functions deploy process-tryon
supabase functions deploy get-tryon-status
supabase functions deploy refund-unsatisfied-tryon   # mới — nút "Không hài lòng"

# 3. Phát hành extension mới (REFUND_GEMS gọi refund-unsatisfied-tryon)
```

Extension cũ gọi trực tiếp `rpc('refund_gems_atomic')` sẽ nhận `permission denied` sau bước 1
(nút "Không hài lòng" báo lỗi, không mất gem) cho tới khi user cập nhật extension.

Sau khi apply, kiểm tra bằng JWT của một user thường (phải bị từ chối):
`PATCH /rest/v1/profiles {"gems_balance":999}`, `POST /rest/v1/rpc/add_gems`,
`POST /rest/v1/rpc/refund_gems_atomic`, `POST /rest/v1/tryon_history`, `GET /rest/v1/wardrobe_quota_status`.

## Migration 022 — hoàn tiền Polar & giá gem

```bash
supabase db push   # 022_gem_ledger_and_chargebacks.sql (sau 021)
supabase functions deploy polar-webhook create-polar-checkout check-and-deduct-gems process-tryon
```

- **Polar dashboard → Webhooks:** bật thêm event `order.refunded` và `order.updated` cho endpoint `polar-webhook`.
  Thử một đơn hoàn tiền một phần + toàn phần trên **Polar sandbox** trước: payload hoàn tiền được parse
  theo các trường `status`, `refunded_amount`, `net_amount` / `amount` / `subtotal_amount - discount_amount`.
  Nếu không xác định được số tiền, webhook bỏ qua và log `refund_amount_unknown` để xử lý thủ công.
- Số dư gem có thể âm sau khi hoàn tiền (user đã tiêu gem). User nợ không thử đồ được cho tới khi nạp thêm.
- Giá gem: server tính theo `ai_config.cost_standard` / `cost_hd`; sidebar đọc cùng giá này (cache 1h).
  Đổi giá chỉ cần cập nhật `ai_config` — không cần phát hành lại extension.
- `process-tryon` phải deploy cùng lúc với 022 (nó đọc `ai_config` bằng service role; bản cũ đọc bằng
  quyền user sẽ bị từ chối và rơi về giá mặc định 1/2 gem).

## Model sinh ảnh — Seedream (mặc định) / Gemini Flash-Lite (migration 023)

```bash
supabase db push                       # 023_add_image_model_profile.sql → mặc định 'seedream'
supabase functions deploy process-tryon
```

Chọn bộ model (không cần deploy lại):

```sql
UPDATE ai_config SET image_model_profile = 'seedream'    WHERE id = 'default'; -- ByteDance Seedream (mặc định)
UPDATE ai_config SET image_model_profile = 'gemini_lite' WHERE id = 'default'; -- Gemini 3.1 Flash-Lite Image
UPDATE ai_config SET image_model_profile = 'gemini'      WHERE id = 'default'; -- như cũ (Gemini 3.1 Flash Preview)
```

- **Cost guard:** khi model chính lỗi, hệ thống KHÔNG tự chuyển sang model đắt hơn (chỉ cho phép
  fallback có giá ≤ model chính, theo bảng `MODEL_PRICE_USD` trong `lib/model_router.ts`).
  Seedream 5.0 Flash là rẻ nhất → không có fallback: lỗi = try-on thất bại, gem được hoàn.
  Áp dụng cho cả lượt sửa lại ảnh sau guard và bước tách quần áo. Không tự chuyển sang Replicate
  (chỉ dùng Replicate khi user tự nhập Replicate key của họ).
- HD (user trả giá HD) dùng Gemini Pro, chỉ fallback sang model rẻ hơn.
- Seedream gọi qua OpenRouter Images API (`POST /api/v1/images`), dùng chung `OPENROUTER_API_KEY`.
- Mặc định `bytedance-seed/seedream-5-0-flash`. Đổi bản bằng secret `SEEDREAM_MODEL`
  (kiểm tra slug trên openrouter.ai trước khi đặt). Khi đổi giá/model, cập nhật `MODEL_PRICE_USD`.
- Theo dõi tỷ lệ lỗi Seedream trong log `[OpenRouter Images]` — nếu cao, chuyển profile bằng SQL ở trên.
- Thứ tự ưu tiên profile: `model_profile` trong request (chỉ khi `ALLOW_CLIENT_MODEL_PROFILE=true`)
  → `ai_config.image_model_profile` → secret `TRYON_MODEL_PROFILE` → `seedream`.

So sánh chất lượng trên **staging** (đặt `ALLOW_CLIENT_MODEL_PROFILE=true` chỉ ở staging):

```bash
node tests/tryon_runner.mjs --suite single_item --profile seedream    -o tests/results/seedream
node tests/tryon_runner.mjs --suite single_item --profile gemini_lite -o tests/results/gemini_lite
node tests/tryon_runner.mjs --suite single_item --profile gemini      -o tests/results/gemini
npm run test:tryon:judge
```

## Environment Variables

Edge Functions cần các environment variables sau (configure trong Supabase Dashboard):

### Required for all functions:
- `SUPABASE_URL`: Project URL (auto-injected)
- `SUPABASE_SERVICE_ROLE_KEY`: Service role key (auto-injected)

### Required for `register-email-user`:
- `ALLOW_INSTANT_EMAIL_SIGNUP`: `true|false`, mặc định nên để `false`
- `INSTANT_EMAIL_SIGNUP_ALLOWED_DOMAINS`: danh sách domain phân tách bằng dấu phẩy, ví dụ `company.com,partner.io`

### Required for process-tryon:
- `REPLICATE_API_KEY`: Replicate API key cho Gemini Flash

### Configure Secrets

```bash
# Via CLI
supabase secrets set REPLICATE_API_KEY=your_api_key_here
supabase secrets set ALLOW_INSTANT_EMAIL_SIGNUP=false
supabase secrets set INSTANT_EMAIL_SIGNUP_ALLOWED_DOMAINS=

# Via Dashboard
# Navigate to: Project Settings > Edge Functions > Secrets
```

## Local Testing

### Start Supabase locally
```bash
supabase start
```

### Serve function locally
```bash
supabase functions serve upload-image --env-file .env.local
```

### Create .env.local file
```bash
# .env.local
SUPABASE_URL=http://localhost:54321
SUPABASE_SERVICE_ROLE_KEY=your_local_service_role_key
REPLICATE_API_KEY=your_replicate_api_key
```

### Test với curl
```bash
# Get local JWT token first
supabase auth login

# Test upload-image
curl -X POST http://localhost:54321/functions/v1/upload-image \
  -H "Authorization: Bearer YOUR_LOCAL_TOKEN" \
  -H "Content-Type: application/json" \
  -d @supabase/functions/upload-image/test_payload.example.json
```

## Verify Deployment

### Check function logs
```bash
supabase functions logs upload-image
```

### Test deployed function
```bash
curl -X POST https://YOUR_PROJECT_REF.supabase.co/functions/v1/upload-image \
  -H "Authorization: Bearer YOUR_JWT_TOKEN" \
  -H "Content-Type: application/json" \
  -d @test_payload.json
```

### Test register-email-user
```bash
curl -X POST https://YOUR_PROJECT_REF.supabase.co/functions/v1/register-email-user \
  -H "Content-Type: application/json" \
  -H "apikey: YOUR_ANON_KEY" \
  -H "Authorization: Bearer YOUR_ANON_KEY" \
  -d '{
    "email":"new-user@example.com",
    "password":"abc12345",
    "fullName":"New User"
  }'
```

Expected behavior:
- `403` với `instant_signup_disabled` khi chưa bật secret
- `200` và trả về `user` khi function được bật và request hợp lệ

## Troubleshooting

### Function not found
- Verify deployment: `supabase functions list`
- Check project ref: `supabase projects list`

### Authentication errors
- Verify JWT token is valid
- Check token expiration
- Ensure SUPABASE_SERVICE_ROLE_KEY is set

### Image processing errors
- Verify imagescript dependency is installed
- Check Deno version compatibility
- Review function logs

### Storage errors
- Verify 'users' bucket exists
- Check RLS policies on storage
- Ensure user has permission to upload

## Performance Optimization

### Cold Start
- First request sau deployment có thể chậm (cold start)
- Subsequent requests sẽ nhanh hơn

### Memory Limits
- Default: 150MB
- Có thể tăng trong Dashboard nếu cần

### Timeout
- Default: 60 seconds
- Có thể tăng trong Dashboard nếu cần

## Monitoring

### View Logs
```bash
# Real-time logs
supabase functions logs upload-image --follow

# Filter by level
supabase functions logs upload-image --level error
```

### Metrics
- View trong Supabase Dashboard > Edge Functions
- Monitor: Invocations, Errors, Duration

## Rollback

### Deploy previous version
```bash
# List versions
supabase functions list-versions upload-image

# Deploy specific version
supabase functions deploy upload-image --version VERSION_ID
```

## CI/CD Integration

### GitHub Actions Example
```yaml
name: Deploy Edge Functions

on:
  push:
    branches: [main]
    paths:
      - 'supabase/functions/**'

jobs:
  deploy:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v3
      
      - name: Setup Supabase CLI
        uses: supabase/setup-cli@v1
        
      - name: Deploy Functions
        run: supabase functions deploy
        env:
          SUPABASE_ACCESS_TOKEN: ${{ secrets.SUPABASE_ACCESS_TOKEN }}
          PROJECT_REF: ${{ secrets.PROJECT_REF }}
```

## Security Checklist

- [ ] REPLICATE_API_KEY stored in Secrets (not hardcoded)
- [ ] RLS policies enabled on all tables
- [ ] Storage RLS policies configured
- [ ] CORS headers configured correctly
- [ ] JWT validation implemented
- [ ] Input validation implemented
- [ ] Error messages don't expose internal details

## Next Steps

1. Deploy all Edge Functions
2. Test each endpoint
3. Monitor logs for errors
4. Setup CI/CD pipeline
5. Configure monitoring alerts
