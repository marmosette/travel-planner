import { readFileSync, readdirSync, mkdirSync, copyFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import webpack from 'webpack'

const hosted=process.argv.includes('--hosted')
const directory=hosted ? 'dist/server' : 'release'
const filename=hosted?'index.js':'atlas.mjs'
const types={
  '.html':'text/html; charset=utf-8', '.js':'application/javascript; charset=utf-8', '.css':'text/css; charset=utf-8',
  '.svg':'image/svg+xml','.webp':'image/webp','.woff':'font/woff','.woff2':'font/woff2',
}
const files={}
for (const file of ['index.html','favicon.svg',...readdirSync('dist/assets').map(name=>'assets/'+name)]) {
  const mime=types[path.extname(file)]
  if (mime) files['/'+file]=[mime,readFileSync(path.join('dist',file)).toString('base64')]
}
mkdirSync(directory,{recursive:true})
if (hosted) {
  mkdirSync('dist/.openai',{recursive:true})
  copyFileSync('.openai/hosting.json','dist/.openai/hosting.json')
}
const compiler=webpack({
  mode:'production',target:'webworker',entry:'./server/worker.mjs',devtool:false,
  experiments:{outputModule:true},
  output:{path:path.resolve(directory), filename,library:{type:'module'},module:true},
  plugins:[new webpack.DefinePlugin({ __ATLAS_ASSETS__: 'ATLAS_ASSETS_TABLE' })],
  optimization:{minimize:false},
})
await new Promise((resolve,reject)=>compiler.run((err,stats)=>{
  if (err || stats.hasErrors()) reject(err || new Error(stats.toString({all:false,errors:true})))
  else resolve()
}))
await new Promise(resolve=>compiler.close(resolve))
const output=path.join(directory, filename)
const source=readFileSync(output,'utf8')
if(!source.includes('ATLAS_ASSETS_TABLE')) throw new Error('Asset placeholder missing')
writeFileSync(output,source.replace('ATLAS_ASSETS_TABLE',()=>JSON.stringify(files)))
console.log('Ready:',output)
