// node frontend/scripts/check-hall-trial.mjs /path/to/fixtures
// Input: public stage map responses mht.json and bolshoi.json. Never supply orders or live offers.
// Bundle the real page in memory. All HTTP requests terminate in Playwright.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import {readFileSync} from 'node:fs';

const { chromium } = createRequire(new URL('../../backend/package.json', import.meta.url))('playwright');
const root = fileURLToPath(new URL('../', import.meta.url));
const { outputFiles } = await build({
  plugins:[{name:'fixture',setup(b){b.onLoad({filter:/CookieConsentModal\.tsx$/},()=>({contents:'export function CookieConsentModal(){return null}'}))}}],
  absWorkingDir: root, write: false, minifySyntax: true, bundle: true, outdir: 'fixture', splitting: true, format: 'esm',
  jsx: 'automatic', alias: { '@': root + 'src' }, external: ['/fonts/*', '/images/*'],
  define: { 'process.env.NODE_ENV': '"production"', 'import.meta.env': '{"PROD":true}' },
  stdin: { resolveDir: root, loader: 'tsx', contents: `
    import '@/styles/theme.css';
    import '@/styles/global.css';
    import {createRoot} from 'react-dom/client';
    import {BrowserRouter} from 'react-router-dom';
    import {QueryClient} from '@tanstack/react-query';
    import createCache from '@emotion/cache';
    import {PublicTicketsShell, ticketRoutes} from '@/ssr/PublicTicketsShell';
    import {TicketCheckoutPage} from '@/pages/public/TicketCheckoutPage';
    createRoot(document.getElementById('root')).render(<BrowserRouter>
      <PublicTicketsShell emotionCache={createCache({key:'css'})} queryClient={new QueryClient()}
        routes={ticketRoutes(TicketCheckoutPage)} />
    </BrowserRouter>);
  ` },
});
const files = new Map(outputFiles.map(f => [f.path.split('/').pop(), Buffer.from(f.contents)]));
const browser=await chromium.launch({channel:'chrome'})
try{
for(const stage of ['mht','bolshoi']){
 const big=stage==='bolshoi'
 const map=JSON.parse(readFileSync(process.argv[2]+'/'+stage+'.json','utf8'))
 const stageId=big?'bolshoi-historical-stage':'603ad33813cd03003015d811'
 const dt='2035-02-20T16:00:00.000Z'
 const context={repertoireId:'0123456789abcdef01234567',title:'Тестовый спектакль',stageId,publicSlug:'fixture-show',beginDateTime:dt,
 venueLabel:big?'Большой театр':'МХТ им. Чехова',stageMap:{svg_markup_deferred:true}}
 const rows=big?[['Партер (середина)','1',['6','7','8'],30000],['Бельэтаж правая ложа 4','1',['1','2'],20000],['Ложа бельэтажа (левая 4)','1',['1','2','3','4','5','6','7','8'],400000]]:[['партер','1',['9','10','11','12'],18000],['партер','2',['12','13'],19000],['амфитеатр','4',['20','21'],21000]]
 const data={context,sessions:[{eventDateTime:dt,minPrice:18000,seatCount:8,offerCount:3}],offersMeta:{scopedToSession:dt,cache:'hit'},offers:{Success:true,ResultData:rows.map(([Sector,Row,SeatList,price],j)=>({Id:'fixture-'+j,EventDateTime:dt,Sector,Row,SeatList,AgentPrice:String(price),NominalPrice:String(price),ManualOffer:big,LocalOffer:big}))}}
 for(const [arm,width] of [['control',360],['preview',360],['new',360],['new',768],['new',1440]]){
  const page=await browser.newPage({viewport:{width,height:width===360?800:960},hasTouch:true,serviceWorkers:'block'})
  page.setDefaultTimeout(4500)
  const errors=[]
  page.on('pageerror',e=>{errors.push(e.message);console.log(e.message.slice(0,100))})
  await page.addInitScript(arm=>{localStorage.setItem('bv_hall_v1',arm);window.trial=[];window.ym=(_id,action,params)=>{if(action==='params'&&params.hall_v1)window.trial.push(params.hall_v1)}},arm==='preview'?'control':arm)
  const throttled=arm==='control'?(big?'/page':'/map'):null
  const attempts=[]
  await page.route('**/*',r=>{
    const req=r.request(),url=new URL(req.url()),p=url.pathname
    if(/reserve|payment|hold|checkout|orders/.test(p)&&p.startsWith('/api/'))errors.push(p.slice(0,55))
    if(url.origin!=='https://fixture.invalid'||req.method()!=='GET')return r.abort()
    if(req.isNavigationRequest())return r.fulfill({contentType:'text/html',body:'<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/stdin.css"><div id="root"></div><script type="module" src="/stdin.js"></script>'})
    if(files.has(p.slice(1)))return r.fulfill({contentType:p.endsWith('css')?'text/css':'text/javascript',body:files.get(p.slice(1))})
    if(throttled&&p.endsWith(throttled)){
      attempts.push(Date.now())
      if(attempts.length===1)return r.fulfill({status:429,headers:{'Retry-After':'2'},json:{error:'raw-limit-error'}})
    }
    return r.fulfill({json:p.includes('/resolve-slug/')?context:p.endsWith('/page')?data:p.endsWith('/map')?map:{sections:[],items:[],reviews:[]}})
  })
  await page.goto('https://fixture.invalid/ticket/fixture-show'+(arm==='preview'?'?hall_preview=new':''))
  const block=page.locator('#ticket-hall-map')
  if(throttled){
    await page.getByText(/автоматически повторим загрузку/).waitFor({timeout:6000})
    assert(!(await page.locator('body').innerText()).includes('raw-limit-error'))
    await page.waitForFunction(()=>!document.body.innerText.includes('автоматически повторим загрузку'),null,{timeout:6000})
    assert.equal(attempts.length,2)
    assert(attempts[1]-attempts[0]>=2000)
  }
  await block.evaluate(e=>e.scrollIntoView({block:'start'}))
  await page.waitForTimeout(1200)
  const ui=block.locator('[data-hall-trial]')
  console.log(stage,arm,width,(await block.innerText()).slice(0,145).replace(/\s+/g,' '))
  if(process.env.HALL_SHOTS)await page.screenshot({path:process.env.HALL_SHOTS+'/'+stage+'-'+arm+width+'.png'})
  if(arm==='preview'){
    assert.equal(await ui.count(),1)
    assert(await page.evaluate(()=>localStorage.getItem('bv_hall_v1')==='control' && !window.trial.length))
    await page.close()
    continue
  }
  assert.equal(await ui.count(),arm==='new'?1:0)
  assert(await page.evaluate(({stage,arm})=>window.trial.some(p=>p[stage]?.[arm]?.shown===1),{stage,arm}))
  if(arm==='new'){
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
    const button=t=>ui.getByRole('button',{name:t,exact:true}).first()
    await ui.getByRole('button',{name:/^Сравнить/}).tap()
    assert((await ui.innerText()).includes('дороже на'))
    await button('Скрыть сравнение').tap()
    await ui.locator('summary').first().tap()
    const budget=ui.getByPlaceholder('Без лимита')
    await budget.fill('100')
    assert((await ui.innerText()).includes('Нет подход'))
    await budget.fill('')
    if(!big){
      await ui.locator('select').selectOption('4')
      assert((await ui.innerText()).includes('Две пары в разных рядах'))
      await ui.locator('select').selectOption('2')
    }
    await ui.locator('summary').first().tap()
    await button(big?'Выбрать категорию':'Выбрать места').tap()
    await page.waitForTimeout(240)
    const get=()=>page.evaluate(()=>JSON.parse(sessionStorage.getItem('ticket-cart-v1')))
    const cart=await get()
    assert.equal(cart.mapSelectedSeats.length,2)
    if(big)assert(cart.mapSelectedSeats.every(s=>s.zoneOnly&&s.priceKey==='20000'))
    else assert.deepEqual(cart.mapSelectedSeats.map(s=>s.seat).sort(),['11','12'])
    await button('Убрать').tap()
    await page.waitForTimeout(200)
    assert.equal((await get())?.mapSelectedSeats.length||0,big?0:1)
    if(big){
      await button('Список').tap()
      await ui.getByRole('button',{name:/Ложа бельэтажа.*целиком/}).tap()
      await button('Выбрать категорию').tap()
      await page.waitForTimeout(200)
      const box=await get()
      assert.equal(box.mapSelectedSeats.length,8)
      assert.equal(box.mapSelectedSeats.reduce((n,s)=>n+Number(s.priceKey),0),400000)
      assert(box.mapSelectedSeats.every(s=>s.zoneOnly&&s.boxWhole))
    }
    await button('Привычная схема').tap()
    await page.waitForTimeout(280)
    assert.equal(await ui.count(),0)
  }
  assert.deepEqual(errors,[])
  await page.close()
 }
}
}finally{await browser.close()}
