import fs from 'node:fs'
import {fileURLToPath} from 'node:url'
process.chdir(fileURLToPath(new URL('.',import.meta.url)))
const read=file=>fs.readFileSync(file,'utf8')
const join=(dir,modules)=>modules.map(name=>read(dir+'/'+name+'.mjs').replace(/^import .*$/gm,'').replace(/^export (?!default)/gm,'')).join('\n')
const css=read('ui/style.css')+'\n'+read('ui/report.css')
const js=join('ui',['icons','orb','wave','domain','turns','voice','studio'])
const code='/* '+read('ui/icons-license.txt')+' */\nconst CLIENT='+JSON.stringify(js)+'\nconst STYLES='+JSON.stringify(css)+'\n'+join('server',['auth','google','analyze','openai','worker'])
fs.writeFileSync('Cadence-worker.js',code)
