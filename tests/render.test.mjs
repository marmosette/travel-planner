import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { randomBytes } from 'node:crypto'
import { createRenderApi } from '../server/render-api.mjs'
import { verifyAddress } from '../scripts/connect-render.mjs'

const origin='https://ift-1.brojs.ru'
const env={ATLAS_DEMO_CODE:randomBytes(16).toString('hex')}
const demoChat={messages:[{role:'user', content:'Что посмотреть в Киото?'}]}
function post(data) {
  return {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(data)}
}
async function fixture(t, configured=true) {
  let calls=0
  const client={configured,model:'fixture',async complete() {
    calls++
    return {content:'Вызов учебной модели.'}
  }}
  const server=createRenderApi(env,client).listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(() => server.close())
  const base='http://127.0.0.1:'+server.address().port
  const request = (path,options={},token) => fetch(base+'/api/'+path,{
    ...options,headers:{Origin:origin, ...options.headers, ...(token?{Authorization:'Bearer '+token}:{})},
  })
  return {base,request,calls:()=>calls}
}

test('BroJS can preflight API calls. Unlisted origins do not reach the assistant',async t=>{
  const {request,calls}=await fixture(t)
  const preflight=await request('assistant/chat',{method:'OPTIONS',headers:{'Access-Control-Request-Method':'POST','Access-Control-Request-Headers':'authorization,content-type'}})
  assert.equal(preflight.status,204)
  assert.equal(preflight.headers.get('access-control-allow-origin'),origin)
  assert.match(preflight.headers.get('access-control-allow-headers'),/Authorization/i)
  const rejected=await request('assistant/chat',{...post(demoChat),headers:{Origin:'https://ift-1.brojs.ru.invalid'}})
  assert.equal(rejected.status,403)
  assert.equal(rejected.headers.get('access-control-allow-origin'),null)
  assert.equal(calls(),0)
})

test('Access code unlocks the AI. Anonymous traffic only uses the catalogue',async t=>{
  const {request,calls}=await fixture(t)
  const health=await request('health')
  assert.equal(health.status,200)
  assert.ok(!(await health.text()).includes(env.ATLAS_DEMO_CODE))
  const status=await (await request('assistant/status')).json()
  assert.equal(status.accessRequired,true)
  assert.equal(status.configured,false)
  const anon=await (await request('assistant/chat',post(demoChat))).json()
  assert.equal(anon.provider,'atlas')
  assert.match(anon.reply,/Киото/)
  assert.equal((await request('assistant/session',post({code:'wrong'}))).status,401)
  assert.equal((await request('assistant/chat',post(demoChat),'wrong')).status,401)
  assert.equal(calls(),0)
  const {token}=await (await request('assistant/session',post({code:env.ATLAS_DEMO_CODE}))).json()
  assert.equal(token.length,64)
  const authStatus=await (await request('assistant/status',{},token)).json()
  assert.equal(authStatus.configured,true)
  assert.equal(authStatus.session,true)
  const message=await (await request('assistant/chat',post(demoChat),token)).json()
  assert.equal(message.provider,'gigachat')
  assert.equal(message.reply,'Вызов учебной модели.')
  assert.equal(calls(),1)
})

test('Render never silently publishes an unprotected GigaChat client',async t=>{
  assert.throws(()=>createRenderApi({},{configured:true}),/ATLAS_DEMO_CODE/)
  const {request}=await fixture(t,false)
  const status=await (await request('assistant/status')).json()
  assert.equal(status.configured,false)
  assert.equal(status.accessRequired,false)
  const reply=await (await request('trips/generate',post({country:'italy',budget:180000,travelers:2,startDate:'2030-05-01',endDate:'2030-05-04',interests:[],pace:'calm'}))).json()
  assert.equal(reply.trip.meta.source,'atlas')
  assert.equal(reply.trip.days.length,4)
  assert.equal((await request('trips/'+reply.trip.id)).status,200)
})

test('Setup verifies Atlas, CORS and authentication before using the public URL',async t=>{
  const {base}=await fixture(t)
  const host='https://test-setup.onrender.com'
  const local=(url,options)=>fetch(base+new URL(url).pathname,options)
  assert.equal(await verifyAddress(host+'/api/',local),host)
  for(const url of ['http://test.onrender.com','https://example.com','https://a.onrender.com?key=data','https://name@a.onrender.com','https://a.onrender.com/path']){
    await assert.rejects(verifyAddress(url,local),/HTTPS/)
  }
  await assert.rejects(verifyAddress(host,async()=>new Response('html')),/разрешает/)
  await assert.rejects(verifyAddress(host,async()=>new Response('<html>',{headers:{'Access-Control-Allow-Origin':origin}})),/Атласа/)
})

test('Browser client chooses Render on BroJS, keeps local API locally and forgets expired sessions', async t=>{
  const {base,calls}=await fixture(t)
  const {default:ts}=await import('typescript')
  const {readFileSync}=await import('node:fs')
  const {runInNewContext}=await import('node:vm')
  const renderOrigin='https://atlas-test.onrender.com'
  const targets=[]
  const window={location:{hostname:'ift-1.brojs.ru'},setTimeout,clearTimeout,__BROJS_CONFIG__:{config:{'travelplanner.api':'/api'}}}
  let invalidate=false
  async function transport(url,options) {
    targets.push(url)
    assert.ok(url.startsWith(renderOrigin + '/api/'))
    const headers={...options.headers, Origin:origin}
    if (headers.Authorization && invalidate) headers.Authorization='Bearer invalid'
    return fetch(base+new URL(url).pathname,{...options,headers})
  }
  function load(name, deps) {
    const source=readFileSync(new URL('../src/services/'+name+'.ts',import.meta.url),'utf8')
    const {outputText}=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS,esModuleInterop:true}})
    const exports={}
    runInNewContext(outputText,{exports,require:id=>deps[id],window,fetch:transport,AbortController,DOMException})
    return exports
  }
  const urls=load('apiBaseUrl',{'./render.json':{url:renderOrigin}})
  assert.equal(urls.getApiBaseUrl('localhost'),'/api')
  assert.equal(urls.getApiBaseUrl('127.0.0.1'),'/api')
  assert.equal(urls.getApiBaseUrl('ift-1.brojs.ru','/api'),renderOrigin+'/api')
  const {api}=load('api',{'./apiBaseUrl':urls})
  assert.equal((await api.status()).accessRequired,true)
  assert.equal((await api.getCountries()).countries.length,16)
  await api.unlock(env.ATLAS_DEMO_CODE)
  assert.equal((await api.status()).session,true)
  assert.equal((await api.chat(demoChat.messages)).provider,'gigachat')
  invalidate=true
  assert.equal((await api.status()).accessRequired,true)
  assert.equal((await api.chat(demoChat.messages)).provider,'atlas')
  invalidate=false
  await api.unlock(env.ATLAS_DEMO_CODE)
  api.lock()
  assert.equal((await api.chat(demoChat.messages)).provider,'atlas')
  assert.equal(calls(),1)
  assert.equal(targets.some(url=>url.includes(env.ATLAS_DEMO_CODE)),false)
})
