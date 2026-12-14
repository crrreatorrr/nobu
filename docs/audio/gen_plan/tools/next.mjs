// prints next batch (<=5) of undone, unattempted ids with node ids and need
import fs from 'node:fs';
const S='/private/tmp/claude-501/s/860960879566/scratchpad/gen_c';
const q=JSON.parse(fs.readFileSync(S+'/queue.json','utf8'));
const att=fs.existsSync(S+'/attempted.json')?JSON.parse(fs.readFileSync(S+'/attempted.json','utf8')):[];
const n=Number(process.argv[2]||5);
const b=q.filter(i=>!att.includes(i.id)).slice(0,n);
const need=Math.ceil(2*b.reduce((a,i)=>a+i.est,0));
console.log(JSON.stringify({need,ids:b.map(i=>i.id),node_ids:b.map(i=>i.node_id),est:b.map(i=>i.est)}));
if(process.argv[3]==='mark'){ fs.writeFileSync(S+'/attempted.json',JSON.stringify([...att,...b.map(i=>i.id)])); console.log('marked'); }
