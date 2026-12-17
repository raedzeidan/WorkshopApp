import {defineConfig} from 'vite';
import react from '@vitejs/plugin-react';
import {readFileSync,writeFileSync,readdirSync} from 'node:fs';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';

function workshopPwa(){
  let out;
  return {
    name:'workshop-pwa', apply:'build',
    configResolved(config){out=resolve(config.root,config.build.outDir)},
    closeBundle(){
      const assets=readdirSync(resolve(out,'assets')).sort().map(name=>'assets/'+name);
      const worker=readFileSync(resolve(out,'sw.js'),'utf8');
      const hash=createHash('sha256').update(worker).update(assets.join('|')).update(readFileSync(resolve(out,'index.html'))).digest('hex').slice(0,16);
      writeFileSync(resolve(out,'sw.js'),worker.replace('__WORKSHOP_BUILD_VERSION__',hash).replace('/* BUILD_ASSETS */',assets.map(a=>JSON.stringify(a)).join(', ')));
    }
  }
}
export default defineConfig({base:'./',plugins:[react(),workshopPwa()]});
