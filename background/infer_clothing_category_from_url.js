/**
 * File: infer_clothing_category_from_url.js
 * Purpose: Phân tích URL ảnh, URL trang, alt text và string gộp để tự động nhận dạng thể loại quần áo
 * Layer: Application / Utility
 *
 * Data Contract:
 * - Input: srcUrl (string), pageUrl (string), contextText (string)
 * - Output: category (string - enum: 'dress', 'outerwear', 'bottom', 'shoes', 'accessories', 'top', 'other')
 *
 * Flow:
 * 1. Gộp các tham số đầu vào thành lowercase
 * 2. Ưu tiên theo thứ tự tìm kiếm từ khoá trong mảng gộp (dress -> outerwear -> ...)
 * 3. Fallback về 'top' do là phổ biến nhất.
 *
 * v2: Mở rộng regex đa ngôn ngữ (VI, EN, JA, KO, ZH) + thêm sub-categories
 */

export function inferCategoryFromUrl(srcUrl = '', pageUrl = '', contextText = '') {
    const combined = [srcUrl, pageUrl, contextText].join(' ').toLowerCase();

    // --- FULL OUTFIT (ưu tiên cao nhất — bộ đồ liền, không tách loại) ---
    if (/full.?outfit|bộ đồ|trang phục|セットアップ|세트|套装/.test(combined)) return 'dress';

    // --- DRESS / ONE-PIECE (ưu tiên trước top/bottom để tránh match nhầm) ---
    if (/dress|váy|đầm|jumpsuit|romper|overall|bodysuit|playsuit|gown|mini.?dress|slip.?dress|wrap.?dress|maxi|ワンピース|원피스|连衣裙|裙/.test(combined)) return 'dress';

    // --- OUTERWEAR ---
    if (/jacket|coat|blazer|cardigan|hoodie|sweatshirt|windbreaker|puffer|vest|áo khoác|bomber|parka|anorak|trench|ジャケット|コート|ブレザー|자켓|코트|블레이저|夹克|外套|大衣/.test(combined)) return 'outerwear';

    // --- BOTTOM ---
    if (/pant|jean|short|skirt|trouser|legging|culotte|quần|chân váy|chinos|jogger|cargo|パンツ|ジーンズ|スカート|바지|진|스커트|裤|牛仔/.test(combined)) return 'bottom';

    // --- SHOES ---
    if (/shoe|boot|sneaker|sandal|heel|loafer|slipper|mule|giày|dép|guốc|oxford|derby|pump|espadrille|スニーカー|ブーツ|シューズ|운동화|구두|부츠|鞋|靴|凉鞋/.test(combined)) return 'shoes';

    // --- ACCESSORIES ---
    if (/\bbag\b|purse|handbag|wallet|hat|cap|scarf|belt|watch|sunglasse|jewelry|necklace|bracelet|ring|earring|túi|mũ|khăn|thắt lưng|kính|バッグ|帽子|ベルト|가방|모자|벨트|包|帽|围巾/.test(combined)) return 'accessories';

    // --- TOP (shirt, blouse, tee, etc.) ---
    if (/shirt|tshirt|t-shirt|blouse|tee|polo|tank|crop|camisole|áo sơ|áo thun|áo phông|áo polo|シャツ|Tシャツ|ブラウス|ポロ|셔츠|티셔츠|블라우스|衬衫|T恤|上衣/.test(combined)) return 'top';

    // --- Weak signal: generic "top" / "áo" (only if not matched above) ---
    if (/\btop\b|\báo\b|トップス|상의/.test(combined)) return 'top';

    // --- Fallback: 'unknown' → triggers QuickCategoryPicker for user to classify ---
    // Trước đây fallback 'top' gây nhận diện sai (dress→top) khi metadata extraction fail
    return 'unknown';
}
