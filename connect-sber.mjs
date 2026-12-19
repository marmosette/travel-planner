// Локальный запуск Атласа. Не редактирует .env и хранилище сертификатов Windows.
import { X509Certificate } from 'node:crypto'
import { existsSync, readFileSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { basename, dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
import { connect } from 'node:tls'

const entry = fileURLToPath(import.meta.url)
const folder = dirname(entry)
const official = 'https://gu-st.ru/content/lending/'
const kinds = ['root','sub']
const file = kind => 'russian_trusted_' + kind + '_ca_pem.crt'
const required = ['start.mjs','scripts/check-gigachat.mjs','release/atlas.mjs']
const endpoints = [['ngw.devices.sberbank.ru',9443], ['api.giga.chat',443]]
const fail = text => { console.error(text); process.exitCode = 1 }
const sslMessage = 'Проверьте системное время, доступ к сайту и настройки сети. Проверка TLS остаётся включённой.'

// Разрешены только две фиксированные ссылки из инструкции Сбера. Проверка HTTPS включена.
async function download(kind, temp) {
  const name = file(kind)
  const url = official + name
  if (process.platform === 'win32') {
    // Используем системную проверку HTTPS в Windows даже при старом NODE_EXTRA_CA_CERTS.
    const ps = "$ErrorActionPreference='Stop';" +
      "Invoke-WebRequest -UseBasicParsing -MaximumRedirection 0 -TimeoutSec 20 -Uri '" + url + "' -OutFile '" + name + "'"
    const result = spawnSync('powershell.exe', ['-NoProfile','-NonInteractive','-Command',ps], {
      cwd:temp, stdio:'ignore',timeout:26000, windowsHide:true,
    })
    if (result.status === 0) return readFileSync(join(temp,name))
  }
  const r = await fetch(url,{redirect:'error',signal:AbortSignal.timeout(20000)})
  if (!r.ok) throw Error()
  return Buffer.from(await r.arrayBuffer())
}

// Перекодируем только проверенные сертификаты. Дополнительные данные из файлов в доверенные не попадают.
function parse(bytes, name) {
  if (!bytes || bytes.length > 65536) throw Error()
  const cert = new X509Certificate(bytes)
  const now=Date.now()
  if (!cert.ca || !cert.subject.split('\n').includes('CN='+name) ||
      !(Date.parse(cert.validFrom)<=now && Date.parse(cert.validTo)>now)) throw Error()
  return cert
}

export function prepareBundle(rootBytes, issuerBytes) {
  const root=parse(rootBytes, 'Russian Trusted Root CA')
  if (root.issuer!==root.subject || !root.verify(root.publicKey)) throw Error()
  if (!issuerBytes) return root.toString()+'\n'
  const issuer=parse(issuerBytes,'Russian Trusted Sub CA')
  if (!issuer.checkIssued(root) || !issuer.verify(root.publicKey)) throw Error()
  return root.toString()+'\n'+issuer.toString()+'\n'
}

function probe(host,port) {
  return new Promise(resolve => {
    const socket=connect({host,port,servername:host,rejectUnauthorized:true})
    let done=false
    const end=code => {
      if(done) return
      done=true
      clearTimeout(timer)
      socket.destroy()
      console.log(host+':'+port+' — '+code)
      resolve(code==='TLS OK')
    }
    const timer=setTimeout(()=>end('TIMEOUT'),14000)
    socket.once('secureConnect',()=>end(socket.authorized?'TLS OK':'TLS ERROR'))
    socket.once('error',e=>end(/^[A-Z0-9_]+$/.test(e.code||'')?e.code:'TLS ERROR'))
  })
}

async function main(){
  if (process.argv[2]==='--probe') {
    const results=await Promise.all(endpoints.map(([host,port])=>probe(host,port)))
    if (!results.every(Boolean)) process.exitCode=1
    return
  }
  const [major,minor]=process.versions.node.split('.').map(Number)
  if (major<22 || (major===22 && minor<13)) return fail('Нужна версия Node.js 22.13+ или 24.')
  if (required.some(path=>!existsSync(join(folder,path)))) {
    return fail('В корне проекта выполните npm ci --legacy-peer-deps, затем npm run build:portable. Повторите запуск.')
  }
  if (process.env.NODE_TLS_REJECT_UNAUTHORIZED==='0') {
    return fail('В терминале отключена проверка TLS. Откройте start-sber.cmd или новый терминал с включённой проверкой.')
  }
  const temp=mkdtempSync(join(folder,'.atlas-ca-'))
  try {
    console.log('1. Получаю сертификаты Минцифры с gu-st.ru по HTTPS…')
    const [root,issuer]=await Promise.all(kinds.map(kind=>download(kind,temp).catch(()=>null)))
    if (!root) return fail('Не удалось получить корневой сертификат с gu-st.ru. '+sslMessage)
    let pem
    try { pem=prepareBundle(root) }
    catch { return fail('Не удалось проверить полученный корневой сертификат. '+sslMessage) }
    try {
      if (!issuer) throw Error()
      pem=prepareBundle(root,issuer)
      console.log('Корневой и выпускающий сертификаты проверены.')
    } catch { console.log('Выпускающий сертификат не загружен или не подошёл. Проверяю цепочку от сервера с корневым сертификатом.') }
    const bundle=join(temp,'atlas.pem')
    writeFileSync(bundle,pem,{flag:'wx'})
    const env={...process.env,NODE_EXTRA_CA_CERTS:relative(folder,bundle),NODE_TLS_REJECT_UNAUTHORIZED:'1',HOST:'127.0.0.1'}
    // Для этого запуска читаем настройки GigaChat из .env проекта, если файл есть.
    if (existsSync(join(folder,'.env'))) {
      for (const key of ['GIGACHAT_CREDENTIALS','GIGACHAT_AUTH_KEY','GIGACHAT_MODEL','GIGACHAT_SCOPE','AI_ENABLED']) delete env[key]
    }
    function run(...args) {
      return spawnSync(process.execPath,args,{cwd:folder,env,stdio:'inherit'}).status
    }
    console.log('2. Проверяю оба защищённых соединения без передачи ключа…')
    if (run(basename(entry),'--probe')!==0) return fail('Один из серверов недоступен. '+sslMessage)
    console.log('3. Проверяю авторизацию и отправляю один короткий запрос…')
    if (run('scripts/check-gigachat.mjs')!==0) return fail('Проверка GigaChat не пройдена. Подробности указаны выше.')
    if (process.argv.includes('--check')) return
    console.log('4. Запускаю Атлас. Для остановки нажмите Ctrl+C.')
    const result=run('start.mjs','--open')
    if (result!==null) process.exitCode=result
  } finally { rmSync(temp,{recursive:true,force:true}) }
}

if (process.argv[1]===entry) main().catch(()=>fail('Ошибка запуска. Убедитесь, что ZIP распакован и папка доступна для записи.'))
