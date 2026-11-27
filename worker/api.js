const MODEL = 'wan/v2.6/image-to-video';
const json = (data, status = 200) => new Response(JSON.stringify(data), {status, headers: {'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const b64 = bytes => btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replaceAll('=','');
const unb64 = s => Uint8Array.from(atob(s.replaceAll('-','+').replaceAll('_','/')), c => c.charCodeAt(0));
async function keyFor(secret) { return crypto.subtle.importKey('raw',new TextEncoder().encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']); }
export async function signTicket(data,secret) { const body=b64(new TextEncoder().encode(JSON.stringify(data))); return body+'.'+b64(new Uint8Array(await crypto.subtle.sign('HMAC',await keyFor(secret),new TextEncoder().encode(body)))); }
function safeQueueUrl(value) { try { const u=new URL(value); return u.protocol==='https:' && u.hostname==='queue.fal.run' && !u.username && !u.password; } catch { return false; } }
function safeMediaUrl(url) { return url.protocol==='https:' && !url.username && !url.password && ['fal.media','fal.run'].some(domain=>url.hostname===domain||url.hostname.endsWith('.'+domain)); }
async function boundedBody(request) {
 if(!request.body)return '';const reader=request.body.getReader(),decoder=new TextDecoder();let bytes=0,text='';
 try{while(true){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>9_000_000){await reader.cancel();return null;}text+=decoder.decode(value,{stream:true});}return text+decoder.decode();}finally{reader.releaseLock();}
}
export async function readTicket(token,secret) {
  try { if(typeof token!=='string'||token.length>5000)return null;const [body,sig,extra]=token.split('.');if(!body||!sig||extra||!await crypto.subtle.verify('HMAC',await keyFor(secret),unb64(sig),new TextEncoder().encode(body)))return null;const data=JSON.parse(new TextDecoder().decode(unb64(body)));return data.expires>Date.now()&&data.requestId&&safeQueueUrl(data.statusUrl)&&safeQueueUrl(data.responseUrl)?data:null; } catch{return null;}
}
function providerError(status){return ({401:'生成服务认证失败，请检查服务密钥。',403:'生成服务认证失败，请检查服务密钥。',402:'生成服务余额不足，请充值后重试。',429:'生成服务繁忙，请稍后重试。',422:'生成服务未接受素材或参数，请更换图片或调整描述。',400:'生成服务未接受素材或参数，请更换图片或调整描述。'})[status]||'生成服务暂时不可用，请稍后查看任务状态。';}
export async function handleRequest(request,env={},fetcher=fetch){
 const url=new URL(request.url),path=url.pathname;
 if(!path.startsWith('/api/')){
  if(!['GET','HEAD'].includes(request.method))return json({error:'请求方式不支持。'},405);
  const asset=STATIC_ASSETS[path==='/'?'/index.html':path];if(!asset)return new Response('Not found',{status:404});
  return new Response(request.method==='HEAD'?null:asset.body,{headers:{'Content-Type':asset.type,'Cache-Control':'no-cache','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' https: blob:; connect-src 'self'; font-src 'self'; object-src 'none'; base-uri 'self'"}});
 }
 if(path==='/api/config'&&request.method==='GET')return json({connected:Boolean(env.FAL_KEY),provider:'fal.ai',model:MODEL});
 if(!['/api/generate','/api/task','/api/download'].includes(path))return json({error:'接口不存在。'},404);
 if((path==='/api/generate'&&request.method!=='POST')||(path!=='/api/generate'&&request.method!=='GET'))return json({error:'请求方式不支持。'},405);
 if(!env.FAL_KEY)return json({error:'尚未连接视频生成服务。你可以先准备素材与动作方案，连接服务后即可生成。',code:'SERVICE_NOT_CONFIGURED'},503);
 const auth={Authorization:'Key '+env.FAL_KEY};
 try{
  if(path==='/api/generate'){
   const origin=request.headers.get('Origin');if(origin&&origin!==url.origin)return json({error:'请求来源不受支持。'},403);
   if(!request.headers.get('Content-Type')?.includes('application/json'))return json({error:'请使用 JSON 提交素材。'},415);
   if(Number(request.headers.get('Content-Length'))>9_000_000)return json({error:'图片过大，请重新上传。'},413);
   const raw=await boundedBody(request);if(raw===null)return json({error:'图片过大，请重新上传。'},413);
   let input;try{input=JSON.parse(raw);}catch{return json({error:'请求内容无效。'},400);}if(!input||typeof input!=='object'||Array.isArray(input))return json({error:'请求内容无效。'},400);
   const {image,prompt,duration,resolution}=input;
   if(typeof prompt!=='string'||!prompt.trim()||prompt.length>1500)return json({error:'请输入 1–1500 字的动作描述。'},400);
   if(typeof image!=='string'||!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$/.test(image)||image.length<100)return json({error:'请上传有效的 JPG、PNG 或 WebP 图片。'},400);
   if(!['5','10','15'].includes(duration)||!['720p','1080p'].includes(resolution))return json({error:'时长或清晰度参数无效。'},400);
   const result=await fetcher('https://queue.fal.run/'+MODEL,{method:'POST',headers:{...auth,'Content-Type':'application/json'},body:JSON.stringify({image_url:image,prompt:prompt.trim(),duration,resolution,enable_prompt_expansion:false,multi_shots:false,negative_prompt:input.preserve?'商品变形，Logo改变，文字错误，面料变化，多余手指，人物身份漂移，肢体扭曲，闪烁，镜头抖动':''}),signal:AbortSignal.timeout(45000)});
   if(!result.ok)return json({error:providerError(result.status)},502);
   const task=await result.json();if(!task.request_id||!safeQueueUrl(task.status_url)||!safeQueueUrl(task.response_url))return json({error:'生成服务返回了无效的任务信息。'},502);
   const ticket=await signTicket({requestId:task.request_id,statusUrl:task.status_url,responseUrl:task.response_url,expires:Date.now()+7*86400000},env.FAL_KEY);
   return json({requestId:task.request_id,ticket,status:'IN_QUEUE',queuePosition:task.queue_position??null},202);
  }
  const ticket=await readTicket(url.searchParams.get('ticket'),env.FAL_KEY);if(!ticket)return json({error:'任务凭证无效或已过期，请保留已下载的成片。',code:'TASK_TICKET_INVALID',retryable:false},400);
  const statusRes=await fetcher(ticket.statusUrl,{headers:auth,signal:AbortSignal.timeout(20000)});if(!statusRes.ok)return json({error:providerError(statusRes.status),retryable:statusRes.status>=500||statusRes.status===429},502);
  const status=await statusRes.json();if(status.error||status.status==='FAILED')return json({status:'FAILED',error:'该任务生成失败，请调整素材或动作描述后重新创建。'},path==='/api/download'?409:200);
  if(!['IN_QUEUE','IN_PROGRESS','COMPLETED'].includes(status.status))return json({error:'生成服务返回了未知状态，请稍后刷新任务。',retryable:true},502);
  if(status.status!=='COMPLETED')return json({status:status.status,queuePosition:status.queue_position??null,...(path==='/api/download'?{error:'视频尚未生成完成，请稍后下载。'}:{})},path==='/api/download'?409:200);
  const resultRes=await fetcher(ticket.responseUrl,{headers:auth,signal:AbortSignal.timeout(20000)});
  if(!resultRes.ok){if(resultRes.status>=500||resultRes.status===429)return json({error:'结果暂时无法读取，请稍后刷新。任务不会重复生成。',retryable:true},502);return json({status:'FAILED',error:providerError(resultRes.status)},path==='/api/download'?409:200);}
  const result=await resultRes.json();let video;try{video=new URL(result.video?.url);}catch{return json({status:'FAILED',error:'生成服务未返回可播放的视频。'});}
  if(!safeMediaUrl(video))return json({status:'FAILED',error:'生成结果地址无效。'},path==='/api/download'?409:200);
  if(path==='/api/download'){
   if(!['fal.media','fal.run'].some(domain=>video.hostname===domain||video.hostname.endsWith('.'+domain)))return json({error:'请在生成结果中打开视频并保存。'},400);
   const media=await fetcher(video.href,{signal:AbortSignal.timeout(30000),redirect:'error'});if(!media.ok)return json({error:'下载暂时失败，请稍后重试。'},502);
   return new Response(media.body,{headers:{'Content-Type':'video/mp4','Content-Disposition':'attachment; filename="motion-studio-'+String(ticket.requestId).replace(/[^a-zA-Z0-9-]/g,'')+'.mp4"','Cache-Control':'private, no-store'}});
  }
  return json({status:'COMPLETED',videoUrl:video.href});
 }catch{return json({error:path==='/api/generate'?'未能确认任务是否提交。请先检查生成服务的任务记录，避免重复计费。':'暂时无法获取任务状态，请稍后刷新该任务。',code:'UPSTREAM_UNAVAILABLE',retryable:path!=='/api/generate'},502);}
}
export default {fetch:(request,env)=>handleRequest(request,env)};
