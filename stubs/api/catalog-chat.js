// This mode uses the catalogue and explicit rules. The UI identifies it separately from GigaChat.
const { COUNTRIES, normalize } = require('./catalog')
const { formatMoney, plural, parseDate } = require('./generator')

const roots = {
  georgia: 'грузи', armenia: 'армени', italy: 'итали', spain: 'испани', turkey: 'турци',
  portugal: 'португали', france: 'франци', morocco: 'марокко', japan: 'япони', uae: 'оаэ|эмират',
  thailand: 'таиланд|тайланд', russia: 'росси|рф|питер', greece: 'греци', czech: 'чехи',
  uzbekistan: 'узбекистан', montenegro: 'черногори',
}
const months = ['январ','феврал','март','апрел','ма[ейя]','июн','июл','август','сентябр','октябр','ноябр','декабр']
const fields = [
  [/побереж|пляж|мор[еяю]|купать/, 'Пляжи'], [/природ|гор[аы]|горам|горн|треккин|трекин/, 'Природа'],
  [/архитект/, 'Архитектура'], [/поесть|гастрон|кухн|(?:^|\s)ед[ауы](?![а-я])|попробовать/, 'Гастрономия'],
  [/истори/, 'История'], [/музе/, 'Музеи'], [/активн/, 'Активный отдых'], [/шопинг/, 'Шопинг'],
]
function cityMention(c, text) {
  return c.cities.find(city => {
    const stem=normalize(city.name).replace(/[аяьй]$/, '')
    return new RegExp('(?:^|[^а-я])'+stem+'(?:[а-яь]|ом|ой|ей|ем)?(?![а-я])').test(text)
  })
}
function mentions(text) {
  return COUNTRIES.filter(c => new RegExp('(?:^|[^а-яa-z])(' + roots[c.id] + '|' + c.id + ')').test(text) || cityMention(c,text))
}
const iso = (year,month,day) => [year,month,day].map(n => String(n).padStart(2,'0')).join('-')
const addDays = (date,n) => new Date(parseDate(date).valueOf() + 86400000*n).toISOString().slice(0,10)
function parseQuery(messages) {
  const state = {travelers:1, interests:[], pace:'balanced'}
  const now = new Date()
  const today = now.toISOString().slice(0,10)
  const queries = messages.filter(m=>m.role==='user').map(m=>normalize(m.content))
  for (const q of queries) {
    const found = mentions(q)
    if (found.length) state.countries = found
    if (!found.length && /удиви|сюрприз/.test(q)) state.countries = []
    const guests = q.match(/(\d+)\s*(?:чел|турист|взросл|путешествен)/)
    if (guests) state.travelers = +guests[1]
    else if (/вдвоем|двоих|двух человек|нас двое|на двоих/.test(q)) state.travelers=2
    else if (/втроем|троих|трое/.test(q)) state.travelers=3
    else if (/один|одна|одного/.test(q)) state.travelers=1
    const budget = q.match(/(\d{1,3}(?:[ \u00a0]\d{3})+|\d+(?:[.,]\d+)?)\s*(тыс|млн|[кk](?![а-я])|руб|р\.|₽)/)
    const plain = q.match(/(?:^|[^\d])(\d{1,3}(?:[ \u00a0]\d{3})+|\d{5,7})(?!\d)/)
    if (budget || plain) {
      const num = Number((budget || plain)[1].replace(/\s/g,'').replace(',','.'))
      state.budget = Math.round(num * (budget?.[2] === 'млн' ? 1e6 : /тыс|[кk]/.test(budget?.[2]) ? 1000 : 1))
    }
    const period = q.match(/(\d+)\s*(дн|день|дня|ноч)/)
    if (period) state.duration = +period[1] + Number(period[2]==='ноч')
    else if (/недел/.test(q)) state.duration = /две недели|2 недели/.test(q) ? 14 : 7
    else if (/выходн/.test(q)) state.duration = 2
    const m = months.findIndex(stem => new RegExp('(?:^|[^а-я])' + stem).test(q))
    if (m >= 0) state.month = m + 1
    const explicit = [...q.matchAll(/(\d{4})-(\d\d)-(\d\d)|(\d{1,2})\.(\d{1,2})\.(\d{4})/g)]
      .map(a=>a[1]?a[0]:iso(a[6],a[5],a[4]))
    const words = [...q.matchAll(new RegExp('(?:^|[^0-9])(\\d{1,2})\\s+(' + months.join('|') + ')[а-я]*(?:\\s+(20\\d{2})(?!\\d))?', 'g'))]
    if (!explicit.length && words.length) {
      const range = q.match(/(\d{1,2})\s*(?:по|до|[—–-])\s*\d{1,2}\s+[а-я]+/)
      const firstMonth = months.findIndex(stem=>new RegExp('^'+stem).test(words[0][2]))+1
      let year = Number(words[0][3] || words[1]?.[3] || now.getUTCFullYear())
      if (!words.some(a=>a[3]) && iso(year,firstMonth,range?.[1] || words[0][1]) < today) year++
      if (range && words.length===1) explicit.push(iso(year,firstMonth,range[1]))
      for (const a of words) {
        const month = months.findIndex(stem=>new RegExp('^'+stem).test(a[2]))+1
        explicit.push(iso(a[3] || year + Number(month<firstMonth),month,a[1]))
      }
    }
    if (explicit.length) {
      if (explicit.length===1 && state.startDate && !state.endDate && !/^с /.test(q)) state.endDate=explicit[0]
      else [state.startDate,state.endDate]=explicit
      state.month=Number(state.startDate.slice(5,7))
    }
    if (state.duration && state.duration<=21 && parseDate(state.startDate) && (!state.endDate || (period && explicit.length < 2))) {
      state.endDate=addDays(state.startDate,state.duration-1)
    }
    for (const [pattern,name] of fields) if (pattern.test(q) && !state.interests.includes(name)) state.interests.push(name)
    if (/без музе/.test(q)) state.interests=state.interests.filter(i=>i!=='Музеи')
    if (/спокой|не спеш/.test(q)) state.pace='calm'
    if (/активн/.test(q)) state.pace='active'
  }
  state.intent = Boolean(state.budget && state.duration) || queries.some(q=>/маршрут|состав|спланир|соб[еи]р|распиш|сделай план|хочу поехать|план поезд/.test(q))
  state.latest = queries.at(-1)
  state.notes=queries.join('. ').slice(-500)
  return state
}

