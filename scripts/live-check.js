// Search metadata only; never requests/downloads audio.
import { performance } from 'node:perf_hooks';
const base=process.env.API_URL ?? 'http://127.0.0.1:8090';
const token=process.env.API_TOKEN;
if(!token) throw Error('Set API_TOKEN');
const headers={authorization:'Bearer '+token};
const q=process.argv[2]??'nhạc acoustic';
for(const kind of ['search','search','suggest','suggest']){
  const start=performance.now();
  const res=await fetch(base+'/api/v1/'+kind+'?q='+encodeURIComponent(q),{headers,signal:AbortSignal.timeout(15000)});
  const json=await res.json();
  console.log(JSON.stringify({kind,status:res.status,cache:res.headers.get('x-cache'),clientMs:Math.round(performance.now()-start),providerMs:json.elapsedMs,count:json.items?.length,error:json.error}));
  if(!res.ok) process.exitCode=1;
}
