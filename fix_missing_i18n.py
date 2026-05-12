import os
import re

def patch_file(filepath, replacements):
    with open(filepath, 'r', encoding='utf-8') as f:
        content = f.read()
    
    for old, new in replacements:
        content = content.replace(old, new)
        
    with open(filepath, 'w', encoding='utf-8') as f:
        f.write(content)

# 1. Add hide_public_models to en.js and vi.js
with open('lib/locales/en.js', 'r', encoding='utf-8') as f:
    en_content = f.read()
if 'hide_public_models:' not in en_content:
    en_content = en_content.replace('show_hidden_outfits: \'Show hidden\',', 'show_hidden_outfits: \'Show hidden\',\n        hide_public_models: \'Show uploaded only\',')
    with open('lib/locales/en.js', 'w', encoding='utf-8') as f:
        f.write(en_content)

with open('lib/locales/vi.js', 'r', encoding='utf-8') as f:
    vi_content = f.read()
if 'hide_public_models:' not in vi_content:
    vi_content = vi_content.replace('show_hidden_outfits: \'Hiện đã ẩn\',', 'show_hidden_outfits: \'Hiện đã ẩn\',\n        hide_public_models: \'Chỉ hiện ảnh tải lên\',')
    with open('lib/locales/vi.js', 'w', encoding='utf-8') as f:
        f.write(vi_content)


# 2. Fix hardcoded categories in modal files
patch_file('sidebar/modules/handle_upload_clothing_modal.js', [
    (
        "top: 'Áo', bottom: 'Quần', dress: 'Váy/Đầm',",
        "top: typeof t === 'function' ? t('upload_modal.categories.top', {default: 'Áo'}) : 'Áo', bottom: typeof t === 'function' ? t('upload_modal.categories.bottom', {default: 'Quần'}) : 'Quần', dress: typeof t === 'function' ? t('upload_modal.categories.dress', {default: 'Váy/Đầm'}) : 'Váy/Đầm',"
    ),
    (
        "outerwear: 'Áo khoác', shoes: 'Giày', accessories: 'Phụ kiện'",
        "outerwear: typeof t === 'function' ? t('upload_modal.categories.outerwear', {default: 'Áo khoác'}) : 'Áo khoác', shoes: typeof t === 'function' ? t('upload_modal.categories.shoes', {default: 'Giày'}) : 'Giày', accessories: typeof t === 'function' ? t('upload_modal.categories.accessories', {default: 'Phụ kiện'}) : 'Phụ kiện'"
    ),
    (
        "model: { model: 'Người mẫu' },",
        "model: { model: typeof t === 'function' ? t('user_model.model_label', {default: 'Người mẫu'}) : 'Người mẫu' },"
    ),
    (
        "outfit: { outfit: 'Outfit / Lookbook' }",
        "outfit: { outfit: typeof t === 'function' ? t('wardrobe_modal.outfit_category', {default: 'Outfit / Lookbook'}) : 'Outfit / Lookbook' }"
    )
])

patch_file('sidebar/modules/handle_add_wardrobe_modal.js', [
    (
        "top: 'Áo', bottom: 'Quần', dress: 'Váy/Đầm',",
        "top: typeof t === 'function' ? t('upload_modal.categories.top', {default: 'Áo'}) : 'Áo', bottom: typeof t === 'function' ? t('upload_modal.categories.bottom', {default: 'Quần'}) : 'Quần', dress: typeof t === 'function' ? t('upload_modal.categories.dress', {default: 'Váy/Đầm'}) : 'Váy/Đầm',"
    ),
    (
        "outerwear: 'Áo khoác', shoes: 'Giày', accessories: 'Phụ kiện'",
        "outerwear: typeof t === 'function' ? t('upload_modal.categories.outerwear', {default: 'Áo khoác'}) : 'Áo khoác', shoes: typeof t === 'function' ? t('upload_modal.categories.shoes', {default: 'Giày'}) : 'Giày', accessories: typeof t === 'function' ? t('upload_modal.categories.accessories', {default: 'Phụ kiện'}) : 'Phụ kiện'"
    ),
    (
        "model: { model: 'Người mẫu' },",
        "model: { model: typeof t === 'function' ? t('user_model.model_label', {default: 'Người mẫu'}) : 'Người mẫu' },"
    ),
    (
        "outfit: { outfit: 'Outfit / Lookbook' }",
        "outfit: { outfit: typeof t === 'function' ? t('wardrobe_modal.outfit_category', {default: 'Outfit / Lookbook'}) : 'Outfit / Lookbook' }"
    )
])

