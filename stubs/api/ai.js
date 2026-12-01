const { z } = require('zod')
const { formatMoney, plural } = require('./generator')

const AI_TIMEOUT_MS = Number(process.env.GIGACHAT_TIMEOUT_MS || 40000)

const slug = z
  .string()
  .min(1)
  .max(80)
  .regex(/^[a-z0-9-]+$/, 'id must be a lowercase slug')

const HotelSchema = z.object({
  id: slug,
  name: z.string().min(1).max(120),
  area: z.string().min(1).max(80),
  tier: z.number().int().min(1).max(5),
  basePrice: z.number().int().min(0),
  priceStatus: z.enum(['estimated', 'verified', 'demo']).default('estimated'),
  rating: z.number().min(0).max(10).optional(),
  reviews: z.number().int().min(0).optional(),
  tags: z.array(z.string().min(1).max(40)).max(8).optional(),
  description: z.string().min(1).max(400).optional(),
})

const CitySchema = z.object({
  id: slug,
  name: z.string().min(1).max(80),
  nights: z.number().int().min(1).max(21),
  why: z.string().max(320).optional(),
  hotels: z.array(HotelSchema).min(1).max(6),
})

const AiPlanSchema = z.object({
  title: z.string().min(3).max(120).optional(),
  subtitle: z.string().min(3).max(160).optional(),
  aiNote: z.string().min(10).max(900).optional(),
  cities: z.array(CitySchema).min(1).max(6),
  hotels: z.record(z.string()).optional(),
  days: z
    .array(
      z.object({
        date: z.string(),
        theme: z.string().max(120).optional(),
        note: z.string().max(420).optional(),
      })
    )
    .max(21)
    .optional(),
  tips: z.array(z.string().max(260)).max(6).optional(),
})

const isAiEnabled = () =>
  process.env.AI_ENABLED !== 'false' &&
  Boolean(process.env.GIGACHAT_CREDENTIALS || process.env.GIGACHAT_AUTH_KEY)

const getModelName = () => process.env.GIGACHAT_MODEL || 'GigaChat'

const buildPrompt = (baseTrip, request) => {
  const country = baseTrip.country
  const days = baseTrip.stats.days
  const nights = baseTrip.stats.nights
  const maxCities = Math.min(nights, 4)

  return `Ты — старший куратор путешествий сервиса «Атлас». Собери осмысленный маршрут по заявке клиента.

Заявка:
- Страна: ${country.name}
- Даты: ${request.startDate} — ${request.endDate} (${days} дней, ${nights} ночей)
- Бюджет: ${formatMoney(request.budget)} ₽ на ${request.travelers} ${plural(request.travelers, 'человека', 'человек', 'человек')}
- Темп: ${request.pace === 'calm' ? 'спокойный' : request.pace === 'active' ? 'активный' : 'сбалансированный'}
- Интересы: ${request.interests.length ? request.interests.join(', ') : 'без особых предпочтений'}
- Пожелания: ${request.notes || 'нет'}

Правила:
1. Выбери от 1 до ${maxCities} городов. Сумма ночей должна равняться ${nights}. В каждом городе минимум 1 ночь.
2. Для каждого города предложи 1–4 отеля. Используй только те, в существовании которых уверен. Цены — ориентировочные, в рублях за двухместный номер за ночь.
3. Все отели помечай "priceStatus": "estimated".
4. id города и отеля — строчный слаг латиницей/цифрами через дефис (например "tbilisi", "rooms-hotel-tbilisi"). id отеля уникален в пределах плана.
5. hotels: карта {cityId: hotelId}, где hotelId — один из отелей, перечисленных в city.hotels для этого города.
6. Для каждого дня (${days} дней, с ${request.startDate} по ${request.endDate}) придумай короткую тему и одну живую заметку. Не повторяй темы.
7. Пиши по-русски, тепло и конкретно, без штампов «жемчужина» и «незабываемый».
8. aiNote — 2–3 предложения, почему маршрут подходит именно этому человеку.
9. tips — до 4 неочевидных советов по стране и сезону.

Верни ТОЛЬКО валидный JSON без markdown и комментариев:
{
  "title": "Грузия: Тбилиси, Казбеги и Кахетия",
  "subtitle": "короткая фраза о поездке",
  "aiNote": "почему маршрут подходит",
  "cities": [
    {
      "id": "tbilisi",
      "name": "Тбилиси",
      "nights": 3,
      "why": "зачем именно этот город",
      "hotels": [
        {
          "id": "salvo-hotel",
          "name": "Salvo Hotel",
          "area": "Старый город",
          "tier": 4,
          "basePrice": 9400,
          "priceStatus": "estimated",
          "rating": 9.1,
          "reviews": 846,
          "tags": ["центр", "завтрак"],
          "description": "Небольшой отель в двух шагах от площади Свободы."
        }
      ]
    }
  ],
  "hotels": {"tbilisi": "salvo-hotel"},
  "days": [{"date": "2026-05-12", "theme": "Тбилиси: первое знакомство", "note": "что важно сегодня"}],
  "tips": ["совет"]
}`
}

