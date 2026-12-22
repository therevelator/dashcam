import { deleteSecureValue, getSecureValue, setSecureValue } from '../../modules/dashcam-storage/src'
import { t } from '../i18n'
import { updateSettings } from './settings'

const CF_TOKEN_KEY = 'cloudflare_api_token'
const CF_API = 'https://api.cloudflare.com/client/v4'
const WORKER_NAME = 'dashcam-live'

/** Scriptul Worker + Durable Object (identic cu tools/live-relay/src/index.js). */
// i18n-ignore
const WORKER_JS = `const ID_RE=/^[a-z0-9]{8,40}$/;
const HEAD_TIMEOUT_MS=20000;
const MAX_QUEUED=4*1024*1024;
const MAX_INFLIGHT=8;
const MAX_STREAMS=3;
const DAILY_BYTES=20*1024**3;
const FWD_REQ=['cookie','range','user-agent','accept','accept-language'];
const FWD_RES=['content-type','set-cookie','cache-control','content-range','accept-ranges'];
export default{
  async fetch(req,env){
    const url=new URL(req.url),parts=url.pathname.split('/');
    if(parts[1]==='phone'&&ID_RE.test(parts[2]??''))return env.CAR.get(env.CAR.idFromName(parts[2])).fetch(req);
    if(parts[1]==='v'&&ID_RE.test(parts[2]??'')){
      if(parts.length===3)return Response.redirect(url.origin+'/v/'+parts[2]+'/'+url.search,301);
      return env.CAR.get(env.CAR.idFromName(parts[2])).fetch(req);
    }
    if(url.pathname==='/'||url.pathname==='/health')return new Response('DashCam Live relay OK\\n',{headers:{'content-type':'text/plain; charset=utf-8'}});
    return new Response('404\\n',{status:404});
  }
};
async function sha256(s){
  const d=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s));
  return[...new Uint8Array(d)].map(b=>b.toString(16).padStart(2,'0')).join('');
}
const page=(status,ro,en)=>new Response('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>DashCam</title><body style="background:#24272c;color:#f2f4f7;font:16px system-ui,sans-serif;padding:32px;text-align:center"><h2>DashCam Live</h2><p>'+ro+'</p><p style="color:#9aa0a8">'+en+'</p><script>setTimeout(function(){location.reload()},10000)</script></body>',{status,headers:{'content-type':'text/html; charset=utf-8','cache-control':'no-store'}});
export class Car{
  constructor(ctx,env){
    this.ctx=ctx;this.env=env;this.pending=new Map();this.nextId=1;this.day='';this.bytes=0;this.savedBytes=0;
    this.ctx.blockConcurrencyWhile(async()=>{const u=await this.ctx.storage.get('usage');if(u){this.day=u.day;this.bytes=this.savedBytes=u.bytes;}});
  }
  today(){return new Date().toISOString().slice(0,10);}
  count(n){
    const d=this.today();
    if(d!==this.day){this.day=d;this.bytes=this.savedBytes=0;}
    this.bytes+=n;
    if(this.bytes-this.savedBytes>16*1024*1024){this.savedBytes=this.bytes;this.ctx.storage.put('usage',{day:this.day,bytes:this.bytes}).catch(()=>{});}
    return this.bytes<=DAILY_BYTES;
  }
  phone(){const ws=this.ctx.getWebSockets('phone');return ws.length?ws[ws.length-1]:null;}
  async fetch(req){
    const url=new URL(req.url);
    if(url.pathname.startsWith('/phone/'))return this.connectPhone(req,url);
    return this.forward(req,url);
  }
  async connectPhone(req,url){
    if(req.headers.get('upgrade')?.toLowerCase()!=='websocket')return new Response('expected websocket',{status:426});
    const secret=url.searchParams.get('s')??'';
    if(secret.length<16)return new Response('secret',{status:403});
    const h=await sha256(secret),saved=await this.ctx.storage.get('secret');
    if(saved&&saved!==h)return new Response('forbidden',{status:403});
    if(!saved)await this.ctx.storage.put('secret',h);
    for(const old of this.ctx.getWebSockets('phone')){try{old.close(4000,'replaced');}catch{}}
    this.failAll();
    const pair=new WebSocketPair();
    this.ctx.acceptWebSocket(pair[1],['phone']);
    return new Response(null,{status:101,webSocket:pair[0]});
  }
  async forward(req,url){
    if(req.method!=='GET'&&req.method!=='HEAD')return new Response('method',{status:405});
    const ws=this.phone();
    if(!ws)return page(503,'Telefonul din mașină nu e conectat acum (aplicația închisă, fără internet sau Live oprit). Pagina se reîncarcă singură.','The phone in the car is not connected right now (app closed, no internet or Live off). This page reloads by itself.');
    const rest='/'+url.pathname.split('/').slice(3).join('/');
    if((rest==='/stream'||rest==='/snap.jpg')&&this.today()===this.day&&this.bytes>DAILY_BYTES)return page(429,'Limita zilnică de trafic pentru acest link a fost atinsă. Revine mâine (UTC).','The daily traffic limit for this link was reached. It resets tomorrow (UTC).');
    const streams=[...this.pending.values()].filter(x=>x.stream).length;
    if(this.pending.size>=MAX_INFLIGHT||(rest==='/stream'&&streams>=MAX_STREAMS))return new Response('busy',{status:429,headers:{'retry-after':'5'}});
    const id=this.nextId++;if(this.nextId>0x7fffffff)this.nextId=1;
    const h={};for(const k of FWD_REQ){const v=req.headers.get(k);if(v)h[k]=v;}
    const{readable,writable}=new TransformStream(),writer=writable.getWriter();
    const p={writer,queued:0,done:false,resolve:null,timer:0,stream:rest==='/stream',video:rest==='/stream'||rest==='/snap.jpg'};
    const head=new Promise(r=>{p.resolve=r;});
    p.timer=setTimeout(()=>this.finish(id,504),HEAD_TIMEOUT_MS);
    this.pending.set(id,p);
    try{ws.send(JSON.stringify({t:'req',id,m:req.method,p:rest+url.search,h}));}catch{this.finish(id,503);}
    req.signal?.addEventListener?.('abort',()=>this.cancel(id));
    const r=await head;
    if(r.status>=500&&r.local)return page(r.status,'Telefonul din mașină nu a răspuns la timp. Se reîncearcă.','The phone in the car did not answer in time. Retrying.');
    const headers=new Headers({'cache-control':'no-store','x-content-type-options':'nosniff'});
    for(const[k,v]of Object.entries(r.headers??{}))if(FWD_RES.includes(k.toLowerCase()))headers.append(k,v);
    return new Response(req.method==='HEAD'?null:readable,{status:r.status,headers});
  }
  cancel(id){if(!this.pending.has(id))return;this.finish(id);try{this.phone()?.send(JSON.stringify({t:'cancel',id}));}catch{}}
  finish(id,status){
    const p=this.pending.get(id);if(!p)return;
    this.pending.delete(id);clearTimeout(p.timer);
    if(p.resolve){p.resolve({status:status??502,headers:{},local:true});p.resolve=null;}
    p.writer.close().catch(()=>{});
  }
  failAll(){for(const id of[...this.pending.keys()])this.finish(id,503);}
  async webSocketMessage(ws,msg){
    if(typeof msg==='string'){
      let m;try{m=JSON.parse(msg);}catch{return;}
      if(m.t==='ping'){ws.send('{"t":"pong"}');return;}
      const p=this.pending.get(m.id);
      if(!p){if(m.t==='head')ws.send(JSON.stringify({t:'cancel',id:m.id}));return;}
      if(m.t==='head'&&p.resolve){clearTimeout(p.timer);p.resolve({status:(m.s|0)||200,headers:m.h??{}});p.resolve=null;}
      else if(m.t==='end')this.finish(m.id);
      return;
    }
    const buf=new Uint8Array(msg);if(buf.length<4)return;
    const id=((buf[0]<<24)|(buf[1]<<16)|(buf[2]<<8)|buf[3])>>>0;
    const p=this.pending.get(id);if(!p){ws.send(JSON.stringify({t:'cancel',id}));return;}
    const chunk=buf.subarray(4);
    if(!this.count(chunk.length)&&p.video){this.cancel(id);return;}
    p.queued+=chunk.length;
    if(p.queued>MAX_QUEUED){this.cancel(id);return;}
    p.writer.write(chunk).then(()=>{p.queued-=chunk.length;}).catch(()=>this.cancel(id));
  }
  async webSocketClose(ws){if(this.phone()===null||this.phone()===ws)this.failAll();try{ws.close();}catch{}}
  async webSocketError(){this.failAll();}
}`

