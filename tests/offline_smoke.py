"""Run with Playwright, Chromium and a directory of p0.jpg (person), p1..5.jpg (clothes)."""
import sys, os
from pathlib import Path
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parents[1]
folder=Path(sys.argv[1])
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.getenv("CHROME_BIN"))
    context=browser.new_context(offline=True)
    page=context.new_page()
    errors=[]
    page.on('pageerror',lambda e: errors.append(str(e)))
    page.on('request',lambda r: errors.append(r.url) if r.url.startswith('http') else None)
    page.goto((root/'sidebar/offline.html').as_uri())
    def upload(selector,nums):
        page.set_input_files(selector,[folder/f'p{i}.jpg' for i in nums])
        page.wait_for_selector('#person:enabled')
    def save(name):
        with page.expect_download() as event:
            page.click('#save')
        dest=folder/(name+'.png')
        event.value.save_as(dest)
        assert dest.read_bytes().startswith(b'\x89PNG')
    upload('#person',[0])
    for i in range(1,6):
        upload('#items',[i])
        assert page.locator('option').count()==1
        page.click("#fit")
        assert "Đã căn" in page.inner_text("#msg")
        save('single'+str(i))
        page.click('#remove')
    upload('#items',[1,3,4])
    page.select_option('select',index=0)
    page.click('#front')
    assert page.locator('select').input_value()=='2'
    page.fill('#angle','12')
    page.fill('#alpha','80')
    page.fill('#size','44')
    page.fill('#stretch','80')
    page.uncheck('#cut')
    page.check('#cut')
    page.locator('canvas').hover()
    page.mouse.down()
    page.mouse.move(420,430,steps=8)
    page.mouse.up()
    save('complex')
    page.click('#brush')
    box=page.locator('canvas').bounding_box()
    x,y=box['x']+box['width']/2,box['y']+box['height']*.4
    page.mouse.move(x-40,y)
    page.mouse.down()
    page.mouse.move(x+40,y,steps=5)
    page.mouse.up()
    save('restored')
    assert (folder/'complex.png').read_bytes()!=(folder/'restored.png').read_bytes()
    page.click('#undo')
    page.click('#brush')
    upload('#items',[1,2,3,4])
    assert page.locator('option').count()==3
    page.set_input_files('#person',dict(name='bad.jpg',mimeType='image/jpeg',buffer=b'bad'))
    page.wait_for_selector('#person:enabled')
    assert 'Không đọc' in page.inner_text('#msg')
    save('preserved')
    assert (folder/'complex.png').read_bytes()==(folder/'preserved.png').read_bytes()
    page.click('#reset')
    assert page.is_disabled('#save') and page.is_disabled('#items')
    assert not errors,errors
    print('PASS offline, 5 singles, 3 layers, limits, corrupt file, reset, zero HTTP requests')
    browser.close()