const extractJson = (content) => {
  const text = String(content || '')
    .replace(/^```(?:json)?/i, '')
    .replace(/```$/i, '')
    .trim()
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start === -1 || end === -1 || end <= start) return null
  try {
    return JSON.parse(text.slice(start, end + 1))
  } catch {
    return null
  }
}

const withTimeout = (promise, timeoutMs, message) =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), timeoutMs)
    promise.then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      (error) => {
        clearTimeout(timer)
        reject(error)
      }
    )
  })

const validatePlan = (plan, baseTrip) => {
  const cityIds = new Set()
  let totalNights = 0

  for (const city of plan.cities) {
    if (cityIds.has(city.id)) throw new Error(`Дублирующийся город: ${city.id}`)
    cityIds.add(city.id)
    totalNights += city.nights

    const hotelIds = new Set()
    for (const hotel of city.hotels) {
      if (hotelIds.has(hotel.id)) throw new Error(`Дублирующийся отель в ${city.id}: ${hotel.id}`)
      hotelIds.add(hotel.id)
      if (!hotel.priceStatus) hotel.priceStatus = 'estimated'
    }
  }

  if (totalNights !== baseTrip.stats.nights) {
    throw new Error(`Сумма ночей ${totalNights} ≠ ${baseTrip.stats.nights}`)
  }

  const hotelMap = {}
  for (const [cityId, hotelId] of Object.entries(plan.hotels || {})) {
    const city = plan.cities.find((c) => c.id === cityId)
    if (!city) continue
    const hotel = city.hotels.find((h) => h.id === hotelId)
    if (!hotel) continue
    hotelMap[cityId] = hotelId
  }

  // Every city must have exactly one chosen hotel in the final map.
  for (const city of plan.cities) {
    if (!hotelMap[city.id]) {
      hotelMap[city.id] = city.hotels[0].id
    }
  }

  return { ...plan, hotels: hotelMap }
}

const requestAiPlan = async (baseTrip, request) => {
  const credentials = process.env.GIGACHAT_CREDENTIALS || process.env.GIGACHAT_AUTH_KEY
  const { GigaChat } = await import('langchain-gigachat')
  const { HumanMessage, SystemMessage } = await import('@langchain/core/messages')
  const https = await import('node:https')

  const model = new GigaChat({
    credentials,
    model: getModelName(),
    temperature: Number(process.env.GIGACHAT_TEMPERATURE || 0.65),
    maxTokens: 4000,
    timeout: 30000,
    httpsAgent: new https.Agent({ rejectUnauthorized: process.env.GIGACHAT_VERIFY_SSL === 'true' }),
    scope: process.env.GIGACHAT_SCOPE || 'GIGACHAT_API_PERS',
  })

  const response = await withTimeout(
    model.invoke([
      new SystemMessage(
        'Ты — опытный travel-дизайнер. Отвечаешь только валидным JSON по заданной схеме, без пояснений и markdown.'
      ),
      new HumanMessage(buildPrompt(baseTrip, request)),
    ]),
    AI_TIMEOUT_MS,
    'GigaChat не ответил вовремя'
  )

  const raw = Array.isArray(response.content)
    ? response.content.map((part) => (typeof part === 'string' ? part : part?.text || '')).join('')
    : response.content
  const parsed = extractJson(raw)
  if (!parsed) throw new Error('GigaChat вернул ответ без корректного JSON')

  const validated = AiPlanSchema.parse(parsed)
  const safe = validatePlan(validated, baseTrip)

  const dayThemes = {}
  ;(safe.days || []).forEach((day) => {
    if (/^\d{4}-\d{2}-\d{2}$/.test(day.date)) {
      dayThemes[day.date] = { theme: day.theme || '', note: day.note || '' }
    }
  })

  return {
    title: safe.title,
    subtitle: safe.subtitle,
    aiNote: safe.aiNote,
    cities: safe.cities.map(({ hotels, ...rest }) => rest),
    allHotels: Object.fromEntries(safe.cities.map((c) => [c.id, c.hotels])),
    hotels: safe.hotels,
    dayThemes,
    tips: safe.tips || [],
    model: getModelName(),
  }
}

module.exports = {
  isAiEnabled,
  requestAiPlan,
  getModelName,
  extractJson,
}