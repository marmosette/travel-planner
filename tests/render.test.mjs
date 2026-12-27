
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createRenderApi } from '../server/render-api.mjs'
import { verifyAddress } from '../scripts/connect-render.mjs'

const origin='https://ift-1.brojs.ru'
const env={}
const person={name:'Фауст',email:'faust@example.com',password:'wertherwerther'}
const demoChat={messages:[{role:'user', content:'Что посмотреть в Киото?'}]}
function post(data) {
  return {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(data)}
}
const cleanup=[]
afterEach(()=>{ while(cleanup.length) cleanup.pop()() })
async function fixture(configured=true) {
  let calls=0
  const client={configured,model:'fixture',async complete() {
    calls++
    return {content:'Вызов учебной модели.'}
  }}
  const server=createRenderApi(env,client).listen(0,'127.0.0.1')
  await once(server,'listening')
  cleanup.push(() => { server.closeAllConnections(); server.close() })
  const base='http://127.0.0.1:'+server.address().port
  const request = (path,options={},token) => fetch(base+'/api/'+path,{
    ...options,headers:{Origin:origin, ...options.headers, ...(token?{Authorization:'Bearer '+token}:{})},
  })
  return {base,request,calls:()=>calls}
}

test('BroJS can preflight API calls. Unlisted origins do not reach the assistant',async ()=>{
  const {request,calls}=await fixture()
  const preflight=await request('assistant/chat',{method:'OPTIONS',headers:{'Access-Control-Request-Method':'POST','Access-Control-Request-Headers':'authorization,content-type'}})
  assert.equal(preflight.status,204)
  assert.equal(preflight.headers.get('access-control-allow-origin'),origin)
  assert.match(preflight.headers.get('access-control-allow-headers'),/Authorization/i)
  const rejected=await request('assistant/chat',{...post(demoChat),headers:{Origin:'https://ift-1.brojs.ru.invalid'}})
  assert.equal(rejected.status,403)
  assert.equal(rejected.headers.get('access-control-allow-origin'),null)
  assert.equal(calls(),0)
})

test('Signing in unlocks the AI. Guests only use the catalogue',async ()=>{
  const {request,calls}=await fixture()
  const status=await (await request('assistant/status')).json()
  assert.equal(status.accessRequired,true)
  assert.equal(status.configured,false)
  const anon=await (await request('assistant/chat',post(demoChat),'0'.repeat(64))).json()
  assert.equal(anon.provider,'atlas')
  assert.equal(calls(),0)
  const {token}=await (await request('auth/register',post(person))).json()
  assert.equal((await (await request('assistant/status',{},token)).json()).configured,true)
  const message=await (await request('assistant/chat',post(demoChat),token)).json()
  assert.equal(message.provider,'gigachat')
  assert.equal(calls(),1)
})

test('One account cannot spend the whole AI quota',async ()=>{
  jest.useFakeTimers({doNotFake:['nextTick','setImmediate','setTimeout','clearTimeout','setInterval','clearInterval','queueMicrotask']})
  cleanup.push(()=>jest.useRealTimers())
  jest.setSystemTime(new Date('2030-01-01T00:00:00Z'))
  const {request}=await fixture()
  const {token}=await (await request('auth/register',post(person))).json()
  const statuses=[]
  for(let i=0;i<31;i++){
    jest.setSystemTime(Date.now()+10_000)
    statuses.push((await request('assistant/chat',post(demoChat),token)).status)
  }
  assert.equal(statuses.filter(s=>s===200).length,30)
  assert.equal(statuses[30],429)
})

test('Without GigaChat the catalogue still works',async ()=>{
  const {request}=await fixture(false)
  const status=await (await request('assistant/status')).json()
  assert.equal(status.configured,false)
  assert.equal(status.accessRequired,false)
  const reply=await (await request('trips/generate',post({country:'italy',budget:180000,travelers:2,startDate:'2030-05-01',endDate:'2030-05-04',interests:[],pace:'calm'}))).json()
  assert.equal(reply.trip.meta.source,'atlas')
  assert.equal(reply.trip.days.length,4)
  assert.equal((await request('trips/'+reply.trip.id)).status,200)
})

test('Setup verifies Atlas, CORS and authentication before using the public URL',async ()=>{
  const {base}=await fixture()
  const host='https://test-setup.onrender.com'
  const local=(url,options)=>fetch(base+new URL(url).pathname,options)
  assert.equal(await verifyAddress(host+'/api/',local),host)
  for(const url of ['http://test.onrender.com','https://example.com','https://a.onrender.com?key=data','https://name@a.onrender.com','https://a.onrender.com/path']){
    await assert.rejects(verifyAddress(url,local),/HTTPS/)
  }
  await assert.rejects(verifyAddress(host,async()=>new Response('html')),/разрешает/)
  await assert.rejects(verifyAddress(host,async()=>new Response('<html>',{headers:{'Access-Control-Allow-Origin':origin}})),/Атласа/)
})

test('Browser client chooses Render on BroJS, keeps local API locally and forgets expired sessions', async ()=>{
  const {base,calls}=await fixture()
  const renderOrigin='https://atlas-test.onrender.com'
  const targets=[]
  const window={location:{hostname:'ift-1.brojs.ru'},setTimeout,clearTimeout,__BROJS_CONFIG__:{config:{'travelplanner.api':'/api'}}}
  async function transport(url,options) {
    targets.push(url)
    assert.ok(url.startsWith(renderOrigin + '/api/'))
    const headers={...options.headers, Origin:origin}
    return realFetch(base+new URL(url).pathname,{...options,headers})
  }
  const saved={window:global.window,fetch:global.fetch}
  const realFetch=global.fetch
  cleanup.push(()=>{ Object.assign(global,saved) })
  global.window=window
  global.fetch=(url,options)=>url.startsWith(renderOrigin) ? transport(url,options) : realFetch(url,options)
  jest.resetModules()
  jest.doMock('../src/services/render.json',()=>({url:renderOrigin}))
  const urls=require('../src/services/apiBaseUrl')
  assert.equal(urls.getApiBaseUrl('localhost'),'/api')
  assert.equal(urls.getApiBaseUrl('127.0.0.1'),'/api')
  assert.equal(urls.getApiBaseUrl('ift-1.brojs.ru','/api'),renderOrigin+'/api')
  const {api}=require('../src/services/api')
  assert.equal((await api.status()).accessRequired,true)
  assert.equal((await api.getCountries()).countries.length,16)
  const storage={}
  global.localStorage={getItem:k=>storage[k]??null,setItem:(k,v)=>{storage[k]=v},removeItem:k=>{delete storage[k]}}
  cleanup.push(()=>{ delete global.localStorage })
  await api.register(person.name,person.email,person.password)
  assert.equal((await api.status()).configured,true)
  assert.equal((await api.chat(demoChat.messages)).provider,'gigachat')
  await api.logout()
  assert.equal((await api.chat(demoChat.messages)).provider,'atlas')
  assert.equal(calls(),1)
})
