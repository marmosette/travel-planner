// Shared Fetch handler for the private Worker and the dependency-free Node package.
import { createService } from '../stubs/api/service.js'

const assets = __ATLAS_ASSETS__
let handle
const json = (data,status=200) => Response.json(data,{status,headers:{'Cache-Control':'no-store'}})

async function serve(request,env) {
  const { pathname }=new URL(request.url)
  if (pathname.startsWith('/api/')) {
    let body
    if (request.method==='POST') {
      if (!/^application\/json(?:;|$)/i.test(request.headers.get('content-type')||'')) return json({error:'Ожидается JSON'},415)
      if (Number(request.headers.get('content-length'))>131072) return json({error:'Слишком большой запрос'},413)
      try {
        const text=await request.text()
        if (text.length>131072) return json({error:'Слишком большой запрос'},413)
        body=JSON.parse(text)
      } catch { return json({error:'Проверьте формат запроса.'},400) }
    }
    handle ||= createService(env)
    const {status,data}=await handle(request.method,pathname.slice(4),body)
    return json(data,status)
  }
  if (request.method!=='GET' && request.method!=='HEAD') return new Response(null,{status:405})
  const file = assets[pathname] || (!pathname.includes('.') && !pathname.startsWith('/assets/') && assets['/index.html'])
  if (!file) return new Response(null,{status:404})
  const bytes=request.method==='HEAD'?null:Uint8Array.from(atob(file[1]), ch=>ch.charCodeAt(0))
  return new Response(bytes,{headers:{
    'Content-Type': file[0],
    'Cache-Control': pathname.startsWith('/assets/')?'public, max-age=31536000, immutable':'no-cache',
    'X-Content-Type-Options':'nosniff',
    'Referrer-Policy':'no-referrer',
  }})
}
export default {fetch: serve}
