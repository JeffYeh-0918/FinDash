# 真實頁面的導覽聚光燈流程測試（需要 Python + playwright；不在 npm test 內）
# 準備：mkdir -p /tmp/vue && cd /tmp/vue && npm i vue@3；在專案資料夾執行 python3 -m http.server 8123 &；
# 用法：python3 tools/e2e-guide.py flow '{"w":446,"h":700}'   （手機尺寸：點工具選單鈕→略過→匯入說明→匯入檔案，印出每一步框框與目標位置）
# 外部 CDN（Vue 以外）用替身，圖表與 Excel 不會真的運作。
import asyncio, sys, json
from playwright.async_api import async_playwright
VUE=open('/tmp/vue/node_modules/vue/dist/vue.global.prod.js',encoding='utf8').read()
LUC="window.lucide={createIcons(){},icons:{}};"
CH="window.Chart=function(){return {destroy(){},update(){},resize(){},data:{datasets:[],labels:[]},options:{}}};Chart.defaults={font:{},color:'',plugins:{legend:{labels:{}}}};Chart.register=function(){};Chart.getChart=function(){return null};Chart.Tooltip={positioners:{}};Chart.registerables=[];"
XL="window.XLSX={utils:{},read(){},write(){}};"
async def setup(p, w=390, h=844, touch=True, theme='dark'):
    b=await p.chromium.launch()
    ctx=await b.new_context(viewport={'width':w,'height':h},has_touch=touch,is_mobile=touch,device_scale_factor=2 if touch else 1)
    pg=await ctx.new_page()
    errs=[]
    pg.on('pageerror',lambda e: errs.append(str(e)[:200]))
    pg.on('console',lambda m: errs.append('console:'+m.text[:200]) if m.type=='error' else None)
    async def route(r):
        u=r.request.url
        if 'vue' in u and 'unpkg' in u: await r.fulfill(body=VUE,content_type='application/javascript')
        elif 'lucide' in u: await r.fulfill(body=LUC,content_type='application/javascript')
        elif 'chart.js' in u: await r.fulfill(body=CH,content_type='application/javascript')
        elif 'xlsx' in u: await r.fulfill(body=XL,content_type='application/javascript')
        elif u.startswith('http://localhost'): await r.continue_()
        else: await r.abort()
    await pg.route('**/*',route)
    return b,pg,errs
async def main():
    async with async_playwright() as p:
        b,pg,errs=await setup(p)
        await pg.goto('http://localhost:8123/index.html')
        await pg.wait_for_timeout(1000)
        print('app mounted:',await pg.evaluate("!!document.querySelector('.fd-app')"),'errs',errs[:5])
        await pg.screenshot(path='/tmp/real1.png')
        await b.close()
if len(sys.argv)<2: asyncio.run(main())

async def flow(w=390,h=844,touch=True,theme='dark',shot=None,pre=''):
    async with async_playwright() as p:
        b,pg,errs=await setup(p,w,h,touch,theme)
        await pg.goto('http://localhost:8123/index.html')
        if pre: await pg.evaluate(pre); await pg.reload()
        await pg.wait_for_timeout(3600)
        st=lambda: pg.evaluate("""()=>{const q=s=>document.querySelector(s);const r=e=>{if(!e)return null;const b=e.getBoundingClientRect();return [Math.round(b.left),Math.round(b.top),Math.round(b.width),Math.round(b.height)]};
          const body=q('.fd-pop-body');
          return {spot:!!q('.fd-spot'),ring:r(q('.fd-spot-ring')),tip:(q('.fd-spot-card')||{}).innerText,entry:r(q('[data-guide-entry]')),help:r([...document.querySelectorAll('[data-guide-target=import-help]')].find(e=>e.getBoundingClientRect().width>0)),file:r([...document.querySelectorAll('[data-guide-target=import-file]')].find(e=>e.getBoundingClientRect().width>0)),popTop:body?Math.round(body.scrollTop):null,popOpen:!!q('.fd-pop-body') && q('.fd-pop-body').offsetParent!==null}}""")
        print('t=3.6s',await st())
        # step 1: tap tools button if the ring is on it
        tools=await pg.query_selector('[data-guide-tools]')
        vis=[x for x in await pg.query_selector_all('[data-guide-tools]') if await x.is_visible()]
        ring=await pg.evaluate("(()=>{const b=document.querySelector('.fd-spot-ring').getBoundingClientRect();return [b.left+b.width/2,b.top+b.height/2]})()")
        await pg.touchscreen.tap(ring[0],ring[1]) if touch else await pg.mouse.click(ring[0],ring[1])
        await pg.wait_for_timeout(1500)
        print('after tools tap',await st())
        skip=await pg.query_selector('.fd-spot-skip')
        if skip: 
            await skip.tap() if touch else await skip.click()
        await pg.wait_for_timeout(300)
        for i in range(6):
            await pg.wait_for_timeout(250)
            print(f'+{(i+1)*250}ms',await st())
        ring=await pg.evaluate("(()=>{const b=document.querySelector('.fd-spot-ring').getBoundingClientRect();return [b.left+b.width/2,b.top+b.height/2]})()")
        await pg.touchscreen.tap(ring[0],ring[1]) if touch else await pg.mouse.click(ring[0],ring[1])
        await pg.wait_for_timeout(900)
        print('after help tap: modal?',await pg.evaluate("!!document.querySelector('[data-modal]')"),await st())
        await pg.keyboard.press('Escape')
        await pg.wait_for_timeout(300)
        if await pg.evaluate("!!document.querySelector('[data-modal]')"):
            btn=await pg.query_selector('[data-modal] button[aria-label*=關閉], [data-modal] button:has-text("✕")')
            if btn: await btn.click()
        for i in range(8):
            await pg.wait_for_timeout(300)
            print(f'file +{(i+1)*300}ms',await st())
        if shot: await pg.screenshot(path=shot)
        print('errs',errs[:5])
        await b.close()
if len(sys.argv)>1 and sys.argv[1]=='flow':
    import json as _j
    cfg=_j.loads(sys.argv[2]) if len(sys.argv)>2 else {}
    asyncio.run(flow(**cfg))
