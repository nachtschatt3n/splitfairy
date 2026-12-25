import {mkdirSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {basename,dirname,join,relative,resolve} from 'node:path';
import {defineConfig,type Plugin} from 'vite';
import react from '@vitejs/plugin-react';
import {VitePWA} from 'vite-plugin-pwa';
/** The source maps are for the server alone, which looks up crashes in them (apps/server/src/source-lines.ts). They leave the
 *  public folder before the offline download is put together, without the text of the sources and with paths from this folder. */
function privateMaps():Plugin{
 let root='',web='';
 const path=(from:string,source:string)=>source.includes('\0')?source.replaceAll('\0',''):relative(root,resolve(from,source)).replaceAll('\\','/').replace(/^.*(?=node_modules\/)/,'');
 return {name:'splitfairy-private-maps',apply:'build',configResolved(config){root=config.root;web=resolve(root,config.build.outDir);},writeBundle(_options,bundle){
  const maps=join(web,'../maps');rmSync(maps,{recursive:true,force:true});mkdirSync(maps,{recursive:true});
  for(const file of Object.keys(bundle).filter(name=>name.endsWith('.map'))){
   const {sourcesContent:_text,sources,...map}=JSON.parse(readFileSync(join(web,file),'utf8')) as {sourcesContent?:unknown;sources:string[]};
   writeFileSync(join(maps,basename(file)),JSON.stringify({...map,sources:sources.map(source=>path(dirname(join(web,file)),source))}));rmSync(join(web,file));
  }
 }};
}
export default defineConfig({plugins:[react(),privateMaps(),VitePWA({registerType:'autoUpdate',includeAssets:['icon.svg','favicon.svg','favicon.ico','apple-touch-icon.png'],manifest:{name:'Splitfairy',short_name:'Splitfairy',description:'Plan together. Split fairly.',theme_color:'#153f40',background_color:'#f7f3e9',display:'standalone',start_url:'/',icons:[{src:'/icon.svg',sizes:'any',type:'image/svg+xml',purpose:'any'},{src:'/icon-192.png',sizes:'192x192',type:'image/png',purpose:'any'},{src:'/icon-512.png',sizes:'512x512',type:'image/png',purpose:'any'},{src:'/maskable-512.png',sizes:'512x512',type:'image/png',purpose:'maskable'}]},workbox:{sourcemap:false,clientsClaim:false,skipWaiting:true,navigateFallback:'/index.html',navigateFallbackDenylist:[/^\/api\//,/^\/mcp/,/^\/healthz/,/^\/readyz/],globPatterns:['**/*.{js,css,html,svg,woff2,png,ico}']}})],build:{outDir:'dist/web',sourcemap:'hidden'},server:{port:5173,proxy:{'/api':'http://localhost:3000','/healthz':'http://localhost:3000'}}});
