// This public shell contains no account data. The JSON endpoint requires the private report key.
export function dashboard() {
  return new Response(html, { headers: {
    'Content-Type': 'text/html; charset=UTF-8',
    'Cache-Control': 'private, no-store',
    'X-Robots-Tag': 'noindex, nofollow',
    'Content-Security-Policy': "default-src 'none'; connect-src 'self'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
    'Referrer-Policy': 'no-referrer',
  } });
}

const html = `<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>SUPCAR • Relay usage</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#101117;color:#f7f8fc;font:16px/1.5 system-ui,sans-serif;font-variant-numeric:tabular-nums}
main{max-width:960px;padding:clamp(16px,5vw,54px) 16px;margin:auto}
header,.row,form{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap}
header{border-bottom:1px solid #343643;margin-bottom:24px;padding-bottom:14px}
b{color:#ffcf21;letter-spacing:.1em;font-weight:950;font-style:italic}h1{font-size:clamp(28px,6vw,42px);margin:0;letter-spacing:-.04em}
h2{font-size:18px;margin:0 0 12px}p{margin:6px 0;color:#c1c3cf}small{font-size:13px;color:#bfc3d3}
section{border:1px solid #363844;border-radius:16px;background:#1b1c25;padding:clamp(14px,3vw,24px);margin:16px 0}
button,input{border-radius:8px;font:inherit;padding:10px 14px;border:none}button{background:#ffcf21;color:#17150e;cursor:pointer;font-weight:750}
input{flex:1;min-width:0;width:100%;background:#101117;border:1px solid #6e7180;color:inherit}form{margin:14px 0 4px}
#status{color:#ffdb68}#status:empty{display:none}strong{font-size:clamp(19px,4vw,30px);display:block}
.grid{display:grid;grid-template-columns:repeat(4,1fr);gap:14px}
.grid>div{border-left:2px solid #4b5166;padding-left:12px}
progress{width:100%;height:18px;margin:12px 0;accent-color:#ffcf21}
.scroll{overflow:auto;max-height:420px}table{width:100%;white-space:nowrap;font-size:14px;border-spacing:0}
th,td{text-align:right;padding:9px 8px;border-bottom:1px solid #383946}th{position:sticky;top:0;background:#1b1c25;color:#bfc3d3;font-size:12px}
th:first-child,td:first-child{text-align:left;padding-left:0}td[data-label=Relayed]{color:#ffda59}
#level{font-size:16px;background:#263e36;color:#91ecc4;padding:5px 11px;border-radius:6px}
#level.warn{background:#523824;color:#ffd166}#level.stop{background:#56252e;color:#ffb7c0}
@media(max-width:620px){.grid{grid-template-columns:repeat(2,1fr)}form button{width:100%}
#month{max-width:210px}thead{display:none}
table,tbody{display:block}tbody tr{display:flex;flex-wrap:wrap;gap:10px 12px;border-top:1px solid #383946;padding:10px 0}
td,td:first-child{border:0;padding:0;text-align:left;font-size:13px;flex:1}
td:first-child{flex-basis:100%}#rooms td:first-child{flex-basis:30%}#rooms td:nth-child(2){flex-basis:60%}
td::before{content:attr(data-label);font-size:11px;display:block;color:#bfc3d3}
}
</style>
<main>
<header><div><b>SUPCAR</b><h1>Relay usage</h1></div><button id="lock" hidden>Lock report</button></header>
<section id="login"><h2>Private report</h2><p>Enter the owner key to view usage for this month.</p>
<form><input id="key" type="password" autocomplete="off" aria-label="Owner key" required maxlength="80"><button>View report</button></form></section>
<p id="status" role="status"></p>
<div id="report" hidden>
<div class="row"><small id="month"></small><button id="refresh">Refresh</button></div>
<section>
<div class="row"><div><small>Account usage · 1,000 GB shared allowance</small><strong id="used"></strong></div><span id="level"></span></div>
<progress aria-label="Monthly allowance used" id="bar" max="1000" value="0"></progress>
<div class="row"><span id="remaining"></span><span id="cost"></span></div>
<p>Warnings at 500 and 800 GB. New relays pause at 900 GB. Active races and direct connections continue.</p>
<small id="mail"></small></section>
<section><h2>SUPCAR this month</h2>
<div class="grid"><div><small>Direct joins</small><strong id="direct"></strong></div>
<div><small>Relay joins</small><strong id="relayed"></strong></div>
<div><small>Relay in</small><strong id="input"></strong></div>
<div><small>Relay out</small><strong id="output"></strong></div></div>
<p id="unknown"></p></section>
<section><h2>Daily traffic</h2><div class="scroll"><table id="days"></table></div></section>
<section><h2>Lobby traffic</h2><div class="scroll"><table id="rooms"></table></div>
<p>Find the usage ID under Connection details on the host phone. This list shows up to 1,000 recent lobbies plus the 1,000 with the most relay traffic.</p></section>
<small>Times are UTC. Join counts come from hosts. Relay traffic comes from Cloudflare and can take a few minutes to appear. Only outbound relay data counts toward the allowance shared with other Realtime apps. Costs are estimates. The report refreshes every minute while open.</small>
</div></main>
<script>
const el=id=>document.getElementById(id);
const put=(id,value)=>el(id).textContent=value;
const bytes=n=>n==null?'—':n>=1e9?(n/1e9).toFixed(2)+' GB':n>=1e6?(n/1e6).toFixed(2)+' MB':n>=1e3?(n/1e3).toFixed(1)+' KB':n+' B';
const time=ms=>new Date(ms).toISOString().slice(0,19).replace('T',' ');
function table(id, keys, rows) {
  const grid=el(id); grid.replaceChildren();
  const header=grid.createTHead().insertRow();
  const names=[...keys,'Direct','Relayed','Unknown','In','Out'];
  for (const name of names) {
    const th=document.createElement('th'); th.textContent=name; header.append(th);
  }
  const body=grid.createTBody();
  for (const data of rows) {
    const row=body.insertRow();
    for (const v of [...data.labels,data.direct||0,data.relayed||0,data.unknown||0,bytes(data.in),bytes(data.out)])
    {
      const cell=row.insertCell();
      cell.dataset.label=names[cell.cellIndex];
      cell.textContent=v;
    }
  }
  if (!rows.length) body.insertRow().insertCell().textContent='No joins yet';
}
function render({usage:u,traffic:t,links,dailyLinks,email}) {
  const off=u.unavailable;
  put('status',off?'Usage check unavailable. Last known totals shown.':t.unavailable?'Traffic breakdown temporarily unavailable.':'');
  put('month',u.checkedAt?'Account checked '+time(u.checkedAt)+' UTC':'Waiting for the first account reading');
  put('used',bytes(u.usedBytes)); el('bar').value=(u.usedBytes||0)/1e9;
  put('remaining',u.remainingGB==null?'—':u.remainingGB.toFixed(2)+' GB left');
  put('cost',u.estimatedCostUSD==null?'—':'Estimated overage $'+u.estimatedCostUSD.toFixed(2));
  put('level',!u.allowed?'New relays paused':u.level===800?'High usage':u.level===500?'Usage warning':'Relay available');
  el('level').className=!u.allowed?'stop':u.level?'warn':'';
  put('mail',!email.configured?'Email alerts off':email.retrying?'Email delivery failed. Retrying in one hour.':email.lastSent?'Last email alert at '+email.lastSent+' GB':'Email alerts on');
  const count=k=>dailyLinks.reduce((sum,row)=>sum+row[k],0);
  put('direct',count('direct')); put('relayed',count('relayed'));
  put('unknown',count('unknown')?count('unknown')+' connections did not report a route.':'');
  put('input',bytes(t.game?.in)); put('output',bytes(t.game?.out));
  function combine(rows,traffic,key){
    const data=new Map(rows.map(x=>[x[key],x]));
    for(const x of traffic||[]) data.set(x[key],{...data.get(x[key]),...x});
    return Array.from(data.values());
  }
  table('days',['Day'],combine(dailyLinks,t.daily,'day').sort((a,b)=>b.day.localeCompare(a.day)).map(r=>({...r,labels:[r.day]})));
  table('rooms',['Usage ID','First join'],combine(links,t.rooms,'id').map(r=>({...r,labels:[r.id?.slice(0,8)||'Unknown',r.connected?time(r.connected):'—']})));
}
let key='';
async function load(){
  if(!key)return;
  el('refresh').disabled=true;
  try{
    const response=await fetch(location.pathname,{headers:{Authorization:'Bearer '+key,Accept:'application/json'},cache:'no-store',redirect:'error'});
    if(!response.ok)throw new Error(response.status===401?'Check the owner key.':'Report unavailable. Please retry.');
    render(await response.json());
    el('login').hidden=true; el('report').hidden=el('lock').hidden=false;
  }catch(e){put('status',e.message)}
  finally{el('refresh').disabled=false}
}
document.querySelector('form').onsubmit=e=>{e.preventDefault();key=el('key').value.trim();el('key').value='';load()};
el('refresh').onclick=load;
el('lock').onclick=()=>location.reload();
setInterval(()=>{if(!document.hidden&&!el('report').hidden)load()},60000);
</script></html>`;