async function cfFetch(token: string, path: string, init?: RequestInit) {
  const res = await fetch(`${CF_API}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(init?.headers ?? {}),
    },
  })
  const json = (await res.json().catch(() => null)) as {
    success?: boolean
    errors?: { message?: string }[]
    result?: unknown
  } | null
  if (!res.ok || !json?.success) {
    const msg = json?.errors?.[0]?.message ?? `HTTP ${res.status}`
    throw new Error(msg)
  }
  return json.result
}

export function getSavedCloudflareToken(): string {
  return getSecureValue(CF_TOKEN_KEY) ?? ''
}

export function clearCloudflareRelay() {
  deleteSecureValue(CF_TOKEN_KEY)
  updateSettings((s) => ({ ...s, live: { ...s.live, relayUrl: '' } }))
}

/**
 * Configurează automat Cloudflare Workers Live Relay din aplicație (1 click):
 * - salvează token-ul securizat în Keystore/Keychain;
 * - află Account ID;
 * - dacă nu există subdomeniu `workers.dev`, îl creează automat (`dashcam-xxxxxx`);
 * - publică Worker-ul + Durable Object `Car` și activează ruta `workers.dev`;
 * - salvează `live.relayUrl`.
 */
export async function deployCloudflareRelay(apiToken: string): Promise<string> {
  // opțional, lângă token: Account ID (32 de caractere hex), pentru un token care nu poate lista conturile
  const parts = apiToken.trim().split(/[\s,;]+/)
  const givenId = parts.find((p) => /^[0-9a-f]{32}$/i.test(p))
  const token = parts.find((p) => p && p !== givenId) ?? ''
  if (!token) throw new Error(t('Token lipsă'))
  setSecureValue(CF_TOKEN_KEY, token)

  let accountId = givenId
  if (!accountId) accountId = ((await cfFetch(token, '/accounts?per_page=5')) as { id: string }[] | null)?.[0]?.id
  if (!accountId) {
    // listă goală = token valid, dar fără cont ales la „Account Resources” (sau fără Account Settings: Read)
    const mem = (await cfFetch(token, '/memberships?per_page=5').catch(() => null)) as { account?: { id?: string } }[] | null
    accountId = mem?.[0]?.account?.id
  }
  // token de cont (cfat_): aparține unui singur cont, dar nu poate spune care
  if (!accountId && token.startsWith('cfat_')) {
    throw new Error(
      t('Acesta e un token de cont (cfat_), care nu poate arăta contul. Lipește după el, cu un spațiu, Account ID-ul (32 de caractere, din adresa dash.cloudflare.com). Sau fă un token din profilul tău: My Profile → API Tokens.'),
    )
  }
  if (!accountId) {
    throw new Error(
      t('Tokenul e valid, dar nu vede contul. Fă altul din șablonul „Edit Cloudflare Workers” și alege contul tău la „Account Resources”. Sau lipește după token, cu un spațiu, și Account ID-ul (32 de caractere).'),
    )
  }

  let subdomain = ''
  try {
    const subRes = (await cfFetch(token, `/accounts/${accountId}/workers/subdomain`)) as { subdomain?: string }
    subdomain = subRes?.subdomain ?? ''
  } catch {
    subdomain = ''
  }

  if (!subdomain) {
    const rand = Math.random().toString(36).slice(2, 8)
    const created = (await cfFetch(token, `/accounts/${accountId}/workers/subdomain`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ subdomain: `dashcam-${rand}` }),
    })) as { subdomain?: string }
    subdomain = created?.subdomain ?? `dashcam-${rand}`
  }

  // la o a doua configurare clasa există deja: aceeași migrare trimisă din nou ar fi refuzată
  const scripts = (await cfFetch(token, `/accounts/${accountId}/workers/scripts`).catch(() => null)) as { id?: string; migration_tag?: string }[] | null
  const migrated = scripts?.some((x) => x.id === WORKER_NAME && x.migration_tag === 'v1') ?? false

  const boundary = `----DashCamCF${Date.now().toString(36)}`
  const metadata = JSON.stringify({
    main_module: 'index.js',
    compatibility_date: '2025-06-01',
    bindings: [{ type: 'durable_object_namespace', name: 'CAR', class_name: 'Car' }],
    ...(migrated ? {} : { migrations: { new_tag: 'v1', new_sqlite_classes: ['Car'] } }),
  })
  const body =
    `--${boundary}\r\n` +
    `Content-Disposition: form-data; name="metadata"\r\n` +
    `Content-Type: application/json\r\n\r\n` +
    `${metadata}\r\n` +
    `--${boundary}\r\n` +
    `Content-Disposition: form-data; name="index.js"; filename="index.js"\r\n` +
    `Content-Type: application/javascript+module\r\n\r\n` +
    `${WORKER_JS}\r\n` +
    `--${boundary}--\r\n`

  await cfFetch(token, `/accounts/${accountId}/workers/scripts/${WORKER_NAME}`, {
    method: 'PUT',
    headers: { 'Content-Type': `multipart/form-data; boundary=${boundary}` },
    body,
  })

  await cfFetch(token, `/accounts/${accountId}/workers/scripts/${WORKER_NAME}/subdomain`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ enabled: true }),
  })

  const relayUrl = `https://${WORKER_NAME}.${subdomain}.workers.dev`
  updateSettings((s) => ({ ...s, live: { ...s.live, relayUrl } }))
  return relayUrl
}
