import {SMALL,NEW,KVN,LIVE,NEW_SPACE,TABAKOV_GUEST,resolveProductionPlan} from '../../backend/services/additionalHallPlans.js'
const finalRooms = ['historical','vipCenter']
const winterRooms = [...finalRooms,'ordynka', 'rail', 'smallOrd', 'lensovet', 'svetlanov', 'durova', 'mask', 'moscowHall', 'bronnaya', 'gubernsky', 'folk']
const additionalRooms = [...winterRooms,'hamletPlan', 'stravinsky', 'near', 'dodin', 'swallow', 'battle', 'black', 'morning', 'white', 'north']
const cases = {
 vipCenter:['61ee2dfc594206004ea0247a', '6b071bd451b48d261fefb71e', 'vip center', '6', '35'],
 historical:['60b862f1cffddd0030ca265d', '6a38e68f46a4d000309ed012', 'партер', '1', '6'],
 ordynka:['603ad0e413cd03003015d809', '6735c3a7569a15f2087b7b4f', 'партер', '2', '7'],
 rail:['6b1929e99cdb910030e37c83', '6b192aabb1ec64b4967d629d', 'партер', '11', '32'],
 smallOrd:['6557c5863bd226003014fbcb', '697dd24146a4d000309ecc36', 'партер', '2', '7'],
 lensovet:['639ca356d6cfc5004d20dd17', '6b0860cb51b48d261ff66aa2', 'партер', '1', '8'],
 svetlanov:['5f5f29bedfdc28003038f107', '6735c3a8569a15f2087b922f', 'партер', '1', '11'],
 durova:['5f917bba35dae10030191e22', '6b004191d75a849eeddc4c98', 'партер', '5', '12'],
 mask:['6b0040869cdb910030e37c59', '6b004146d75a849eeddc4b7f', 'партер', '1', '13'],
 moscowHall:['656a40763bd226003014fd52', '6aff0064d75a849eedd57c23', 'партер б', '8', '15'],
 bronnaya:['656b34263bd226003014fdaa', '6b1c48b6caedc786d298aa3a', 'партер', '9', '10'],
 gubernsky:['66f15e6f09a369003081a002', '6735c3a8569a15f2087b935f', 'балкон', '1', '26'],
 folk:['6993101446a4d000309ecc60', '6993108846a4d000309ecc62', 'партер', '2', '7'],
 hamletPlan:['5fc3774c7da1fe003118c5d8', '6735c3a8569a15f2087b9b83', 'партер', '7', '5'],
 stravinsky:['60af38ff261aed00321035ae', '6735c3a7569a15f2087b7fd4', 'партер', '2', '11'],
 near:['5fc3774c7da1fe003118c5d8', '6735c3a8569a15f2087b9b80', 'партер', '6', '2'],
 dodin:['6ad23ff0e7a769003011e9d1', '6b004265d75a849eeddc52ac', 'партер', '4', '13'],
 swallow:['6adf09809cdb910030e37c15', '6adf0a759cdb910030e37c18', 'амфитеатр', '9', '8'],
 battle:['60af38ff261aed00321035ae', '6ac5dcd3e7a769003011e99b', 'партер', '2', '9'],
 black:['6557ca9a3bd226003014fbd5', '6735c3a8569a15f2087ba185', 'партер', '3', '6'],
 morning:['6557ca9a3bd226003014fbd5', '6735c3a8569a15f2087ba186', 'партер', '3', '7'],
 white:['6557ca3f3bd226003014fbd3', '6ae0ab989cdb910030e37c1d', 'партер', '2', '1'],
 north:['6557ca9a3bd226003014fbd5', '6735c3a8569a15f2087ba18a', 'партер', '1', '1'],
 hockey:['66f1711109a369003081a03a','6735c3a7569a15f2087b894c','сектор a0','13','12'],
 music:['5fd89ce97da1fe003118c7fc','6735c3a8569a15f2087b9659','1 амф серед','9','6'],
 grand:['5eedcef80d3a2a00310b4c90','6b057fdf51b48d261fe65a1e','бельэтаж левый','1','7'],
 brother:[NEW_SPACE,'6735c3a7569a15f2087b8891','партер','4','8'],
 notebook:[NEW_SPACE,'6735c3a7569a15f2087b888e','партер','1','15'],
 photo:[NEW_SPACE,'693aca2646a4d000309ec9fc','партер','3','13'],
 guest:[TABAKOV_GUEST,'6735c3a8569a15f2087ba5c4','бельэтаж','1','15'],
 guestFuture:[TABAKOV_GUEST,'6735c3a8569a15f2087ba5c4','бельэтаж','1','1'],
 promenade:[NEW_SPACE,'6735c3a7569a15f2087b8890','входной билет','-','1'],
 detective:['5f4d7fb59a3e0700303116be','6735c3a7569a15f2087b8dd5','партер','1','10'],
 ring:['5f4d7fb59a3e0700303116be','6735c3a7569a15f2087b8dce','партер','9','3'],
 tanya:['5f3def9308192a003157dc78','693ac9f446a4d000309ec9fa','партер','3','28'],
 diary:['67166acb58f79d00302775b4','6735c3a7569a15f2087b8b06','партер','3','32'],
 line:['5f4d7fb59a3e0700303116be','6b0d3cba5d57588433dca6c5','партер','1','19'],
 stepped:['5f4d7fb59a3e0700303116be','6b08602b51b48d261ff66314','партер','7','6'],
 chamber:['5f3deede08192a003157dc74','6735c3a7569a15f2087b8afe','партер','12','4'],
 livePlan:[LIVE,'6941aa8d46a4d000309eca64','сектор 103','5','1'],
 centralPark:[SMALL,'6735c3a7569a15f2087b7e81','сектор г','1','5'],
 edward:[SMALL,'6735c3a7569a15f2087b7e6c','партер','11','16'],
 village:['6027aad2cd73ba0030c21d0c','6735c3a7569a15f2087b7e00','сектор а','3','1'],
 masha:['6027aa90cd73ba0030c21d08','6735c3a8569a15f2087b93be','партер','11','6'],
 europolis:['6910b34346a4d000309ec8ca','6910b4f246a4d000309ec8cd','партер','10','25'],
 smallPlan:[SMALL,'6735c3a7569a15f2087b7e72','партер','10','22'],
 newMht:[NEW,'6940391446a4d000309eca5e','галерея','1','6'],
 kvnPlan:[KVN,'6a61c04946a4d000309ed102','партер, сектор а','17','16'],
}
// node scripts/check-unmapped-seats.mjs /path/to/fixtures (mht.json, nations.json, bdt.json, circus.json, vak.json, mdm.json, maly.json, ramt.json, host.json [Современник])
// Only public layout data is needed. All offers and HTTP responses are fixtures.
import {SHALOM_MAIN,shalomMainMap} from '../../backend/services/shalomMainStage.js'
import {vakhtangovAdditionalMap, NEW_STAGE, STUDIO} from '../../backend/services/vakhtangovAdditionalStages.js'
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