# manage_outfit_slots.js labels
patch_file('sidebar/modules/manage_outfit_slots.js', [
    (
        "top: 'Áo',",
        "top: typeof t === 'function' ? t('upload_modal.categories.top', {default: 'Áo'}) : 'Áo',"
    ),
    (
        "bottom: 'Quần',",
        "bottom: typeof t === 'function' ? t('upload_modal.categories.bottom', {default: 'Quần'}) : 'Quần',"
    ),
    (
        "dress: 'Váy/Đầm',",
        "dress: typeof t === 'function' ? t('upload_modal.categories.dress', {default: 'Váy/Đầm'}) : 'Váy/Đầm',"
    ),
    (
        "outerwear: 'Áo khoác',",
        "outerwear: typeof t === 'function' ? t('upload_modal.categories.outerwear', {default: 'Áo khoác'}) : 'Áo khoác',"
    ),
    (
        "shoes: 'Giày',",
        "shoes: typeof t === 'function' ? t('upload_modal.categories.shoes', {default: 'Giày'}) : 'Giày',"
    ),
    (
        "accessories: 'Phụ kiện',",
        "accessories: typeof t === 'function' ? t('upload_modal.categories.accessories', {default: 'Phụ kiện'}) : 'Phụ kiện',"
    ),
    (
        "hairstyle: 'Kiểu tóc',",
        "hairstyle: typeof t === 'function' ? t('hairstyle', {default: 'Kiểu tóc'}) : 'Kiểu tóc',"
    ),
    
    (
        "top: '👕 Áo',",
        "top: `👕 ${typeof t === 'function' ? t('upload_modal.categories.top', {default: 'Áo'}) : 'Áo'}`, "
    ),
    (
        "bottom: '👖 Quần',",
        "bottom: `👖 ${typeof t === 'function' ? t('upload_modal.categories.bottom', {default: 'Quần'}) : 'Quần'}`, "
    ),
    (
        "dress: '👗 Váy/Đầm',",
        "dress: `👗 ${typeof t === 'function' ? t('upload_modal.categories.dress', {default: 'Váy/Đầm'}) : 'Váy/Đầm'}`, "
    ),
    (
        "outerwear: '🧥 Áo khoác',",
        "outerwear: `🧥 ${typeof t === 'function' ? t('upload_modal.categories.outerwear', {default: 'Áo khoác'}) : 'Áo khoác'}`, "
    ),
    (
        "shoes: '👟 Giày',",
        "shoes: `👟 ${typeof t === 'function' ? t('upload_modal.categories.shoes', {default: 'Giày'}) : 'Giày'}`, "
    ),
    (
        "accessories: '👜 Phụ kiện',",
        "accessories: `👜 ${typeof t === 'function' ? t('upload_modal.categories.accessories', {default: 'Phụ kiện'}) : 'Phụ kiện'}`, "
    ),
    (
        "hairstyle: '✂️ Kiểu tóc',",
        "hairstyle: `✂️ ${typeof t === 'function' ? t('hairstyle', {default: 'Kiểu tóc'}) : 'Kiểu tóc'}`, "
    )
])

# wardrobe_manager.js categories
patch_file('sidebar/wardrobe_manager.js', [
    (
        "'top': 'Áo',",
        "'top': typeof t === 'function' ? t('upload_modal.categories.top', {default: 'Áo'}) : 'Áo',"
    ),
    (
        "'bottom': 'Quần',",
        "'bottom': typeof t === 'function' ? t('upload_modal.categories.bottom', {default: 'Quần'}) : 'Quần',"
    ),
    (
        "'dress': 'Váy/Đầm',",
        "'dress': typeof t === 'function' ? t('upload_modal.categories.dress', {default: 'Váy/Đầm'}) : 'Váy/Đầm',"
    ),
    (
        "'outerwear': 'Áo khoác',",
        "'outerwear': typeof t === 'function' ? t('upload_modal.categories.outerwear', {default: 'Áo khoác'}) : 'Áo khoác',"
    ),
    (
        "'shoes': 'Giày',",
        "'shoes': typeof t === 'function' ? t('upload_modal.categories.shoes', {default: 'Giày'}) : 'Giày',"
    ),
    (
        "'accessories': 'Phụ kiện',",
        "'accessories': typeof t === 'function' ? t('upload_modal.categories.accessories', {default: 'Phụ kiện'}) : 'Phụ kiện',"
    ),
    (
        "'hairstyle': 'Kiểu tóc',",
        "'hairstyle': typeof t === 'function' ? t('hairstyle', {default: 'Kiểu tóc'}) : 'Kiểu tóc',"
    )
])

print("Finished patching fix_missing_i18n.py")
