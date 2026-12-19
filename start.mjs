import './scripts/local-ca.mjs'
// Run after unzipping, without installing any npm dependencies.
import { createServer } from 'node:http'
import { fileURLToPath } from 'node:url'
import { existsSync } from 'node:fs'
import { spawn } from 'node:child_process'
import app from './release/atlas.mjs'

const dotEnv = new URL('./.env', import.meta.url)
if (existsSync(dotEnv)) process.loadEnvFile(fileURLToPath(dotEnv))
const host = process.env.HOST || '127.0.0.1'
const port = Number(process.env.PORT || 5173)
const server = createServer(async (req,res) => {
  try {
    const parts=[]
    let size=0
    for await (const part of req) {
      size+=part.length
      if(size>131072) {
        res.writeHead(413,{'Content-Type':'application/json'})
        res.end(JSON.stringify({error:'Слишком большой запрос'}))
        return
      }
      parts.push(part)
    }
    const request=new Request('http://localhost'+req.url,{
      method:req.method, headers:req.headers, body:parts.length?Buffer.concat(parts):undefined,
    })
    const result=await app.fetch(request,process.env)
    res.writeHead(result.status,Object.fromEntries(result.headers))
    res.end(Buffer.from(await result.arrayBuffer()))
  } catch {
    res.writeHead(500,{'Content-Type':'application/json'})
    res.end(JSON.stringify({error:'Не удалось обработать запрос.'}))
  }
})
server.on('error',e=>{
  console.error(e.code==='EADDRINUSE'?'Порт занят. Закройте предыдущий запуск или измените PORT в .env.':'Ошибка запуска: '+e.code)
  process.exitCode=1
})
server.listen(port,host,()=>{
  const url='http://'+host+':'+server.address().port
  console.log('Атлас · '+url+'\nДля остановки нажмите Ctrl+C.')
  if (process.argv.includes('--open') && ['127.0.0.1','localhost'].includes(host)) {
    const [bin,...args]=process.platform==='win32' ? ['cmd','/c','start','',url] :
      process.platform==='darwin' ? ['open',url] : ['xdg-open',url]
    spawn(bin,args,{stdio:'ignore',detached:true}).on('error',()=>{}).unref()
  }
})