const interestMap = { 'Пляжи':['beach'], 'Природа':['nature','view'], 'Гастрономия':['food'], 'История':['culture'], 'Музеи':['culture'], 'Архитектура':['culture','walk'], 'Активный отдых':['walk','nature'], 'Шопинг':['shop'] }
const wantsMountains = /(?:^|[^а-я])гор(?:ы|ах|ам|ные|ный|ную|ного|ных)(?![а-я])|треккинг/
const wantsSea = /(?:^|[^а-я])мор[еяю](?![а-я])|морск|побереж/
function search({month, budget, travelers=1,interests=[],notes=''}) {
  const types = new Set(interests.flatMap(i=>Object.hasOwn(interestMap,i)?interestMap[i]:[]))
  const mountain=wantsMountains.test(notes)
  const sea=wantsSea.test(notes)
  return COUNTRIES.flatMap(c => {
    const peaks=c.cities.filter(s=>s.scene==='mountains')
    const coast=c.cities.filter(s=>['coast','tropical'].includes(s.scene) && s.highlights.some(h=>h.type==='beach'))
    if ((mountain && !peaks.length) || (sea && !coast.length)) return []
    const cities=mountain && sea ? [...peaks,...coast] : mountain ? peaks : sea ? coast : c.cities
    const highlights = cities.flatMap(city=>city.highlights)
    const matched = highlights.filter(h=>types.has(h.type))
    const price=c.fromPrice*travelers
    const score=(month && c.bestMonths.includes(month) ? 8 : 0) + Math.min(6,matched.length)
    let highlight=matched[0]?.title || c.tagline
    if (mountain && sea) highlight=peaks[0].name+' и '+coast[0].name
    else if (mountain || sea) {
      const place=cities[0].highlights.find(h=>sea ? h.type==='beach' : /троп|перевал|ущель|горы |каньон|канатная дорога/i.test(h.title))
      highlight=cities[0].name+' · '+(place?.title || highlight)
    }
    return [{ id:c.id, name:c.name, price, score, highlight, months:c.bestMonths }]
  }).filter(c=>!budget || c.price<=budget).sort((a,b)=>b.score-a.score || a.price-b.price).slice(0,4)
}