for (const [arm,width] of [...Object.keys(cases).flatMap(k=>[[k,390],[k,1280]]),['mismatch',390],['mismatch',1280],['shalom',390],['unknown',390],['fold',390],['shalom',1280],['unknown',1280],['fold',1280],['ramt',390],['ramt',1280],['simonov',390],['simonov',1280],['simonovCached',390],['newPlan',390],['studioPlan',390],['newPlan',1280],['studioPlan',1280],['studio',390],['newStage',1280],['maly',390],['maly',1280],['vak',390],['vak',1280],['mdm',360],['mdm',1280],['box',390],['box',1280],['hodzha',390],['hodzha',1280],['chto',360],['chto',1280],['control',360],['new',390],['new',1280],['empty',360],['empty',1280],['hidden',390],['bdt',390],['circus',1280]]) {
 const shalom=arm==='shalom'||arm==='unknown'
 const mht=arm==='new'||arm==='control'
 const other=arm==='bdt'||arm==='circus'
 const fixture=cases[arm]
 const planId=fixture?.[0]??(arm==='newPlan'?NEW_STAGE:arm==='studioPlan'?STUDIO:null)
 const simonov=arm.startsWith('simonov')
 const alternate=arm==='ramt'||simonov||arm==='studio'||arm==='newStage'
 const file=arm==='mismatch'?'circus':arm==='fold'?'vak':arm==='ramt'?'ramt':alternate?'vak':arm==='maly'?'maly':arm==='mdm'||arm==='vak'?arm:arm==='box'?'circus':arm==='chto'?'bdt':mht?'mht':other?arm:'nations'
 const map=fixture?await resolveProductionPlan({
    query:async()=>({rows:[JSON.parse(readFileSync(process.argv[2]+'/host.json','utf8'))]})
 },fixture[0],fixture[1])??{stage_external_id:fixture[0],title:'Театр Наций'}:shalom?shalomMainMap(SHALOM_MAIN):vakhtangovAdditionalMap(planId)??JSON.parse(readFileSync(process.argv[2]+'/'+file+'.json','utf8'))
 const stageId=simonov?(arm==='simonovCached'?'5f3deede08192a003157dc74':width===390?'67166acb58f79d00302775b4':'5f3def9308192a003157dc78'):arm==='studio'?'5f3def3508192a003157dc76':arm==='newStage'?'5f3dee4f08192a003157dc71':map.stage_external_id
 if(arm==='simonovCached') { map.stage_external_id=stageId; map.layout_json.pbilet.layoutId='stale' }
 const dt=arm==='hockey'?'2026-12-22T20:30':arm==='guest'?'2027-01-28T19:00':'2035-02-20T16:00:00.000Z'
 const context={repertoireId:fixture?fixture[1]:arm==='chto'?'6735c3a8569a15f2087ba45d':arm==='hodzha'?'6735c3a7569a15f2087b9049':'0123456789abcdef01234567',title:arm==='newPlan'?'Питер Пэн':arm==='studioPlan'?'Матрёнин двор':arm==='vak'?'Мадемуазель Нитуш':arm==='mdm'?'Всё будет Челентано':arm==='box'?'Лепота':arm==='chto'?'Что делать':arm==='hodzha'?'Ходжа Насреддин':'Тестовый спектакль',stageId,publicSlug:'fixture-show',beginDateTime:dt,
 venueLabel:map.title,checkoutHideSeatList:arm==='hidden',stageMap:arm==='simonov'?null:{svg_markup_deferred:true}}
 const rows=arm==='vipCenter'?[['vip center','6',['35'],5100],['vip center','2',['20','21'],6800]]:
   arm==='historical'?[['партер','1',['6'],5100],['партер','9',['3','4'],6800]]:
   arm==='moscowHall'?[['партер б','8',['15'],5100],['балкон, центр','12',['37','38'],6800]]:
   arm==='bronnaya'?[['партер','10',['8'],5100],['балкон','1',['13','14'],6800]]:
   arm==='ordynka'?[['партер','2',['7'],5100],['ложа бенуара','1',['1','2'],6800]]:
   arm==='swallow'?[['амфитеатр','9',['8'],5100],['партер','11',['10','11'],6800]]:
   arm==='morning'?[['партер','3',['7'],5100],['основной сектор','1',['1','2','3','4'],6800]]:
   arm==='hockey'?[['сектор a0','13',['12'],5100],['сектор c2','1',['1','2','3','4'],6800]]:
   arm==='music'?[['1 амф серед','9',['6'],5100],['партер','10',['11'],6800]]:
   arm==='promenade'?[['входной билет','-',['1','2','3','4'],5100]]:fixture?[[fixture[2],fixture[3],[fixture[4]],5100],[arm==='kvnPlan'?'партер, сектор б':'партер',arm==='kvnPlan'?'12':'2',['3','4'],6800],[arm==='kvnPlan'?'ложа центр':'партер','1',['5','6'],8500]]:arm==='unknown'?[['партер','5',['0','0центр'],5100],['партер','1',['0','0'],6800]]:
   arm==='shalom'?[['партер','9',['26'],5100],['партер','2',['5','6'],6800],['партер','1',['7','8'],8500]]:
   arm==='fold'?[['амфитеатр откидное','4',['Б'],5100],['амфитеатр','4',['1','2'],6800],['бельэтаж откидное','1',['А'],8500]]:
   planId?[['партер',arm==='newPlan'?'12':'5',[arm==='newPlan'?'22':'7'],5100],['партер','2',['3','4'],6800],['партер','3',['2','3'],8500]]:alternate?[['партер','1',['1','2'],5100]]:arm==='maly'?[['ложа бельэтажа №3, левая сторона','1',['1'],5100],['ложа бельэтажа №1, левая сторона','1',['1'],6800]]:arm==='vak'?[['партер','17',['9'],5100],['партер откидное а','1',['А'],6800],['ложа бенуара 2 левая сторона','1',['1','2','3','7','8'],8500]]
  :arm==='mismatch'?[['сектор в','22',['82','83','84','85'],5100],['сектор б','22',['82','83'],7650],['ложа е','2',['4'],10000]]
  :arm==='box'?[['ложа а','3',['1','2','3','4','5','6','7','8'],12750],['сектор в','3',['40','41'],7650]]
  :arm==='mdm'?[['амфитеатр','23',['62','63','64','65'],6800],['амфитеатр','28',['49','50'],6800]]
  :mht?[
  ['бенуар, ложа правая','0',['19','20'],4590],
  ['партер, откидные а','18',['А'],5100],
  ['балкон, левая сторона','3',['10','11'],16490],
  ['бельэтаж, середина','3',['6'],27550],
  ['ложа бельэтажа 1','1',['2','3'],39150],
  ['ложа бельэтажа 5','1',['2','3'],36250],
 ]:arm==='chto'?[['партер','3',['9','10','11','12'],27200],['партер','2',['13','14'],27200]]:arm==='bdt'?[['партер','3',['9','10','11','12'],27200]]
  :arm==='circus'?[['ложа е','21',['10','11','12','13','14','15'],5100],['сектор в','3',['40','41'],7650]]
  :[['партер','6',['18','19'],3400],['партер','6',['21'],5950],['партер','6',['21'],5800]]
 if(arm==='centralPark')rows.splice(1,2,['сектор б','1',['5'],6800],['сектор а','5',['10'],8500],['сектор г','1',['19'],10200])
 if(arm==='village')rows.splice(1,2,['сектор б','3',['1','2'],6800],['сектор а','5',['5'],8500])
 if(arm==='stepped')rows.push(['партер','7',['7'],10200])
 if(arm==='smallPlan')rows.push(['партер','1',['19.20'],20400])
 const data={context,sessions:[{eventDateTime:dt,minPrice:rows[0][3],seatCount:rows.reduce((n,r)=>n+r[2].length,0),offerCount:rows.length}],
  offersMeta:{scopedToSession:dt,cache:'hit'},offers:{Success:true,ResultData:rows.map(([Sector,Row,SeatList,price],j)=>({
   Id:'fixture-'+j,Extra:arm==='unknown'&&!j?['строго парой']:[],EventDateTime:dt,Sector,Row,SeatList,AgentPrice:String(price)}))}}
  const page=await browser.newPage({viewport:{width,height:width===360?800:960},hasTouch:true,serviceWorkers:'block'})
  page.setDefaultTimeout(4500)
  const errors=[]
  page.on('pageerror',e=>{errors.push(e.message);console.log(e.message.slice(0,100))})
  await page.addInitScript(arm=>{localStorage.setItem('bv_hall_v1',arm);window.trial=[];window.ym=(_id,action,params)=>{if(action==='params'&&params.hall_v1)window.trial.push(params.hall_v1)}},arm)
  await page.route('**/*',r=>{
    const req=r.request(),url=new URL(req.url()),p=url.pathname
    if(/reserve|payment|hold|checkout|orders/.test(p)&&p.startsWith('/api/'))errors.push(p.slice(0,55))
    if(url.origin!=='https://fixture.invalid'||req.method()!=='GET')return r.abort()
    if(req.isNavigationRequest())return r.fulfill({contentType:'text/html',body:'<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/stdin.css"><div id="root"></div><script type="module" src="/stdin.js"></script>'})
    if(files.has(p.slice(1)))return r.fulfill({contentType:p.endsWith('css')?'text/css':'text/javascript',body:files.get(p.slice(1))})
    return r.fulfill({json:p.includes('/resolve-slug/')?context:p.endsWith('/page')?data:p.endsWith('/map')?(arm==='simonov'?null:map):{sections:[],items:[],reviews:[]}})
  })
  await page.goto('https://fixture.invalid/ticket/fixture-show')
  if(arm==='promenade'||arm==='guestFuture'){
    await page.getByText(arm==='promenade'?'Спектакль-променад · Без закреплённых мест':'Список мест').first().waitFor()
    assert.equal(await page.locator('#ticket-hall-map canvas').count(),0)
    if(arm==='promenade'){
      const plus=page.getByRole('button',{name:'Добавить билет',exact:true}).first()
      await plus.click()
      await plus.click()
      await page.getByText('Билетов · 2').first().waitFor()
      await page.getByRole('button',{name:'Убрать билет',exact:true}).first().click()
      await page.getByText('Билетов · 1').first().waitFor()
      assert(!/ряд -|Подряд на ряду|Не у прохода/.test(await page.locator('body').innerText()))
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
      assert(await page.getByText('Билетов · 1').first().evaluate(e=>e.offsetHeight<34))
    }
    assert.deepEqual(errors,[])
    console.log(arm,width,'OK')
    await page.close()
    continue
  }
  if(arm==='unknown'){
    const details=page.locator('[data-seat-confirmation]')
    await details.waitFor({timeout:12000})
    assert.match(await details.innerText(),/ряд 5.*5.100.*только парой/)
    assert.equal(await page.locator('[data-unmapped-seats]').count(),0)
    assert.equal(await page.getByRole('button',{name:/^(0|0центр)$/}).count(),0)
    assert.equal(await page.locator('#ticket-request form').count(),1)
    assert.deepEqual(errors,[])
    console.log(arm,width,'OK')
    await page.close()
    continue
  }
  if(alternate){
    await page.getByText(arm==='ramt'?'Список мест':(simonov?'Симоновская сцена':arm==='studio'?'Студия':'Новая сцена')+' · Выбор мест').waitFor({timeout:12000})
    assert.equal(await page.locator('#ticket-hall-map canvas').count(),0)
    const seat=page.getByRole('button',{name:'1',exact:true}).first()
    await seat.click()
    await page.waitForTimeout(300)
    assert(await page.getByText(/5.100/).count()>0)
    assert.deepEqual(errors,[])
    console.log(arm,width,'OK')
    await page.close()
    continue
  }
  const block=page.locator('#ticket-hall-map')

  await block.evaluate(e=>e.scrollIntoView({block:'start'}))
  if(arm!=='chto')await block.locator('canvas').first().waitFor({state:'attached',timeout:12000})
  const list=block.locator('[data-unmapped-seats]')
  const chip=price=>block.locator('button').filter({hasText:price}).first()
  const cart=()=>page.evaluate(()=>JSON.parse(sessionStorage.getItem('ticket-cart-v1'))?.mapSelectedSeats??[])
  if(['mismatch','mdm','chto'].includes(arm)){
    const start=arm==='mismatch'?82:arm==='mdm'?62:9
    const button=list.getByRole('button',{name:new RegExp('Выбрать места '+start+'–'+(start+3))})
    await button.waitFor({timeout:12000})
    assert((await button.innerText()).replace(/\s/g,'').includes(String(rows[0][3]*4)+' ₽'.trim()))
    await button.click()
    await page.waitForTimeout(300)
    const group=await cart()
    assert.deepEqual(group.map(s=>s.seat),rows[0][2])
    assert(group.every(s=>s.offerId==='fixture-0'&&s.row===rows[0][1]&&s.sector===rows[0][0]))
    await list.getByRole('button',{name:/Снять выбор/}).click()
    await page.waitForTimeout(300)
    assert.equal((await cart()).length,0)
  }
  if(arm==='mismatch'){
    const zoom=await block.getByRole('button',{name:'Увеличить',exact:true}).boundingBox()
    const surface=await block.locator('canvas').first().boundingBox()
    assert(zoom && surface && zoom.y+zoom.height < surface.y+surface.height*0.35)
    if(process.env.HALL_SHOTS)await block.screenshot({path:process.env.HALL_SHOTS+'/mismatch'+width+'.png'})
    assert.equal(await list.locator('button[aria-label]').count(),4)
    assert.equal(await list.getByText(/Сектор в · ряд 22/i).count(),1)
    assert.equal(await list.getByText(/Сектор б · ряд 22/i).count(),0)
    assert.equal(await list.getByText(/ложа е/i).count(),0)
  }else if(arm==='maly'){
    await page.waitForTimeout(700)
    assert.equal(await list.count(),0)
    for(const price of [/5.100/,/6.800/]){
      await chip(price).click()
      await page.waitForTimeout(300)
      assert.equal(await list.count(),0)
      await chip(price).click()
    }
  }else if(arm==='mdm'||arm==='box'){
    await list.locator('button').first().waitFor()
    assert.equal(await list.locator('button[aria-label]').count(),arm==='box'?8:6)
    assert(await list.evaluate(e=>e.open))
    if(process.env.HALL_SHOTS)await list.screenshot({path:process.env.HALL_SHOTS+'/'+arm+width+'.png'})
    for(const n of arm==='box'?['1','8']:['64','65','49','50']){
      await list.getByRole('button',{name:new RegExp('место '+n+',')}).click()
      await page.waitForTimeout(300)
      const item=(await cart()).find(s=>s.seat===n)
      assert.equal(item?.row,arm==='box'?'3':Number(n)>60?'23':'28')
      assert.equal(item.priceKey,arm==='box'?'12750':'6800')
    }
    assert.equal((await cart()).length,arm==='box'?2:4)
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  }else if(shalom||arm==='fold'||planId||arm==='hodzha'||arm==='chto'||arm==='vak'){
    await page.waitForTimeout(900)
    if(shalom||['diary','tanya','line','detective'].includes(arm)){
      const zoom=await block.getByRole('button',{name:'Увеличить',exact:true}).boundingBox()
      const surface=await block.locator('canvas').first().boundingBox()
      assert(zoom && surface && zoom.y+zoom.height < surface.y+surface.height*0.35)
    }
    if(arm==='chto'){
      await block.getByText('План зала для «Что делать»').click()
      assert.equal(await block.locator('svg[role=img] circle').count(),400)
      assert.equal(await list.locator('button[aria-label]').count(),6)
      if(process.env.HALL_SHOTS)await block.screenshot({path:process.env.HALL_SHOTS+'/'+arm+width+'.png'})
      await list.getByRole('button',{name:/место 9,/}).click()
      await page.waitForTimeout(300)
      assert.equal((await cart())[0].seat,'9')
    }else{
      if(arm==='brother')assert.match(await block.innerText(),/Расположение мест ориентировочное/)
      if(arm==='detective')assert.match(await block.innerText(),/Ограниченный обзор · ряд 1, место 10/)
      if(arm==='chamber')assert.match(await block.innerText(),/начинается в Амфитеатре/)
      if(arm==='stepped'){
        assert.equal(await list.locator('button[aria-label*="место 7,"]').count(),1)
      }else if(arm==='swallow'||arm==='morning'||arm==='ordynka'){
        assert.equal(await list.locator('button[aria-label*="место "]').count(),arm==='morning'?4:2)
      }else if(arm==='music'||arm==='hockey'){
        assert.equal(await list.locator('button[aria-label*="место "]').count(),arm==='music'?1:2)
        if(arm==='hockey')assert.match(await block.innerText(),/19:46/)
      }else if(arm==='centralPark'){
        assert.equal(await list.locator('button[aria-label*="место 19,"]').count(),1)
      }else if(arm==='smallPlan'){
        assert.equal(await list.locator('button[aria-label*="19.20"]').count(),1)
      }else assert.equal(await list.count(),0)
      if(planId&&process.env.HALL_SHOTS)await block.screenshot({path:process.env.HALL_SHOTS+'/'+arm+width+'-overview.png'})
      // Locate the leftmost orange seat after any automatic zoom.
      const canvas=block.locator('canvas').first()
      if(planId||shalom||arm==='fold'){
        await canvas.evaluate(e=>e.scrollIntoView({block:'center',behavior:'instant'}))
        await page.waitForTimeout(300)
      }
      for(let attempt=0;attempt<3&&!(await cart()).length;attempt++){
        const point=await canvas.evaluate(c=>{
          const ctx=c.getContext('2d')
          const pixels=ctx.getImageData(0,0,c.width,c.height).data
          const box=c.getBoundingClientRect()
          let left=c.width,right=0,top=c.height,bottom=0
          for(let i=0;i<pixels.length;i+=4){
            if(pixels[i]<240||pixels[i+1]>155||pixels[i+1]<70||pixels[i+2]>55)continue
            const x=i/4%c.width,y=Math.floor(i/4/c.width)
            left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y)
          }
          if(!right)throw Error('Missing orange seats')
          return [box.x+(left+(bottom-top)/2)*box.width/c.width,box.y+(top+bottom)/2*box.height/c.height]
        })
        await page.mouse.click(...point)
        await page.waitForTimeout(600)
      }
      const [seat]=await cart()
      assert.equal(seat?.seat,shalom||arm==='fold'||planId?rows[0][2][0]:arm==='vak'?'9':'18')
      assert.equal(seat.row,shalom||arm==='fold'||planId?rows[0][1]:arm==='vak'?'17':'6')
      assert.equal(seat.priceKey,shalom||arm==='fold'||planId||arm==='vak'?'5100':'3400')
      assert.equal(seat.offerId,'fixture-0')
      if(['music','hockey','grand',...additionalRooms].includes(arm)){
        assert.equal(seat.sector,rows[0][0])
        const plus=block.getByRole('button',{name:'Увеличить',exact:true})
        await plus.evaluate(e=>e.scrollIntoView({block:"center",behavior:"instant"}))
        await plus.click()
        await page.waitForTimeout(350)
        assert.equal((await cart())[0].seat,seat.seat)
        await chip(/5.100/).evaluate(e=>e.scrollIntoView({block:"center",behavior:"instant"}))
        await chip(/5.100/).click()
        await page.waitForTimeout(350)
        assert.equal(await list.count(),0)
        await chip(/5.100/).click()
        if(['music','hockey','swallow','morning','ordynka'].includes(arm)){
          if(!await list.evaluate(e=>e.open))await list.locator('summary').click()
          const n=arm==='music'?'11':arm==='swallow'?'10':'1'
          await list.getByRole('button',{name:new RegExp('место '+n+',')}).click()
          await page.waitForTimeout(350)
          assert((await cart()).some(s=>s.seat===n&&s.offerId==='fixture-1'&&s.priceKey==='6800'))
        }
      }
      if(arm==='centralPark'||arm==='village')assert.equal(seat.sector,rows[0][0])
      if(arm==='centralPark'){
        if(!await list.evaluate(e=>e.open))await list.locator('summary').click()
        await list.getByRole('button',{name:/место 19,/}).click()
        await page.waitForTimeout(300)
        assert((await cart()).some(s=>s.seat==='19'&&s.row==='1'&&s.sector==='сектор г'&&s.offerId==='fixture-3'))
      }
      if(arm==='stepped'){
        if(!await list.evaluate(e=>e.open))await list.locator('summary').click()
        await list.getByRole('button',{name:/место 7,/}).click()
        await page.waitForTimeout(300)
        assert((await cart()).some(s=>s.seat==='7'&&s.row==='7'&&s.offerId==='fixture-3'))
      }
      if(process.env.HALL_SHOTS)await block.screenshot({path:process.env.HALL_SHOTS+'/'+arm+width+'.png'})
    }
  }else if(arm==='hidden'){
    assert.equal(await list.count(),0)
  }else if(other){
    if(arm==='circus'){
      assert(await list.evaluate(e=>e.open))
      if(process.env.HALL_SHOTS)await list.screenshot({path:process.env.HALL_SHOTS+'/boxE'+width+'.png'})
      await chip(/5.100/).click()
    }
    await list.locator('button').first().waitFor()
    assert.equal(await list.locator('button').count(),arm==='bdt'?4:6)
    await list.locator('button').first().click()
    await page.waitForTimeout(300)
    const [item]=await cart()
    assert.equal(item.offerId,'fixture-0')
    assert.equal(item.row,rows[0][1])
    assert.equal(item.seat,rows[0][2][0])
    assert.equal(item.priceKey,String(rows[0][3]))
  }else{
    await list.waitFor()
    if(mht){
      assert.equal(await page.getByText(/Ограниченный обзор · места 10, 11/).count(),1)
      assert.equal(await list.locator('button').count(),1)
      if(arm==='new'){
        const trial=block.locator('[data-hall-trial=mht]')
        await trial.waitFor()
        for (const [price,box] of [[/39.150/,'1'],[/36.250/,'5']]) {
          await chip(price).click()
          await trial.getByText('ложа бельэтажа '+box+' · ряд 1 · места 2, 3').first().waitFor()
          await chip(price).click()
        }
        await chip(/16.490/).click()
        await trial.getByText('Возможен ограниченный обзор').first().waitFor()
        await chip(/16.490/).click()
        await chip(/4.590/).click()
        await trial.getByText(/места 19, 20/).first().waitFor()
        if(process.env.HALL_SHOTS)await trial.screenshot({path:process.env.HALL_SHOTS+'/pair'+width+'.png'})
        await trial.getByRole('button',{name:'Выбрать места',exact:true}).first().click()
        await page.waitForTimeout(300)
        const pair=await cart()
        assert.deepEqual(pair.map(s=>s.seat).sort(),['19','20'])
        assert(pair.every(s=>s.sector==='бенуар, ложа правая'&&s.row==='0'&&s.priceKey==='4590'))
        await chip(/4.590/).click()
      }
      await chip(/27.550/).click()
    }else{
      assert(await list.evaluate(e=>e.open))
      assert.equal(await list.locator('button').count(),3)
      await chip(/3.400/).click()
      assert.equal(await list.locator('button').count(),2)
    }
    const seat=list.locator('button').first()
    await seat.click()
    await page.waitForTimeout(300)
    const expected=mht?'6':'18'
    assert((await cart()).some(s=>s.seat===expected&&s.offerId===(mht?'fixture-3':'fixture-0')&&s.priceKey===(mht?'27550':'3400')))
    assert.equal(await seat.getAttribute('aria-pressed'),'true')
    if(!mht){
      await chip(/5.950/).click()
      assert.equal(await list.locator('button').count(),3)
    }
    await seat.click()
    await page.waitForTimeout(300)
    assert(!(await cart()).some(s=>s.seat===expected))
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
    if(process.env.HALL_SHOTS)await list.screenshot({path:process.env.HALL_SHOTS+'/'+arm+width+'.png'})
  }
  if(arm==='empty'&&width===1280){
    await block.getByRole('button',{name:'На весь экран'}).first().click()
    const dialog=page.getByRole('dialog').last()
    await dialog.locator('[data-unmapped-seats] button').first().click()
    await page.waitForTimeout(300)
    assert.equal((await cart())[0].seat,'18')
  }
  assert.deepEqual(errors,[])
  console.log(arm,width,'OK')
  await page.close()
}
}finally{await browser.close()}
