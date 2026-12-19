const express = require('express')
const { createService } = require('./service')
const handle = createService(process.env)
const router = express.Router()
router.use(async (req,res,next) => {
  try {
    if (req.method === 'POST' && !req.is('application/json')) {
      res.status(415).json({ error: 'Ожидается JSON' })
      return
    }
    const {status,data}=await handle(req.method,req.path,req.body)
    res.set('Cache-Control','no-store').status(status).json(data)
  } catch (err) { next(err) }
})
module.exports=router