function localAnswer(messages) {
  const state=parseQuery(messages)
  const {countries,latest:q,month,travelers,budget,interests,pace,notes,duration,startDate,endDate}=state
  const picked=countries?.[0]
  const country=picked?.id || (countries?.length===0?'surprise':undefined)
  const draft={country,travelers,budget,interests,pace,notes,startDate,endDate}
  const answer=(reply, ids=countries?.map(c=>c.id) || [])=>({reply, ids, draft})
  if (/виза|визу|правила въезда|нужна ли виз|без виз|безвиз/.test(q)) return answer('Правила въезда зависят от гражданства, цели и срока поездки. В каталоге нет актуальных правил. Проверьте их на сайте консульства страны назначения и стран транзита.')
  if (/погода|прогноз|наличи[ие]|заброни|купи билет/.test(q)) return answer('У меня нет доступа к прогнозу, бронированиям и наличию билетов. Могу подсказать сезон поездки, места и ориентиры по бюджету.')
  if (countries?.length>1) {
    return answer(countries.map(c=>c.name+' — '+c.tagline.toLowerCase()+'. '+c.cities.slice(0,2).map(s=>s.name).join(' и ')+'. Ориентир от '+formatMoney(c.fromPrice*travelers)+' ₽.').join('\n\n')+'\n\nКакую страну выберем для маршрута?')
  }
  if (/что взять|собрать чемодан|багаж|список вещей/.test(q)) return answer('Положите в ручную кладь документы, билеты, страховку, лекарства и зарядку. Сохраните адрес отеля и карту офлайн. '+(picked?.climate==='tropical'?'Для тропиков пригодятся лёгкая одежда, репеллент и защита от солнца.':'Возьмите удобную обувь и лёгкую куртку. Перед выездом проверьте прогноз погоды.'))
  if (picked && /что поесть|где поесть|кухн|что попробовать/.test(q) && !/маршрут/.test(q)) return answer(picked.dishes.map(d=>d.name+' — '+d.description).join('\n\n'))
  if (picked && /отел|жиль[её]|где останов/.test(q) && !/маршрут/.test(q)) {
    const city=cityMention(picked,q) || picked.cities[0]
    return answer(city.name+'. Примеры из каталога за ночь за номер\n\n'+city.hotels.map(h=>h.name+' · '+h.area+' · около '+formatMoney(h.basePrice)+' ₽').join('\n')+'\n\nНаличие и цены стоит уточнить у отеля.')
  }
  if (picked && /посмотр|посетить|сходить|достоприм|куда пойти/.test(q)) {
    const city=cityMention(picked,q)
    return answer((city?[city]:picked.cities).map(s=>s.name+' — '+s.highlights.slice(0,city?4:2).map(h=>h.title).join(', ')+'.').join('\n\n'))
  }
  if (picked && /когда|сезон|в каком месяце/.test(q)) return answer(picked.name+'. По каталогу лучшее время для поездки — '+picked.bestMonths.map(m=>'январь февраль март апрель май июнь июль август сентябрь октябрь ноябрь декабрь'.split(' ')[m-1]).join(', ')+'.')
  const wantsIdeas = country==='surprise' && !startDate && /предлож|иде[ия]|направлен/.test(q)
  if (country && !wantsIdeas && (state.intent || (budget && startDate && endDate))) {
    if (duration && (duration<2 || duration>21)) return answer('Можно собрать поездку от 2 до 21 дня. На сколько дней едем?',[])
    if (startDate && (!parseDate(startDate) || (endDate && !parseDate(endDate)))) return answer('В календаре нет такой даты. Укажите даты заново, например с 12 по 18 мая 2027.',[])
    const needed=[!startDate && 'дату начала',!endDate && !duration && 'дату возвращения',!budget && 'общий бюджет в рублях'].filter(Boolean)
    if (needed.length) return answer((picked?.name || 'Направление-сюрприз')+(duration?' · '+duration+' '+plural(duration,'день','дня','дней'):'')+'. Укажите '+needed.join(' и ').replace(' и дату возвращения и',', дату возвращения и')+'. Можно в одном сообщении.',[])
    return {create:draft}
  }
  if (picked) return answer(picked.description+'\n\n'+picked.tips[0]+'\n\nОриентир на поездку от '+formatMoney(picked.fromPrice*travelers)+' ₽. Для маршрута укажите даты и общий бюджет.')
  if (!month && !interests.length && !budget && !/куда|направлен|вариант|сравни|предлож|отдых|поездк|путешеств|стран/.test(q)) {
    return answer('Я могу сравнить страны из каталога, подсказать места и составить маршрут. Например, напишите «Что посмотреть в Киото?» или укажите направление, даты и бюджет.',[])
  }
  const result=search(state)
  if (!result.length) {
    const prices=search({...state,budget:undefined,month:undefined,interests:[]})
    return answer('В каталоге нет подходящих поездок на эту сумму.'+(prices.length?' Самый низкий ориентир для вашей компании — '+formatMoney(prices[0].price)+' ₽.':'')+' Можно изменить бюджет или число путешественников.')
  }
  return answer('Идеи '+(month?'на '+'январь февраль март апрель май июнь июль август сентябрь октябрь ноябрь декабрь'.split(' ')[month-1]:'для поездки')+' по каталогу. Цены ориентировочные, на '+travelers+' '+plural(travelers,'человека','человек','человек')+'.\n\n'+result.map(c=>c.name+' — '+c.highlight+'. От '+formatMoney(c.price)+' ₽.').join('\n\n')+'\n\nВыберите страну, чтобы уточнить параметры поездки.',result.map(c=>c.id))
}
module.exports={localAnswer,search,parseQuery}
