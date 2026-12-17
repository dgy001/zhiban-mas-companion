import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDatabase } from '../server/database.mjs';

process.umask(0o077);
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const dataDir=path.resolve(root,process.env.STILL_DATA_DIR || '.local');
const source=path.join(dataDir,'cases');
const store=openDatabase(dataDir), stamps=new Map();
let stopped=false;
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>{stopped=true;});
async function sync(){
  let changed=0;
  for(const name of (await fs.readdir(source)).filter(x=>/^[a-f0-9-]{36}\.json$/.test(x))){
    try{
      const file=path.join(source,name), stat=await fs.stat(file),stamp=`${stat.mtimeMs}:${stat.size}`;
      if(stamps.get(name)===stamp)continue;
      const c=JSON.parse(await fs.readFile(file,'utf8'));
      if(store.importCase(c))changed++;
      stamps.set(name,stamp);
    }catch(error){console.error(`入库暂未完成 ${name}: ${error.message}`);process.exitCode=1;}
  }
  if(changed)console.log(JSON.stringify({updatedCases:changed,...store.stats()}));
}
try{
  do{await sync();if(!process.argv.includes('--watch'))break;
    await new Promise(resolve=>setTimeout(resolve,1500));
  }while(!stopped);
}finally{store.close();}
