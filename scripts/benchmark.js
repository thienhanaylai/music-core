// Reproducible local HTTP benchmark (no upstream calls, no copyrighted media).
import { performance } from 'node:perf_hooks';
import { SearchService } from '../src/search-service.js';
import { createApp } from '../src/app.js';
const config = { token: 'benchmark-local-only-token-1234', maxEntries: 512, searchTtl: 600000, suggestTtl: 120000, concurrency: 4 };
const service = new SearchService({
  search: async q => Array.from({length:15},(_,i)=>({id:'sample-'+i,title:q+' '+i,artists:['Example'],source:'mock'}))
},config);
const app = createApp({config,search:service,mopidy:{}});
const address = await app.listen({host:'127.0.0.1',port:0});
const url = address + '/api/v1/search?q=benchmark';
const headers = {authorization:'Bearer '+config.token};
const samples=[];
try {
  for(let i=0;i<30;i++) await (await fetch(url,{headers})).json();
  for(let i=0;i<300;i++){
    const t=performance.now();
    const r=await fetch(url,{headers});
    await r.json();
    if(!r.ok || r.headers.get('x-cache')!=='HIT') throw Error('Expected cached HTTP response');
    samples.push(performance.now()-t);
  }
  samples.sort((a,b)=>a-b);
  const p = q=>Number(samples[Math.ceil(samples.length*q)-1].toFixed(3));
  const out={mode:'mock upstream, real loopback HTTP', count:samples.length,p50Ms:p(.5),p95Ms:p(.95),p99Ms:p(.99),maxMs:p(1),rssMB:Math.round(process.memoryUsage().rss/1024/1024),targetP95Under50:p(.95)<50};
  console.log(JSON.stringify(out,null,2));
  if(!out.targetP95Under50) process.exitCode=1;
} finally {await app.close();}
