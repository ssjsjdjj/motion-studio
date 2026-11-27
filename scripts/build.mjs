import {mkdir,readFile,writeFile,copyFile} from 'node:fs/promises';
const root=new URL('../',import.meta.url),assets={};
for(const [name,type]of Object.entries({'index.html':'text/html; charset=utf-8','styles.css':'text/css; charset=utf-8','app.js':'text/javascript; charset=utf-8','sample.svg':'image/svg+xml'}))assets['/'+name]={type,body:await readFile(new URL('web/'+name,root),'utf8')};
await mkdir(new URL('dist/server/',root),{recursive:true});await mkdir(new URL('dist/.openai/',root),{recursive:true});
await writeFile(new URL('dist/server/index.js',root),'const STATIC_ASSETS = '+JSON.stringify(assets)+';\n'+await readFile(new URL('worker/api.js',root),'utf8'));
await copyFile(new URL('.openai/hosting.json',root),new URL('dist/.openai/hosting.json',root));console.log('Built self-contained Worker and web assets.');
