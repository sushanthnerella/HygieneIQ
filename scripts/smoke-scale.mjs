// Checks an install with several servers the way a full house on a Saturday would. Only for a test install on localhost:
//   sudo bash scripts/install-cloud.sh localhost --servers 3 && sudo node scripts/smoke-scale.mjs
process.env.NODE_TLS_REJECT_UNAUTHORIZED='0';
import {execSync} from 'node:child_process';
const victim = execSync('docker compose ps -q web').toString().trim().split('\n')[1];
if (!victim) throw new Error('This check needs an install with --servers 2 or more');
const U='https://localhost/api';const h={'x-hiq':'main','content-type':'application/json'};
const mk=(extra={})=>{let cookie='';const c=async(m,p,b)=>{const r=await fetch(U+p,{method:m,headers:{...h,...extra,...(cookie?{cookie}:{})},body:m==='GET'?undefined:JSON.stringify(b??{})});const s=r.headers.get('set-cookie');if(s)cookie=s.split(';')[0];return{s:r.status,b:await r.json().catch(()=>null)}};c.cookie=()=>cookie;return c};
const ok=(n,v,x='')=>{console.log(v?'ok  ':'FAIL',n,x);if(!v)process.exitCode=1};
const o=mk();const r=await o('POST','/auth/signup',{restaurantName:'Load',ownerName:'L',phone:'9876501234',email:`l${Date.now()}@x.in`,password:'0123456789',sampleData:true});ok('sign-up',r.s===200,JSON.stringify(r.b).slice(0,80));
const T=(await o('GET','/tables')).b.tables;const menu=(await o('GET','/menu')).b.categories.flatMap(c=>c.items).filter(i=>i.available&&!i.variants.length&&!(i.menuPeriods||[]).length);
// live events reach a screen connected to any server
const evs=[];const ac=[];for(let i=0;i<9;i++){const a=new AbortController();ac.push(a);evs.push(0);fetch(U+'/stream?p=main',{headers:{cookie:o.cookie()},signal:a.signal}).then(async r=>{for await(const c of r.body)evs[i]+=(Buffer.from(c).toString().match(/"type":"order"/g)||[]).length}).catch(()=>{})}
await new Promise(r=>setTimeout(r,1500));
const N=T.length,t0=Date.now();
const guests=await Promise.all(T.map(async t=>{const s=(await mk()('POST',`/t/${t.qrToken}/session`)).b;const g=mk({'x-table-session':s.token});return{g,s}}));
const round=async(k)=>{const res=await Promise.all(guests.map(async({g,s},i)=>{await g('POST','/c/cart',{menuItemId:menu[(i+k)%menu.length].id,qty:2});
 // the same tap sent three times at once
 const x=await Promise.all([1,2,3].map(()=>g('POST','/c/orders',{idempotencyKey:'k'+k})));return x}));return res};
const a=await round(1);ok(`${N} tables ordered at once, each tap sent 3 times`,a.every(x=>x.every(y=>y.s===200)&&new Set(x.map(y=>y.b.orderId)).size===1),JSON.stringify(a.flat().filter(y=>y.s!==200).slice(0,2)));
const conf=await Promise.all(a.map(x=>o('POST',`/orders/${x[0].b.orderId}/confirm`)));ok('all confirmed',conf.every(x=>x.s===200),JSON.stringify(conf.filter(x=>x.s!==200).slice(0,2)));
const bills=await Promise.all(guests.map(({s})=>o('POST',`/sessions/${s.sessionId}/bill`)));ok('all billed at once',bills.every(x=>x.s===200),JSON.stringify(bills.filter(x=>x.s!==200).slice(0,2)));
const inv=bills.map(x=>x.b?.invoiceNo).sort();ok('invoice numbers run on with no gap or repeat',new Set(inv).size===N&&Number(inv.at(-1).split('/').at(-1))===N,inv[0]+' to '+inv.at(-1));
const paid=await Promise.all(bills.flatMap(x=>[1,2].map(()=>o('POST',`/bills/${x.b.id}/pay`,{method:'cash'}))));ok('each bill paid once though pressed twice',paid.filter(x=>x.s===200).length===N,paid.map(x=>x.s).join().slice(0,60));
await new Promise(r=>setTimeout(r,500));ok('every screen heard every order, whichever server it was on',evs.every(e=>e>=N),evs.join());ac.forEach(x=>x.abort());
console.log('ms',Date.now()-t0);
// a server dies mid-service
const bad=[];let stop=false,n=0;const loop=(async()=>{while(!stop){const r=await Promise.all(Array.from({length:6},()=>o('GET','/tables').catch(e=>({s:e.message}))));n+=6;bad.push(...r.filter(x=>x.s!==200).map(x=>x.s))}})();
await new Promise(r=>setTimeout(r,1000));execSync(`docker kill ${victim}`);await new Promise(r=>setTimeout(r,8000));stop=true;await loop;ok('one server killed: guests keep working',bad.length<=2,`${n} requests, ${bad.length} failed ${bad.slice(0,4)}`);
execSync(`docker start ${victim}`);
const lim=mk();const codes=[];for(let i=0;i<13;i++)codes.push((await lim('POST','/auth/login',{email:'nobody@x.in',password:'x'})).s);ok('the login limit counts across servers',codes.filter(c=>c===429).length===3,codes.join());
