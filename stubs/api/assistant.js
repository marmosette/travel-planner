const { z } = require('zod')
const { COUNTRIES, COUNTRY_BY_ID } = require('./catalog')
const { normalizeRequest, generatePlan } = require('./generator')
const { requestAiPlan } = require('./ai')
const { failureReason } = require('./gigachat')
const { localAnswer, search } = require('./catalog-chat')

const FUNCTIONS = [
  {
    name: 'search_destinations', description: 'Сравнить направления по месяцу и общему бюджету в рублях.',
    parameters: {type:'object', properties:{
      month:{type:'integer', description:'Номер месяца от 1 до 12'},
      budget:{type:'integer', description:'Общий бюджет в рублях'},
      interests:{type:'array',items:{type:'string'}, description:'Пляжи, Природа, Гастрономия, Музеи, История'},
      travelers:{type:'integer', description:'Число путешественников'},
    }},
  },
  {
    name:'get_destination_details',description:'Узнать города, места, отели и ориентиры цен по стране.',
    parameters:{type:'object',properties:{country:{type:'string',description:'id страны'}},required:['country']},
  },
  {
    name:'create_trip_plan', description:'Создать маршрут по просьбе пользователя. Страна, обе даты и общий бюджет должны быть известны.',
    parameters:{ type:'object', properties:{
      country:{type:'string',description:'id страны из каталога либо surprise'},
      startDate:{type:'string',description:'Дата начала YYYY-MM-DD'},
      endDate:{type:'string',description:'Дата окончания YYYY-MM-DD'},
      travelers:{type:'integer',description:'Число человек, от 1 до 8'},
      budget:{type:'integer',description:'Общий бюджет в рублях'},
      interests:{type:'array',items:{type:'string'},description:'Интересы по-русски'},
      pace:{type:'string', enum:['calm','balanced','active']},
      notes:{type:'string',description:'Города, пожелания и ограничения'},
    },required:['country','startDate','endDate','budget'] },
  },
]

const chatSchema = z.object({
  messages:z.array(z.object({role:z.enum(['user','assistant']),content:z.string().trim().min(1).max(4000)})).min(1).max(16),
})
function history(body) {
  const result=chatSchema.safeParse(body)
  if (!result.success || result.data.messages.at(-1).role !== 'user') throw new Error('Отправьте сообщение длиной до 4000 символов.')
  const messages=result.data.messages
  let total=messages.reduce((sum,m)=>sum+m.content.length,0)
  while (total>14000 || messages[0].role!=='user') total-=messages.shift().content.length
  return messages
}

function checkedRequest(raw) {
  const request = normalizeRequest(raw)
  const earliest = new Date(Date.now()-86400000).toISOString().slice(0,10)
  if (request.startDate<earliest) throw new Error('Похоже, дата начала уже прошла. Выберите новые даты.')
  return request
}

async function plan(request, client, deadline) {
  const trip=generatePlan(request)
  if (!client.configured) return trip
  try {
    const ai=await requestAiPlan(trip, request, client, deadline)
    return generatePlan(request, {
      ...ai, country:trip.country.id, cityPlan:ai.cities, aiTips:ai.tips, source:'gigachat',
    })
  } catch (error) {
    trip.meta.notice=failureReason(error)+' Маршрут составлен по каталогу.'
    return trip
  }
}
async function create(raw,client,deadline) {
  let request
  try { request=checkedRequest(raw) }
  catch(e) { return {reply:e.message+' Уточните параметры поездки.'} }
  const trip=await plan(request,client,deadline)
  return {
    trip, reply:trip.cities.map(c=>c.name).join(' → ')+'. '+(trip.aiNote || 'Составил план по дням, подобрал жильё и распределил расходы.')+' Цены ориентировочные.',
    notice:trip.meta.notice,
  }
}

function argumentsOf(call) {
  const raw=typeof call.arguments==='string' ? JSON.parse(call.arguments) : call.arguments
  return z.record(z.unknown()).parse(raw)
}
async function runAssistantTurn(messages,client) {
  const deadline=Date.now()+80000
  let notice
  if (client.configured) {
    const conversation=[{role:'system',content:`Ты — Атлас, помощник в путешествиях. Сегодня ${new Date().toISOString().slice(0,10)}. Отвечай кратко на русском, без Markdown. Не обещай бронь и не выдумывай свежие данные. Цены только ориентировочные, за визами и правилами въезда направляй на сайт консульства. Для поиска используй search_destinations, для деталей get_destination_details. Планы доступны для ${COUNTRIES.map(c=>c.id+'='+c.name).join(', ')}. По другим странам можешь отвечать текстом. Если просят маршрут и указали направление, даты и общий бюджет, вызови create_trip_plan. Длительность считай включительно. Недостающие данные уточняй, не придумывай. Не говори, что план создан, пока не вызвал функцию.`},...messages]
    const ids=new Set()
    try {
      for (let step=0;step<4;step++) {
        const msg=await client.complete({messages:conversation,functions:FUNCTIONS,function_call:step===3?'none':'auto'},deadline)
        const call=msg.function_call
        if (!call) return {provider:'gigachat',reply:msg.content.trim(),ids:[...ids]}
        const args=argumentsOf(call)
        if (call.name==='create_trip_plan') {
          const result=await create(args,client,deadline)
          return {...result,provider:result.trip?.meta.source || 'gigachat'}
        }
        let data
        if (call.name==='search_destinations') {
          data=search(z.object({budget:z.number().positive().optional(),month:z.number().int().min(1).max(12).optional(),interests:z.array(z.string()).max(8).optional(),travelers:z.number().int().min(1).max(8).optional()}).parse(args))
          for (const item of data) ids.add(item.id)
        } else if (call.name==='get_destination_details') {
          const c=COUNTRY_BY_ID.get(args.country) || COUNTRIES.find(x=>x.name===args.country)
          if (c) {
            ids.add(c.id)
            data={name:c.name,description:c.description,tips:c.tips,months:c.bestMonths,cities:c.cities.map(s=>({
              name:s.name,highlights:s.highlights.map(h=>h.title),hotels:s.hotels.map(h=>({name:h.name,area:h.area,estimate:h.basePrice})),
            }))}
          } else data={error:'Нет в каталоге'}
        } else throw new Error('Неизвестный инструмент')
        conversation.push(msg,{role:'function',name:call.name,content:JSON.stringify(data)})
      }
    } catch(e) { notice=failureReason(e)+' Ответ по каталогу.' }
  }
  const local=localAnswer(messages)
  const result=local.create ? await create(local.create,{configured:false},deadline) : local
  if (notice && result.trip) result.trip.meta.notice=notice
  return {...result,provider:'atlas',notice}
}

module.exports={history,checkedRequest,plan,runAssistantTurn}
