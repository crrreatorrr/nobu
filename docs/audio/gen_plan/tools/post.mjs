// usage: node post.mjs <results.json>   results: [{id, url, generation_id, credits}]
import fs from 'node:fs'; import { spawnSync } from 'node:child_process';
const W='/Users/kenhiraoka/games/nobu/.claude/worktrees/audio-immersive-sound-60da32';
const S='/private/tmp/claude-501/s/860960879566/scratchpad';
const FLOW='7dsUTM5OtxMi5EHEK7R5';
const PA=process.env.HOME+'/games/audio-overhaul/scripts/process-audio.mjs', LG=process.env.HOME+'/games/audio-overhaul/scripts/ledger.mjs';
const q=Object.fromEntries(JSON.parse(fs.readFileSync(S+'/gen_c/queue.json','utf8')).map(i=>[i.id,i]));
const res=JSON.parse(fs.readFileSync(process.argv[2],'utf8'));
const srcF=W+'/docs/audio/sfx_sources_a.json'; const src=fs.existsSync(srcF)?JSON.parse(fs.readFileSync(srcF,'utf8')):{};
const doneF=S+'/gen_c/done.json'; const done=fs.existsSync(doneF)?JSON.parse(fs.readFileSync(doneF,'utf8')):{};
fs.mkdirSync(S+'/gen_c/reports',{recursive:true});
for(const r of res){
  const it=q[r.id]; if(!it) { console.log('UNKNOWN',r.id); continue; }
  if(done[r.id]) { console.log('already done',r.id); continue; }
  // A node refused before it started (429) has no generation and no charge: record nothing, so it stays queued.
  if(!r.url && !r.generation_id){ const rf=S+'/gen_c/refused.json'; const rl=fs.existsSync(rf)?JSON.parse(fs.readFileSync(rf,'utf8')):[]; rl.push({id:r.id,error:r.error||'',at:new Date().toISOString()}); fs.writeFileSync(rf,JSON.stringify(rl,null,1)); console.log(r.id,'refused, not recorded:',r.error||''); continue; }
  const out=W+'/public/audio/'+it.folder;
  // ledger first (credits were charged regardless)
  const lg=spawnSync('node',[LG,'add','--game','nobu','--id',r.id,'--credits',String(r.credits),'--kind','sfx','--generation',r.generation_id||'','--flow',FLOW,'--seconds',String(it.settings?.duration_seconds??'')],{encoding:'utf8'});
  const qa={ok:false,problems:[]};
  if(!r.url){ qa.problems.push('no audio returned: '+(r.error||'failed')); }
  else {
    const a=['--url',r.url,'--id',r.id,'--kind',it.kind,'--out',out,'--keep-raw',S+'/raw']; if(it.loop) a.push('--loop'); if(it.xfade) a.push('--xfade',String(it.xfade));
    const p=spawnSync('node',[PA,...a],{encoding:'utf8'});
    fs.writeFileSync(S+'/gen_c/reports/'+r.id+'.json',p.stdout||''); fs.writeFileSync(S+'/gen_c/reports/'+r.id+'.err',p.stderr||'');
    if(p.status!==0 && !(p.stdout||'').includes('"after"')) qa.problems.push('process failed: '+(p.stderr||'').trim().split('\n').slice(-2).join(' '));
    for(const ext of ['ogg','m4a']){
      const f=out+'/'+r.id+'.'+ext;
      if(!fs.existsSync(f)){ qa.problems.push(ext+' missing'); continue; }
      const c=['--check',f,'--kind',it.kind]; if(it.loop) c.push('--loop');
      const ch=spawnSync('node',[PA,...c],{encoding:'utf8'});
      try{ const j=JSON.parse(ch.stdout); for(const pr of j.problems) qa.problems.push(ext+': '+pr); }catch{ qa.problems.push(ext+': check failed '+(ch.stderr||'').trim()); }
    }
    qa.ok=qa.problems.length===0;
  }
  const settings={...it.settings};
  const line={id:r.id,model:'eleven_text_to_sound_v3',prompt:it.prompt,settings,flow_id:FLOW,node_id:it.node_id,generation_id:r.generation_id,credits:r.credits,take:1,qa};
  fs.appendFileSync(W+'/docs/audio/generation_log.jsonl',JSON.stringify(line)+'\n');
  src[r.id]={generation_id:r.generation_id,node_id:it.node_id,flow_id:FLOW,model:'eleven_text_to_sound_v3',credits:r.credits,prompt:it.prompt,settings};
  done[r.id]={group:it.group,ok:qa.ok,problems:qa.problems,credits:r.credits,hasAudio:!!r.url};
  console.log(r.id, it.kind+(it.loop?'+loop':''), 'credits='+r.credits, qa.ok?'OK':'PROBLEMS: '+qa.problems.join('; '), lg.status===0?'':'LEDGER FAIL '+lg.stderr);
}
fs.writeFileSync(srcF,JSON.stringify(src,null,2)+'\n');
fs.writeFileSync(doneF,JSON.stringify(done,null,1));
