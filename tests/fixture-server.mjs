// Local QA only: synthetic queue responses never contact the model or create charges.
import {createServer} from 'node:http';
import {handleRequest} from '../dist/server/index.js';
const port=4320,tasks=new Map();let sequence=0,submissions=0;
const demo='https://v3b.fal.media/files/b/0a8675cf/bCu9FiFXSjsSnIwOmjUOY_BVs2IFR3.mp4';
const server=createServer(async(req,res)=>{
 try{
  const url=new URL(req.url,'http://127.0.0.1:'+port),scenario=url.searchParams.get('scenario')||/motion_qa=([a-z-]+)/.exec(req.headers.cookie||'')?.[1]||'success';
  if(url.searchParams.has('scenario'))res.setHeader('Set-Cookie','motion_qa='+scenario+'; Path=/; SameSite=Strict');
  if(url.pathname==='/qa/metrics'){res.setHeader('Content-Type','application/json');res.end(JSON.stringify({submissions,tasks:tasks.size}));return;}
  const chunks=[];for await(const part of req)chunks.push(part);
  const request=new Request(url,{method:req.method,headers:req.headers,body:['GET','HEAD'].includes(req.method)?undefined:Buffer.concat(chunks)});
  const provider=async(endpoint,options)=>{
   const data=value=>Response.json(value);
   if(options?.method==='POST'){
    submissions++;if(scenario==='submit-error')throw new Error('QA submission transport failure');
    const id='qa-'+(++sequence);tasks.set(id,{id,scenario,polls:0,reads:0});
    return data({request_id:id,status_url:'https://queue.fal.run/wan/v2.6/requests/'+id+'/status',response_url:'https://queue.fal.run/wan/v2.6/requests/'+id,queue_position:1});
   }
   const task=tasks.get(/requests\/(qa-\d+)/.exec(endpoint)?.[1]);if(!task)return new Response('',{status:404});
   if(endpoint.endsWith('/status')){task.polls++;if(task.scenario==='failure')return data({status:'COMPLETED',error:'QA generation rejected'});return data(task.polls===1?{status:'IN_QUEUE',queue_position:1}:task.polls===2?{status:'IN_PROGRESS'}:{status:'COMPLETED'});}
   task.reads++;if(task.scenario==='transient'&&task.reads===1)return new Response('',{status:503});return data({video:{url:demo}});
  };
  const response=await handleRequest(request,{FAL_KEY:scenario==='unconfigured'?'':'local-qa-key-no-provider-access'},provider);
  res.writeHead(response.status,Object.fromEntries(response.headers));
  if(url.pathname==='/')res.end((await response.text()).replace('<main>','<div style="padding:10px 30px;background:#eaf2de;font-size:14px">本地流程测试 · 模拟生成服务 · 不调用模型、不计费</div><main>'));
  else{if(response.body)for await(const part of response.body)res.write(part);res.end();}
 }catch{res.writeHead(500);res.end('Local QA fixture error');}
});
server.listen(port,'127.0.0.1',()=>console.log('QA fixture: http://127.0.0.1:'+port));process.on('SIGINT',()=>server.close(()=>process.exit()));
