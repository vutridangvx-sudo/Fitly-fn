import re
from bs4 import BeautifulSoup

def is_vietnamese(text):
    # check if text has Vietnamese specific characters
    vn_chars = r'[áàảãạăắằẳẵặâấầẩẫậéèẻẽẹêếềểễệíìỉĩịóòỏõọôốồổỗộơớờởỡợúùủũụưứừửữựýỳỷỹỵđ]'
    return bool(re.search(vn_chars, text.lower()))

with open('sidebar/index.html', 'r', encoding='utf-8') as f:
    soup = BeautifulSoup(f.read(), 'html.parser')

untranslated = []
for tag in soup.find_all(string=True):
    parent = tag.parent
    if parent.name in ['script', 'style']:
        continue
    text = tag.strip()
    if is_vietnamese(text):
        # check if parent has data-i18n
        has_i18n = False
        curr = parent
        # Also check if it's already translated via js but we'll assume if it lacks data-i18n it's missing
        if 'data-i18n' in curr.attrs or 'data-i18n-title' in curr.attrs or 'data-i18n-placeholder' in curr.attrs:
            has_i18n = True
        
        if not has_i18n:
            print(f"Line {tag.sourceline}: {text} (Parent: {parent.name}, class: {parent.get('class')})")
