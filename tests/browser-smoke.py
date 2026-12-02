"""Real-browser AVS integration smoke. Requires Playwright and a Chromium binary.

Run: AVS_CHROMIUM=/path/to/chrome python3 avs/tests/browser-smoke.py
The fixture uses real DOM, canvas and IndexedDB but simulated model responses.
It never accesses a real SillyTavern account or a paid image endpoint.
"""
from pathlib import Path
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from threading import Thread
import json, os, shutil

ROOT=Path(__file__).resolve().parents[2]

class QuietHandler(SimpleHTTPRequestHandler):
    def __init__(self,*args,**kwargs): super().__init__(*args,directory=str(ROOT),**kwargs)
    def log_message(self,*_): pass

def main():
    from playwright.sync_api import sync_playwright
    browser_path=os.environ.get('AVS_CHROMIUM')
    if not browser_path:
        candidates=['/opt/codex/browsers/chromium/chromium','/usr/lib/chromium/chromium',
                    '/opt/google/chrome/chrome','/usr/bin/google-chrome']
        browser_path=next((p for p in candidates if Path(p).is_file()),None)
    server=ThreadingHTTPServer(('127.0.0.1',0),QuietHandler)
    Thread(target=server.serve_forever,daemon=True).start()
    report={'browser':browser_path or 'Playwright default','checks':[],'pageErrors':[]}
    try:
        with sync_playwright() as p:
            opts={'headless':True,'args':['--no-sandbox','--disable-dev-shm-usage']}
            if browser_path: opts['executable_path']=browser_path
            browser=p.chromium.launch(**opts)
            page=browser.new_page(viewport={'width':412,'height':915},device_scale_factor=1)
            page.on('pageerror',lambda error:report['pageErrors'].append(str(error)))
            page.goto(f'http://127.0.0.1:{server.server_port}/avs/tests/browser-smoke.html')
            page.wait_for_function('window.smoke?.ready || window.smokeError',timeout=15000)
            if page.evaluate('window.smokeError ?? null'): raise AssertionError(page.evaluate('window.smokeError'))
            assert page.evaluate('smoke.openResult.ok')
            report['checks'].append('real installStudio opens full mobile dialog')
            fields=page.evaluate('smoke.fields()')
            expected=['styleProfileChoice','workAdd','storageExport','comfyProfileChoice','vibeImport',
                      'editImageDialog','comicFloor','insertPreviewArt','insertPosterArt']
            report['fields']={name:fields.count(name) for name in expected}
            missing=[name for name,n in report['fields'].items() if n!=1]
            if missing: raise AssertionError('Missing or duplicate integration fields: '+', '.join(missing))
            report['checks'].append('all new module field sets mounted once')

            def tab(name): page.locator(f'[data-tab="{name}"]').click()
            def click(name): page.locator(f'[data-field="{name}"]').click()
            def confirm_insertion(button):
                click(button)
                page.locator('[data-field="chatArtDialog"]').wait_for(state='visible')
                page.locator('[data-field="chatArtFloor"]').select_option('1')
                click('chatArtInsert')
                page.wait_for_function("document.querySelector('[data-field=chatArtStatus]').textContent.includes('已插入')")
                click('chatArtBack')

            click('make')
            page.locator('[data-field="drawBriefForm"] button[type="submit"]').click()
            page.locator('[data-field="result"]').wait_for(state='visible',timeout=15000)
            assert page.evaluate("document.querySelector('[data-field=image]').naturalWidth>0")
            assert page.evaluate('!smoke.ctx.chat[1].extra.avsInlineArt?.length')
            confirm_insertion('insertPreviewArt')
            assert page.evaluate('fixtureSavedChat[1].extra.avsInlineArt.length===1')
            report['checks'].append('illustration generates and inserts only after confirmation with storage readback')

            tab('comic');click('comicPlan')
            page.locator('[data-field="comicEditor"]').wait_for(state='visible')
            click('comicGenerate')
            page.wait_for_function("document.querySelector('[data-field=comicWorkStatus]').textContent.includes('已画 3 / 3')",timeout=20000)
            confirm_insertion('comicInsert')
            report['checks'].append('selected AI-floor comic completes real canvas page and confirms insertion')

            tab('poster')
            page.wait_for_function("document.querySelector('[data-field=posterPerson]').options.length>1")
            page.locator('[data-field="posterPerson"]').select_option('woman-1')
            click('posterMake');page.locator('[data-field="posterResult"]').wait_for(state='visible',timeout=15000)
            confirm_insertion('insertPosterArt')
            report['checks'].append('archive poster generates and confirms insertion')
            assert page.evaluate('fixtureSavedChat[1].extra.avsInlineArt.length===3')
            assert not report['pageErrors'],report['pageErrors']
            print(json.dumps(report,ensure_ascii=False,indent=2))
            browser.close()
    except Exception as error:
        report['failure']=str(error)
        print(json.dumps(report,ensure_ascii=False,indent=2))
        raise
    finally: server.shutdown();server.server_close()

if __name__=='__main__': main()
