import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const { createClient }=require('../stubs/api/gigachat')
const { createService }=require('../stubs/api/service')
const { COUNTRIES }=require('../stubs/api/catalog')
const { generatePlan }=require('../stubs/api/generator')
const { search, localAnswer }=require('../stubs/api/catalog-chat')

const draft={country:'italy',startDate:'2030-05-05',endDate:'2030-05-10',budget:180000,travelers:2}
const noKey={MIN_GENERATION_MS:0}
const user=content=>({role:'user',content})
const request=(api,...messages)=>api('POST','/assistant/chat',{messages})
const json=(data,status=200)=>new Response(JSON.stringify(data),{status})
const completion=msg=>json({choices:[{message:{role:'assistant',content:'',...msg}}]})
const hotel={id:'hotel-1',name:'Test hotel',area:'Центр',tier:3,basePrice:5700}
const custom={
  title:'Италия у моря',
  cities:[{id:'genoa',name:'Генуя',nights:5,hotels:[hotel,{...hotel,id:'hotel-2',name:'Второй отель',priceStatus:'verified'}],
    sights:[{title:'Старый порт',description:'Прогулка у моря',type:'walk'}]}],
  hotels:{genoa:'hotel-2'},days:[{date:draft.startDate,theme:'Прогулка по порту',note:'Начните с набережной.'}],
}

test('missing credentials: status, message, clarification, trip, reopen',async()=>{
  const api=createService(noKey)
  assert.equal((await api('GET','/assistant/status')).data.configured,false)
  const first=user('Составь маршрут по Грузии на неделю вдвоём')
  const r=await request(api,first)
  assert.match(r.data.reply,/дату начала/)
  const {data}=await request(api,first,{role:'assistant',content:r.data.reply},user('С 7 мая 2030, 170 000 рублей'))
  assert.equal(data.provider,'atlas')
  assert.equal(data.trip.days.length,7)
  assert.equal(data.trip.request.travelers,2)
  assert.equal(data.trip.request.budget,170000)
  assert.equal(data.trip.country.id,'georgia')
  assert.equal((await api('GET','/trips/'+data.trip.id)).data.trip.id,data.trip.id)
})
test('catalogue: dates and budget formats, comparison, advice and unknown country',async()=>{
  const api=createService(noKey)
  for (const q of ['Собери маршрут в Японию с 12 по 15 марта 2030 за 200 тыс. ₽','Составь маршрут в Японию 12.03.2030 — 15.03.2030 за 200к','Япония 2030-03-12 — 2030-03-15, 200000 ₽']) {
    const {data}=await request(api,user(q))
    assert.equal(data.trip?.country.id,'japan',q)
    assert.equal(data.trip.days.length,4)
    assert.equal(data.trip.request.budget,200000)
  }
  const comparison=localAnswer([user('Сравни Армению и Грузию')])
  assert.equal(comparison.ids.length,2)
  assert.match(localAnswer([user('Что посмотреть в Киото?')]).reply,/Киото/)
  assert.ok(search({month:6,budget:130000,travelers:2}).every(i=>i.price<=130000))
  assert.equal((await request(api,user('Маршрут в Перу на 10–15 июля 2030, 120000 ₽'))).data.trip,undefined)
})
test('strict dates, countries, travellers, malformed messages and role filtering',async()=>{
  const api=createService(noKey)
  for(const update of [{startDate:'2030-02-30'},{country:'xx'},{travelers:9},{travelers:0},{budget:NaN},{budget:1000},{endDate:'2030-06-10'}]){
    assert.equal((await api('POST','/trips/generate',{...draft,...update})).status,400)
  }
  for(const m of [user('   '),user('x'.repeat(4001)),{role:'system',content:'test'},{role:'assistant',content:'test'}]) assert.equal((await request(api,m)).status,400)
})
test('16 countries: short and long trips, nights, budget, hotel rates and transfer consistency',()=>{
  for(const c of COUNTRIES) for(const length of [2,7,21]) for(const travelers of [1,8]){
    const t=generatePlan({...draft,country:c.id,endDate:'2030-05-'+String(length+4).padStart(2,'0'),budget:30000,travelers})
    assert.equal(t.days.length,length)
    assert.equal(t.cities.reduce((n,s)=>n+s.nights,0),length-1)
    assert.equal(t.budget.categories.reduce((n,s)=>n+s.amount,0),30000)
    assert.ok(t.hotels.every(h=>c.cities.find(city=>city.id===h.cityId).hotels.some(x=>x.name===h.name && h.pricePerNight===x.basePrice)))
    assert.deepEqual(t.transfers,t.days.filter(d=>d.transfer).map(d=>d.transfer))
    assert.equal(t.budget.estimatedStay,t.hotels.reduce((n,h)=>n+h.total,0))
    assert.ok(t.days.every(d=>d.events.every((e,i)=>!i||d.events[i-1].time<e.time)))
  }
})
test('mocked HTTPS: OAuth, tool call, returned function data and token reuse',async()=>{
  let calls=0
  const client=createClient({GIGACHAT_CREDENTIALS:'test-secret'},async(url,init)=>{
    calls++
    assert.equal(init.redirect,'error')
    if (calls===1) {
      assert.equal(url,'https://ngw.devices.sberbank.ru:9443/api/v2/oauth')
      assert.equal(init.headers.Authorization,'Basic test-secret')
      assert.match(init.headers.RqUID,/^[0-9a-f-]{36}$/)
      assert.equal(init.body,'scope=GIGACHAT_API_PERS')
      return json({access_token:'test-token',expires_at:Date.now()+1800000})
    }
    assert.equal(url,'https://api.giga.chat/v1/chat/completions')
    assert.equal(init.headers.Authorization,'Bearer test-token')
    const payload=JSON.parse(init.body)
    assert.equal(payload.model,'GigaChat')
    assert.equal(payload.messages[0].role,'system')
    if(calls===2)return completion({function_call:{name:'get_destination_details',arguments:'{"country":"italy"}'},functions_state_id:'state'})
    assert.equal(payload.messages.at(-2).functions_state_id,'state')
    assert.equal(payload.messages.at(-1).role,'function')
    assert.equal(JSON.parse(payload.messages.at(-1).content).name,'Италия')
    return completion({content:'В Риме начните с Колизея.'})
  })
  const result=await request(createService(noKey,client),user('Что посмотреть в Риме?'))
  assert.equal(result.data.provider,'gigachat')
  assert.ok(result.data.reply.includes('Колизея'))
  assert.equal(calls,3)
  assert.doesNotMatch(JSON.stringify(result),/test-token|test-secret/)
})
test('new AI cities, sights, selected hotel, days survive from chat through generator',async()=>{
  const client={configured:true,model:'GigaChat',complete:async input=>input.functions?
    {function_call:{name:'create_trip_plan',arguments:draft}}:{content:JSON.stringify(custom)}}
  const api=createService(noKey,client)
  const {data}=await request(api,user('Составь маршрут в Италию с 5 по 10 мая 2030. 180000 ₽ на двоих.'))
  const {trip}=data
  assert.equal(trip.meta.source,'gigachat')
  assert.equal(trip.cities[0].name,'Генуя')
  assert.equal(trip.hotels[0].name,'Второй отель')
  assert.equal(trip.hotels[0].priceStatus,'estimated')
  assert.equal(trip.hotels[0].pricePerNight,5700)
  assert.equal(trip.days[0].title,'Прогулка по порту')
  assert.ok(trip.days[0].events.some(e=>e.title==='Старый порт'))
  assert.equal((await api('POST','/trips/generate',draft)).data.trip.cities[0].name,'Генуя')
})
test('invalid plan or GigaChat error is clearly identified, never leaks raw data',async()=>{
  for (const bad of ['bad-json',JSON.stringify({...custom,cities:[...custom.cities,...custom.cities]})]) {
    const api=createService(noKey,{configured:true,complete:async()=>({content:bad})})
    const {data}=await api('POST','/trips/generate',draft)
    assert.equal(data.trip.meta.source,'atlas')
    assert.equal(data.meta.aiFallback,true)
    assert.ok(data.trip.meta.notice)
  }
  const fail=createService(noKey,{configured:true,complete:async()=>{throw Object.assign(new Error('test-private'),{status:429})}})
  const {data}=await request(fail,user('Что взять в Италию?'))
  assert.match(data.notice,/лимит/)
  assert.doesNotMatch(JSON.stringify(data),/test-private/)
  assert.equal(data.provider,'atlas')
})
test('refreshes after one 401, accepts expiry in seconds',async()=>{
  let auths=0
  const client=createClient({GIGACHAT_CREDENTIALS:'test'},async(url,init)=>{
    if(url.endsWith('oauth'))return json({access_token:'t'+(++auths),expires_at:Math.floor(Date.now()/1000)+1000})
    return init.headers.Authorization==='Bearer t1' ? json({},401) : completion({content:'ok'})
  })
  assert.equal((await client.complete({})).content,'ok')
  await client.complete({})
  assert.equal(auths,2)
})

