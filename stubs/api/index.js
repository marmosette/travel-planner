const express = require('express')
const { createService } = require('./service')
const { createAuth } = require('./auth')
const { createPhotos } = require('./photos')
const photos = createPhotos({ key: process.env.UNSPLASH_ACCESS_KEY })
const handle = createService(process.env)
const auth = createAuth({ url: process.env.DATABASE_URL, file: process.env.ATLAS_USERS_FILE || '.tmp/users.json' })
const router = express.Router()
router.get('/photos/:country/:city?', async (req, res, next) => {
  try {
    const { status, data } = await photos(req.params.country, req.params.city)
    res.status(status).json(data)
  } catch (error) { next(error) }
})
router.use(async (req,res,next) => {
  try {
    if (req.method === 'POST' && !req.is('application/json')) {
      res.status(415).json({ error: 'Ожидается JSON' })
      return
    }
    const {status,data}=req.path.startsWith('/auth/')
      ? await auth(req.method,req.path,req.body,req.get('Authorization'))
      : await handle(req.method,req.path,req.body)
    res.set('Cache-Control','no-store').status(status).json(data)
  } catch (err) { next(err) }
})
module.exports=router
