const { COUNTRIES, getCountryOptions, getFeaturedCountries } = require('./catalog')
const { createClient } = require('./gigachat')
const { history, checkedRequest, plan, runAssistantTurn } = require('./assistant')

function createService(env, client = createClient(env)) {
  const trips=new Map()
  let busy=false
  function remember(trip) {
    if (!trip) return
    trips.set(trip.id,trip)
    if (trips.size>100) trips.delete(trips.keys().next().value)
  }
  const options=getCountryOptions()
  const publicCountry=c=>({...options.find(x=>x.id===c.id),description:c.description})
  const ok=data=>({status:200, data})
  const error=(status,error)=>({status,data:{error}})
  return async function handle(method,path,body) {
    if (method==='GET') {
      if (path==='/assistant/status') return ok({configured:client.configured,provider:'GigaChat',model:client.model})
      if (path==='/health') return ok({ok:true,service:'travelplanner',aiConfigured:client.configured,model:client.model,countries:options.length})
      if (path==='/countries') return ok({countries:options,featured:getFeaturedCountries().map(publicCountry)})
      if (path.startsWith('/countries/')) {
        const country=COUNTRIES.find(c=>c.id===path.slice(11))
        if (!country) return error(404,'Направление не найдено')
        return ok({country:publicCountry(country),cities:country.cities.map(c=>({
          id:c.id,name:c.name,tagline:c.tagline,scene:c.scene,highlights:c.highlights.slice(0,4).map(h=>h.title),
          hotels:c.hotels.map(({id,name,tier,rating})=>({id,name,tier,rating})),
        }))})
      }
      if (path.startsWith('/trips/')) {
        const trip=trips.get(path.slice(7))
        return trip ? ok({trip}) : error(404,'Маршрут не найден')
      }
    }
    if (method!=='POST' || !['/trips/generate','/assistant/chat'].includes(path)) return error(404,'Метод не найден')
    const chat=path==='/assistant/chat'
    let input
    try { input=chat ? history(body) : checkedRequest(body || {}) }
    catch(e) { return error(400,e.message) }
    if (client.configured && busy) return error(429,'Атлас ещё готовит предыдущий ответ. Попробуйте через несколько секунд.')
    const start=Date.now()
    busy=true
    try {
      if (chat) {
        const result=await runAssistantTurn(input,client)
        remember(result.trip)
        return ok(result)
      }
      const trip=await plan(input,client)
      remember(trip)
      const wait=Math.min(2500,Number(env.MIN_GENERATION_MS ?? 550))-(Date.now()-start)
      if (wait>0) await new Promise(done=>setTimeout(done,wait))
      return ok({trip,meta:{source:trip.meta.source,model:trip.meta.model,aiConfigured:client.configured,aiFallback:Boolean(trip.meta.notice),generatedInMs:Date.now()-start}})
    } catch {
      return error(500,'Не удалось обработать запрос. Попробуйте ещё раз.')
    } finally { busy=false }
  }
}
module.exports={createService}