test('home suggestions use matching places and do not mistake Russian words for city names',()=>{
  const mountains=localAnswer([user('Куда поехать в горы? Люблю пешие прогулки и природу.')])
  assert.match(mountains.reply,/Казбеги/)
  assert.doesNotMatch(mountains.reply,/Тбилиси|Бангкок|Чао Прайя/)
  const coast=localAnswer([user('Куда поехать к морю с бюджетом до 120 000 ₽?')])
  assert.match(coast.reply,/Батуми/)
  assert.doesNotMatch(coast.reply,/Севан/)
  const surprise=localAnswer([user('Удиви меня! Предложи необычные направления на неделю с бюджетом 150 000 ₽.')])
  assert.ok(surprise.ids.length>1)
  assert.equal(surprise.draft.budget,150000)
  const places=localAnswer([user('Какие достопримечательности в Киото, которые надо посетить?')])
  assert.deepEqual(places.ids,['japan'])
})

test('draft from the planner produces a matching route for each suggested country', async () => {
  const api = createService(noKey)
  for (const country of COUNTRIES) {
    const text='Составь маршрут. '+country.name+'. 2030-05-05 — 2030-05-11. 2 чел. 150000 ₽. темп спокойный. Гастрономия, Архитектура'
    const { data }=await request(api,user(text))
    assert.equal(data.trip?.country.id, country.id)
    assert.equal(data.trip.request.travelers, 2)
    assert.equal(data.trip.request.pace, 'calm')
    assert.equal(data.trip.days.length, 7)
    assert.equal(data.trip.request.budget, 150000)
    assert.equal(data.provider, 'atlas')
  }
})

test('personal Ultra request and an unavailable model are both handled explicitly', async () => {
  const client=createClient({GIGACHAT_CREDENTIALS:'test-key',GIGACHAT_MODEL:'GigaChat-3-Ultra'}, async (url, opts) => {
    if(url.endsWith('oauth')) return json({access_token:'test-token'})
    assert.equal(JSON.parse(opts.body).model,'GigaChat-3-Ultra')
    return json({message:'unexpected test-token'}, 404)
  })
  const {data}=await request(createService(noKey,client),user('Что посмотреть в Киото?'))
  assert.match(data.reply,/Киото/)
  assert.match(data.notice,/GIGACHAT_MODEL/)
  assert.equal(data.provider,'atlas')
  assert.doesNotMatch(JSON.stringify(data),/test-key|test-token/)
})
