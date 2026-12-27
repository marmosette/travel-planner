const { createPhotos } = require('../stubs/api/photos')

const found = { results: [{ urls: { regular: 'https://images.unsplash.com/a' }, user: { name: 'Anna', links: { html: 'https://unsplash.com/@anna' } } }] }
const ok = body => async () => ({ ok: true, json: async () => body })

test('one Unsplash request serves repeated and parallel calls, and expires after a day', async () => {
  let time = 0
  const request = jest.fn(ok(found))
  const find = createPhotos({ key: 'k', request, now: () => time })
  const [a] = await Promise.all([find('georgia'), find('georgia')])
  expect(a.data.photo.author).toBe('Anna')
  expect(a.data.photo.authorUrl).toMatch('utm_source=')
  await find('georgia')
  expect(request).toHaveBeenCalledTimes(1)
  time += 25 * 60 * 60 * 1000
  await find('georgia')
  expect(request).toHaveBeenCalledTimes(2)
  await find('georgia', 'tbilisi')
  expect(request.mock.calls[2][0]).toMatch('tbilisi%20georgia')
})

test('unknown places never reach Unsplash, and no key means no photo', async () => {
  const request = jest.fn()
  const find = createPhotos({ key: 'k', request })
  expect((await find('nowhere')).status).toBe(404)
  expect((await find('georgia', 'paris')).status).toBe(404)
  expect((await createPhotos({ request })('georgia')).data.photo).toBeNull()
  expect(request).not.toHaveBeenCalled()
})

test('rate limit pauses requests, empty results and outages fall back', async () => {
  const limited = jest.fn(async () => ({ ok: false, status: 403 }))
  const find = createPhotos({ key: 'k', request: limited })
  expect((await find('georgia')).data.photo).toBeNull()
  await find('armenia')
  expect(limited).toHaveBeenCalledTimes(1)
  expect((await createPhotos({ key: 'k', request: ok({ results: [] }) })('georgia')).data.photo).toBeNull()
  expect((await createPhotos({ key: 'k', request: async () => { throw Error('net') } })('georgia')).data.photo).toBeNull()
})
