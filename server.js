'use strict';
// 理線達人 3D — 多人連線伺服器
// 靜態檔案 + WebSocket；多房間（房間代碼）、伺服器權威的遊戲狀態、不落地存檔（進度由房主的瀏覽器保存）
// 世界是一座分成 6 區的大型機房：用賺到的錢逐區解鎖，每一區各自升級。
const http=require('http'),fs=require('fs'),path=require('path'),os=require('os');
const {WebSocketServer}=require('ws');
const PORT=+process.env.PORT||8765,ROOT=__dirname;
const PORT_X=3.7,PORT_Y=1.25,ROW_DZ=0.8,SEG=0.3,MAXP=6,MAXROOMS=500;
const BAYS=6,CAP=18,BAY_LEN=14;
const BAY_COST=[0,1000,6000,50000,180000,750000],BAY_MULT=[1,2.2,5,11,25,60],BAY_BASE=[4,6,6,8,9,10];
const zc=b=>-b*BAY_LEN,bayOf=i=>Math.floor(i/CAP),slotZ=k=>(k-6.5)*ROW_DZ;
const rnd=(a,b)=>a+Math.random()*(b-a);
const bayAt=z=>Math.max(0,Math.min(BAYS-1,Math.round(-z/BAY_LEN)));
const shuffle=a=>{for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]]}return a};
const UPS={value:[60,3,30],speed:[50,1.7,8],snap:[50,1.7,6],ctime:[80,1.8,8],ccap:[150,2,6],ins:[150,2,3],drone:[300,2.6,4],dspeed:[200,2,5],scan:[120,1.8,5],bonus:[300,2,10]};
// 機房改造：每開一道閘門，全隊三選一（一輪最多 5 項）
const LV_COST=[800,3000,16000,80000,300000,1000000];
// 多人專屬的角色分工（兩人以上才生效）：接線員、檢查員、維修員
const ROLES=['plug','scan','fix'];
const PERKS=['tempo','union','slim','audit','radar','clean','rush','cheat','hot'];
const TYPE_PAY={n:1,gold:5,knot:2,dust:1.5,heavy:3,live:3,dud:2};
// 每一區的辨識規則：顏色 / 讀編號 / 查配線表 / 讀路由單 / 會換的配線表 / 隨機
const PROTO=['color','addr','chart','route','shift','mix'];
function numbers(k){const out=[],pool=shuffle(Array.from({length:90},(_,i)=>i+10));
  for(const v of pool){if(out.length>=k)break;if(!out.includes(v))out.push(v);const rv=(v%10)*10+Math.floor(v/10);if(rv>=10&&rv!==v&&out.length<k&&!out.includes(rv)&&Math.random()<.5)out.push(rv)}
  return shuffle(out)}
const MOD_PAY={none:1,blackout:1.5,rush:1.5,infest:1.3,surge:1.3};
// 合約：清完一區後從兩張裡選一張，決定下一批線堆的條件與報酬
const CON_PAY={none:1,dbl:1.6,blind:2,timed:1.5,swap:1.3,calm:.8};

/* ---------- 靜態檔案 ---------- */
const MIME={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.json':'application/json','.css':'text/css'};
const server=http.createServer((req,res)=>{
  let u;try{u=decodeURIComponent(req.url.split('?')[0])}catch(e){res.writeHead(400);return res.end()}
  if(u.includes('\0')){res.writeHead(400);return res.end()}
  if(u==='/')u='/index.html';
  if(u==='/healthz'){res.writeHead(200);return res.end('ok')}
  if(u.startsWith('/vendor/three/'))u='/node_modules/three/'+u.slice(14);
  const ok=['/index.html','/game.js','/classic.html','/p2p.js','/host-worker.js','/server.js'].includes(u)||u.startsWith('/node_modules/three/');
  const f=path.normalize(path.join(ROOT,u));
  if(!ok||u.includes('..')||!f.startsWith(ROOT)){res.writeHead(404);return res.end('not found')}
  try{fs.readFile(f,(err,data)=>{
    if(err){res.writeHead(404);return res.end('not found')}
    res.writeHead(200,{'Content-Type':MIME[path.extname(f)]||'application/octet-stream','Cache-Control':u.startsWith('/node_modules/')?'public, max-age=86400':'no-cache'});res.end(data);
  })}catch(e){res.writeHead(400);res.end()}
});

function cleanSave(d){
  const S={money:0,total:0,up:{},stats:{cables:0,jobs:0,gold:0,stars:0,bugs:0,perfect:0,duds:0,miss:0},bays:[],won:false,pres:0,perks:[]};
  for(let b=0;b<BAYS;b++)S.bays.push({open:b===0,lvl:1});
  if(!d||typeof d!=='object')return S;
  const num=(v,a,b,def)=>Number.isFinite(v)?Math.min(b,Math.max(a,v)):def;
  S.won=!!d.won;S.pres=Math.floor(num(d.pres,0,99,0));S.money=num(d.money,0,1e300,0);S.total=num(d.total,0,1e300,0);
  for(const id in UPS)if(d.up&&Number.isFinite(d.up[id]))S.up[id]=Math.floor(num(d.up[id],0,UPS[id][2],0));
  for(const k in S.stats)if(d.stats)S.stats[k]=Math.floor(num(d.stats[k],0,1e12,0));
  S.perks=[];if(Array.isArray(d.perks))for(const x of d.perks)if(PERKS.includes(x)&&!S.perks.includes(x)&&S.perks.length<BAYS-1)S.perks.push(x);
  if(Array.isArray(d.bays))for(let b=0;b<BAYS;b++){const x=d.bays[b]||{};S.bays[b].lvl=Math.floor(num(x.lvl,1,999,1));S.bays[b].open=b===0||(!!x.open&&S.bays[b-1].open)}
  return S;
}

/* ---------- 房間 ---------- */
const rooms=new Map();
const send=(ws,o)=>{if(ws.readyState===1)ws.send(JSON.stringify(o))};
function newCode(){const A='ABCDEFGHJKLMNPQRSTUVWXYZ';for(;;){let c='';for(let i=0;i<4;i++)c+=A[Math.floor(Math.random()*A.length)];if(!rooms.has(c))return c}}

class Room{
  constructor(code,save,pub,hostUid){
    this.code=code;this.pub=!!pub;this.hostUid=hostUid;this.S=cleanSave(save);this.players=new Map();this.nextId=1;this.seq=1;this.emptyT=0;this.born=Date.now();this.ban=new Set();this.bank=new Map();this.saveT=20;
    this.W={rows:new Array(BAYS*CAP).fill(null),cables:new Array(BAYS*CAP).fill(null),bays:[],drones:[],bugs:[],combo:0,comboT:0,packet:null,packetT:45,
      urgent:null,urgentT:20,bugT:30,powOff:0,powCd:0,locks:{},chaosT:rnd(70,100),multT:0,slotCd:0,hot:null,hotT:rnd(90,140)};
    for(let b=0;b<BAYS;b++)this.W.bays.push({state:'idle',stateT:0,waveT:0,started:false,par:[60,90],layout:'std',mod:'none',heaps:[[0,zc(b),2]],n:0,proto:'color',legend:null,rk:0,miss:0});
    this.S.perks.length=Math.min(this.S.perks.length,this.S.bays.filter(x=>x.open).length-1);this.W.offer=null;this.rollOffer();this.syncDrones();
    for(let b=0;b<BAYS;b++)if(this.S.bays[b].open)this.buildBay(b);
  }
  lv(id){return this.S.up[id]||0}
  lvCost(b){return Math.floor(LV_COST[b]*Math.pow(1.6,this.S.bays[b].lvl-1))}
  has(id){return this.S.perks.includes(id)}
  rollOffer(){const W=this.W,S=this.S;if(W.offer||S.bays.filter(x=>x.open).length-1<=S.perks.length)return;W.offer=shuffle(PERKS.filter(x=>!S.perks.includes(x))).slice(0,3)}
  takePerk(id,by,votes){const W=this.W,S=this.S;S.perks.push(id);W.offer=null;W.pv=null;this.rollOffer();this.syncDrones();this.bc({t:'perk',id,by,votes:votes||null,perks:S.perks,offer:W.offer,drones:W.drones.length,vals:this.vals()});this.pushSave()}
  endVote(){const W=this.W,pv=W.pv;W.pv=null;if(!pv)return;const n={};let first=null;if(W.offer)for(const k in pv.v){const id=pv.v[k];if(!W.offer.includes(id)||!this.players.has(+k))continue;n[id]=(n[id]||0)+1;if(first===null)first=+k}
    const ids=Object.keys(n);if(!ids.length){this.bc({t:'pvote',left:0,v:[]});return}const mx=Math.max(...ids.map(i=>n[i])),top=ids.filter(i=>n[i]===mx);this.takePerk(top[Math.floor(Math.random()*top.length)],first,{n,tie:top.length>1})}
  cost(id){return Math.floor(UPS[id][0]*Math.pow(UPS[id][1],this.lv(id)))}
  value(b){const v=x=>{const l=this.S.bays[x].lvl;return 10*BAY_MULT[x]*Math.pow(1.22,Math.min(l-1,9))*Math.pow(1.08,Math.max(0,l-10))},fv=x=>{let r=v(0);for(let k=1;k<=x;k++)r=Math.max(v(k),r*1.3);return r},h=this.W.hot,d=this.deepest(),me=fv(b);
    if(h&&h.b===b)return Math.max(me,fv(d))*(this.has('hot')?2:1.25);
    return d===BAYS-1&&!this.S.won&&this.S.bays[b].lvl<4?Math.max(me,fv(d)):me}
  vals(){return this.W.bays.map((_,b)=>this.value(b))}
  is(p,r){return this.players.size>=2&&!!p&&p.role===r}
  // 聯合任務：兩人以上才會出現，限時內全隊一起達成就有獎金
  misStart(){const W=this.W,n=this.players.size,k=['relay','sync','clean'][Math.floor(Math.random()*3)],d=this.deepest();W.mis={k,need:k==='relay'?3:k==='sync'?2:Math.max(4,2*n),got:0,t:k==='clean'?50:60,reward:Math.floor(this.value(d)*this.payMult(d)*12)};this.bc({t:'mis',k,need:W.mis.need,got:0,left:W.mis.t,reward:W.mis.reward})}
  misEnd(ok,quiet){const W=this.W,m=W.mis;if(!m)return;W.mis=null;W.misT=ok?rnd(80,130):rnd(60,100);if(ok){this.earn(m.reward);for(const q of this.players.values())this.tip(q,m.reward*.05)}if(!quiet)this.bc({t:'misend',ok,k:m.k,reward:ok?m.reward:0})}
  misHit(kind){const m=this.W.mis;if(!m||m.k!==kind)return;m.got++;if(m.got>=m.need)this.misEnd(true);else this.bc({t:'misp',got:m.got})}
  crew(){const n=this.players.size;return n>=3&&this.S.bays.filter(x=>x.open).length*2>=n?1:Math.min(3,Math.max(0,n-1))}
  // 小組加成：三人以上時，一區裡不超過兩個人，這一區的收益 x1.3；超過兩人則稀釋成 2/人數（鼓勵分頭作業，不要全擠在一起）
  squad(b){if(this.players.size<3)return 1;let k=0;for(const p of this.players.values())if(bayAt(p.z)===b)k++;return k<=2?1.3:2/k}
  pc(b){return Math.max(this.players.size,this.W.bays[b].pc||0)}
  payMult(b){const pc=this.pc(b);return Math.pow(1.25,this.lv('value'))*(pc<=1?1.25:.66*Math.pow(2/pc,.9))*MOD_PAY[this.W.bays[b].mod]*(this.W.multT>0?3:1)*CON_PAY[this.W.bays[b].con||'none']*(1+.5*this.S.pres)}
  // 混亂事件：隨機發生，或被拉霸機抽中
  chaos(by,why){
    const ks=why==='miss'?['dark','slip','mirror','bugs','shuffle','speed']:['dark','slip','mirror','bonus','bugs','shuffle','speed'];
    const W=this.W,deep=this.deepest();if(why!=='miss'&&this.players.size>1&&deep>=3)ks.push('swap');const k=ks[Math.floor(Math.random()*ks.length)];let tp=null,sw=null;
    if(k==='swap'){const ps=[...this.players.values()].sort((a,z)=>(a.tips||0)-(z.tips||0)),a=ps[0],z=ps[ps.length-1];if(!((z.tips||0)-(a.tips||0)>=1))return this.chaos(by,why);const t=a.tips||0;a.tips=z.tips||0;z.tips=t;this.tipD=true;sw=[z.id,a.id]}
    if(k==='bonus')W.multT=20;
    if(k==='bugs')for(let i=0;i<4;i++)W.bugs.push({id:this.seq++,x:rnd(-2.5,2.5),z:zc(deep)-6.6,phase:'seek',t:0,c:null,e:0,life:60,wx:rnd(-2,2),wz:zc(Math.floor(Math.random()*(deep+1)))});
    if(k==='shuffle'){const ps=[...this.players.values()];
      if(ps.length<2)return this.chaos(by,why);tp=ps.length>1?ps.map((p,i)=>{const q=ps[(i+1)%ps.length];return[p.id,q.x,q.z]}):ps.map(p=>[p.id,rnd(-2,2),zc(Math.floor(Math.random()*(deep+1)))+6.7])}
    this.bc({t:'chaos',k,dur:k==='bonus'?20:k==='swap'?4:16,by:by||null,why:why||null,tp,sw});
  }
  tip(q,v){const p=typeof q==='number'?this.players.get(q):q;if(p&&typeof p==='object'&&Number.isFinite(v)&&v){p.tips=Math.max(0,(+p.tips||0)+v);this.tipD=true}}
  comboMult(){return Math.min(1+(.1+.015*this.lv('ccap'))*this.W.combo,2+.5*this.lv('ccap')+(this.has('tempo')?1.5:0))}
  earn(v){this.S.money+=v;this.S.total+=v}
  deepest(){let d=0;for(let b=0;b<BAYS;b++)if(this.S.bays[b].open)d=b;return d}
  bc(o,except){const s=JSON.stringify(o);for(const p of this.players.values())if(p!==except&&p.ws.readyState===1)p.ws.send(s)}
  portPos(r,s){return this.W.rows[r]['p'+s]}
  pushSave(){const s=JSON.stringify({t:'save',save:this.S});for(const p of this.players.values())if(p.uid&&p.uid===this.hostUid&&p.ws.readyState===1)p.ws.send(s)}
  bayInfo(b){const B=this.W.bays[b],s=this.S.bays[b];return{open:s.open,lvl:s.lvl,layout:B.layout,mod:B.mod,par:B.par,heaps:B.heaps,state:B.state,pc:this.pc(b),val:this.value(b),cost:BAY_COST[b],con:B.con||'none',proto:B.proto,legend:B.legend,rk:B.rk,nd:B.nd||0,jackR:B.state==='play'&&B.jackShown&&B.jack>=0?B.jack:-1,jackE:B.jackShown?(Date.now()-B.jackT)/1000:0,offers:B.state==='clear'?B.offers||null:null,picked:B.state==='clear'?B.pick||null:null,gambled:!!B.gambled||!B.lastBonus,left:B.state==='clear'?Math.max(0,B.stateT):0}}
  pub_(){const W=this.W,S=this.S;return{rows:W.rows,cables:W.cables,bays:W.bays.map((_,b)=>this.bayInfo(b)),money:S.money,up:S.up,stats:S.stats,combo:W.combo,perks:S.perks,offer:W.offer,code:this.code,won:S.won,pres:S.pres,hot:W.hot?W.hot.b:-1}}
  bayMsg(b){return{t:'bay',b,info:this.bayInfo(b),rows:this.W.rows.slice(b*CAP,b*CAP+CAP),cables:this.W.cables.slice(b*CAP,b*CAP+CAP)}}

  buildBay(b,con='none'){
    const W=this.W,S=this.S,B=W.bays[b],L=S.bays[b].lvl,Z=zc(b),o=b*CAP;
    for(let i=0;i<CAP;i++){W.rows[o+i]=null;W.cables[o+i]=null}
    for(const p of this.players.values())if(p.hold&&bayOf(p.hold.c)===b)p.hold=null;
    for(const d of W.drones)if(d.c!==null&&bayOf(d.c)===b){d.c=null;d.phase='idle';d.t=1}
    W.bugs=W.bugs.filter(x=>x.c===null||bayOf(x.c)!==b);
    if(W.urgent&&bayOf(W.urgent.r)===b){W.urgent=null;W.urgentT=rnd(35,60)*(this.has('rush')?.5:1);this.bc({t:'urgfail',q:1})}
    B.pc=this.players.size;
    const layout=this.layoutOf(b,L);
    const n=Math.max(4,Math.min(BAY_BASE[b]+-(this.players.size<=1?Math.min(L-1,2):0)+L+(con==='dbl'?4:0)+2*this.crew(),{std:14,tier:18,cross:10,twin:14}[layout])-(this.has('slim')?2:0)),nc=Math.min(3+b+Math.floor((L-1)/3),8);
    B.layout=layout;B.n=n;B.mod=L>=(b===0?3:2)?['blackout','rush','infest','surge','none','none'][Math.floor(Math.random()*6)]:'none';
    let proto=b===5?['color','addr','chart','route','shift'][Math.floor(Math.random()*5)]:PROTO[(b+Math.floor((L-1)/3)+S.pres)%5];
    if(con==='swap'){const o2=['color','addr','chart','route','shift'].filter(x=>x!==proto);B.con=con;proto=o2[Math.floor(Math.random()*4)]}
    B.con=con;B.offers=null;B.pick=null;B.by={};if(con==='calm')B.mod='none';
    B.proto=proto;B.miss=0;B.chaosed=false;B.fined=0;B.gp=null;B.legend=null;B.rk=proto==='shift'?this.rekeyT():0;B.jack=L>=2?o+Math.floor(Math.random()*n):-1;B.jackShown=false;
    // 每一排的鑰匙與標示（rk）、每條線的標籤
    const rk=[];
    if(proto==='color'||proto==='chart'||proto==='shift'){
      if(proto!=='color')B.legend=shuffle([0,1,2,3,4,5,6,7]);
      const cols=[];for(let i=0;i<n;i++)cols.push(i<nc?i:Math.floor(Math.random()*nc));shuffle(cols);
      for(const k of cols)rk.push(proto==='color'?{key:k,color:k,labL:'c'+k,labR:'c'+k,tag:'c'+k,cc:k}:{key:k,color:-1,labL:'g'+B.legend[k],labR:'g'+B.legend[k],tag:'t'+k,cc:k});
    }else{
      const nums=numbers(proto==='route'?n*2:n);
      for(let i=0;i<n;i++){const cc=Math.floor(Math.random()*8);
        if(proto==='addr'){const v=nums[i];rk.push({key:v,color:Math.floor(Math.random()*8),labL:'n'+v,labR:'n'+v,tag:'n'+v,cc})}
        else{const a=nums[i*2],c2=nums[i*2+1];rk.push({key:a*100+c2,color:-1,labL:'n'+a,labR:'n'+c2,tag:'r'+a+'>'+c2,cc})}}
    }
    const m=layout==='tier'?Math.ceil(n/2):n,start=Math.floor((14-m)/2);
    rk.forEach((k,i)=>{
      let zl=slotZ(start+i),zr=zl,y=PORT_Y;
      if(layout==='cross')zr=slotZ(start+n-1-i);
      if(layout==='tier'){zl=zr=slotZ(start+Math.floor(i/2));y=i%2?.75:1.6}
      W.rows[o+i]={color:k.color,key:k.key,labL:k.labL,labR:k.labR,L:null,R:null,cable:null,done:false,pL:[-PORT_X,y,Z+zl],pR:[PORT_X,y,Z+zr]}});
    B.heaps=layout==='twin'?[[0,Z-3.3,1.2+n*.04],[0,Z+3.3,1.2+n*.04]]:[[0,Z,1.5+n*.07]];
    const maxD={};for(let i=0;i<n;i++){const r=W.rows[o+i],d=Math.hypot(r.pR[0]-r.pL[0],r.pR[2]-r.pL[2]);maxD[r.key]=Math.max(maxD[r.key]||0,d)}
    const pLive=B.mod==='surge'?.3:.1;
    // 壞線：標籤對不上任何插孔，要丟進回收桶（丟錯或硬插都算失誤）
    const list=rk.map(k=>({key:k.key,tag:k.tag,cc:k.cc}));
    const nd=con==='calm'?0:Math.min(CAP-n,b===0&&L<3?0:1+(L>=4?1:0));
    for(let j=0;j<nd;j++){let tag=null,cc=Math.floor(Math.random()*8);
      if(proto==='addr'){let v;do v=10+Math.floor(Math.random()*90);while(rk.some(k=>k.key===v));tag='n'+v}
      else if(proto==='route'){const a=rk[Math.floor(Math.random()*n)],c2=rk[Math.floor(Math.random()*n)];if(a!==c2)tag=a.labL.replace('n','r')+'>'+c2.labR.slice(1)}
      else{const un=[];for(let k=0;k<8;k++)if(!rk.some(x=>x.key===k))un.push(k);if(un.length){cc=un[Math.floor(Math.random()*un.length)];tag=(proto==='color'?'c':'t')+cc}}
      if(tag)list.push({key:-1,tag,cc,dud:true})}
    const tot=list.length;B.nd=tot-n;
    shuffle(list).forEach((k,ki)=>{
      let type='n',p=Math.random();const pick=(ok,pr,t)=>{if(type!=='n'||!ok)return;if(p<pr)type=t;else p-=pr};
      if(k.dud)type='dud';
      pick(L>=2||b>=1,.09,'gold');pick(b>=1,.11,'heavy');pick(b>=2,.12,'knot');pick(b>=3,pLive,'live');pick(b>=4,.12,'dust');
      const hi=ki%B.heaps.length,H=B.heaps[hi],cnt=Math.round((Math.max(9.4,(maxD[k.key]||7.4)+2.2)+rnd(0,1))/SEG)+1,nodes=[];
      let a=rnd(0,6.28),kk=rnd(-.3,.3),x=H[0]+rnd(-.8,.8),z=H[1]+rnd(-.8,.8);
      for(let i=0;i<cnt;i++){
        nodes.push(Math.round(x*100),0,Math.round(z*100));
        a+=kk+rnd(-.25,.25);if(Math.random()<.08)kk=rnd(-.35,.35);
        x+=Math.cos(a)*SEG;z+=Math.sin(a)*SEG;
        if(Math.hypot(x-H[0],z-H[1])>H[2])a=Math.atan2(H[1]-z,H[0]-x)+rnd(-.7,.7);
      }
      W.cables[o+ki]={id:o+ki,color:k.cc,key:k.key,tag:k.tag,type,knot:type==='knot'?3:0,rev:type!=='dust'&&con!=='blind',plug:[null,null],held:[null,null],row:null,done:false,lift:false,nodes,blk:[],thrown:null,heap:hi};
    });
    // 纏繞：下層的線會被上層的線壓住（越深的區、等級越高越常見）
    if(!(b===0&&L===1)){const pB=Math.min(.12+.06*L+.07*b,.75);
      for(let i=0;i<tot-1;i++){const me=W.cables[o+i],above=[];for(let j=i+1;j<tot;j++)if(W.cables[o+j].heap===me.heap)above.push(o+j);shuffle(above);
        if(above.length&&Math.random()<pB)me.blk.push(above[0]);
        if(above.length>1&&Math.random()<pB*.45)me.blk.push(above[1])}}
    const team=this.players.size<=1?.77:1+.35*this.crew(),rush=B.mod==='rush'?.85:1;
    const hard=proto==='color'||proto==='addr'?1:1.4;
    B.par=[Math.round(n*10*rush*hard/team+10),Math.round(n*17*rush*hard/team+15)];
    B.waveT=0;B.started=false;B.state='play';
  }
  isBlocked(c){
    if(c.plug[0]||c.plug[1])return false;
    return c.blk.some(j=>{const x=this.W.cables[j];return x&&!x.done&&!x.lift&&!x.plug[0]&&!x.plug[1]&&x.held[0]===null&&x.held[1]===null});
  }
  whyInvalid(c,e,r,s){
    const row=this.W.rows[r];if(!row||(s!=='L'&&s!=='R')||bayOf(r)!==bayOf(c.id))return 'bad';
    if(c.done||c.plug[e])return 'plugged';
    if(!c.rev)return 'dust';if(c.knot>0)return 'knot';
    if(this.isBlocked(c))return 'blocked';
    if(row.done||row[s]!==null)return 'used';
    if(row.key!==c.key)return 'key';
    if(c.row!==null){if(c.row!==r)return 'row'}else if(row.cable!==null)return 'taken';
    return '';
  }
  doPlug(c,e,r,s,by,thrown){
    const W=this.W,S=this.S,row=W.rows[r],b=bayOf(c.id),B=W.bays[b];c.plug[e]={r,s};c.held[e]=null;c.thrown=null;row[s]=c.id;row.cable=c.id;c.row=r;B.started=true;if(typeof by==='number')c.own=by;(c.pb||(c.pb=[null,null]))[e]=typeof by==='number'?by:null;
    const pp=this.portPos(r,s),i=(e?c.nodes.length/3-1:0)*3;c.nodes[i]=Math.round(pp[0]*100);c.nodes[i+1]=Math.round(pp[1]*100);c.nodes[i+2]=Math.round(pp[2]*100);
    this.bc({t:'plug',c:c.id,e,r,s,by,thrown:!!thrown});
    if(!(c.plug[0]&&c.plug[1]))return;
    row.done=true;c.done=true;
    const human=typeof by==='number';
    const cw=9+this.lv('ctime')+(this.players.size<=1?5:0)+(this.has('tempo')?4:0),own=!human&&this.players.has(c.own)?c.own:null;
    if(human){W.combo++;W.comboT=cw}else if(own!==null){W.combo++;W.comboT=cw}
    const urg=!!(W.urgent&&W.urgent.r===r);if(urg){W.urgent=null;W.urgentT=rnd(35,60)*(this.has('rush')?.5:1)}
    const multi=this.players.size>=2,now0=Date.now(),relay=human&&multi&&c.pb[0]!==null&&c.pb[1]!==null&&c.pb[0]!==c.pb[1]&&this.players.has(c.pb[0])&&this.players.has(c.pb[1]),sync=human&&multi&&!!W.lastDone&&W.lastDone.by!==by&&now0-W.lastDone.t<=2500&&this.players.has(W.lastDone.by);
    if(human)W.lastDone={by,t:now0};
    const v=this.value(b)*TYPE_PAY[c.type]*(human||own!==null?this.comboMult():1)*(human&&this.is(this.players.get(by),'plug')?1.2:1)*(relay?1.3:1)*(sync?1.5:1)*this.payMult(b)*this.squad(b)*(urg?(this.has('rush')?5:3):1)*(thrown?1.5:1);
    const jack=B.jack===r,jm=jack?(B.jackShown?Math.min(8,Math.max(5,8-Math.floor(Math.max(0,Date.now()-B.jackT-6000)/4000))):5)+(this.has('radar')?3:0):1,jv=v*jm;if(jack)B.jack=-1;
    if(human){const x=B.by[by]||(B.by[by]={done:0,miss:0,earn:0,nm:(this.players.get(by)||{}).name||''});x.done++;x.earn+=jv;this.tip(by,jv*(jack?.15:.1));if(relay)this.tip(c.pb[1-e],jv*.05)}
    else if(own!==null){const x=B.by[own]||(B.by[own]={done:0,miss:0,earn:0,nm:this.players.get(own).name});x.done++;x.earn+=jv;this.tip(own,jv*.05)}
    this.earn(jv);S.stats.cables++;if(c.type==='gold')S.stats.gold++;
    for(const d of W.drones)if(d.c===c.id){d.c=null;d.phase='idle';d.t=.5}
    this.bc({t:'done',c:c.id,r,v:jv,jack,jm,by,combo:W.combo,urg,thrown:!!thrown,relay,sync});
    if(relay)this.misHit('relay');if(sync)this.misHit('sync');if(human)this.misHit('clean');
    if(B.jack>=0&&!B.jackShown){let left=0;for(let k=0;k<CAP;k++){const x=W.rows[b*CAP+k];if(x&&!x.done)left++}if(left>0&&left<=B.n*.75){B.jackShown=true;B.jackT=Date.now();this.bc({t:'jack',b,r:B.jack})}}
    for(let k=0;k<CAP;k++){const x=W.rows[b*CAP+k];if(x&&!x.done)return}
    const stars=B.waveT<=B.par[0]?3:B.waveT<=B.par[1]?2:1;
    const perfect=!B.fined,pm=perfect?(this.has('clean')?2.5:1.5):B.fined<=2?1.2:1;
    let clown=null,cm=1;for(const id in B.by)if(B.by[id].miss>cm){cm=B.by[id].miss;clown=+id}
    const late=B.con==='timed'&&B.waveT>B.par[1];
    {const L2=S.bays[b].lvl+1,cap={std:14,tier:18,cross:10,twin:14}[this.layoutOf(b,L2)];B.offers=shuffle(['dbl','blind','timed','swap','calm'].filter(x=>x!=='dbl'||BAY_BASE[b]+L2+2*this.crew()+2<=cap)).slice(0,2)}B.pick=null;
    const bonus=this.value(b)*B.n*.4*[0,.6,1.2,2][stars]*this.payMult(b)*this.squad(b)*(1+.6*this.lv('bonus'))*pm*(late?0:1)*(this.has('audit')?1.6:1);
    this.earn(bonus);S.stats.stars+=stars;S.stats.jobs++;if(perfect)S.stats.perfect++;B.lastBonus=bonus;B.gambled=false;B.gk=0;B.re=null;
    B.state='clear';B.stateT=10;W.bugs=W.bugs.filter(x=>x.c===null||bayOf(x.c)!==b);
    let mvp=null,md=0,me2=0;for(const id in B.by){const x=B.by[id];if(this.players.has(+id)&&(x.done>md||(x.done===md&&x.done>0&&x.earn>me2))){md=x.done;me2=x.earn;mvp=+id}}const mt=Math.floor(bonus*.06);if(mvp!==null)this.tip(mvp,mt);
    let treat=0;{const cp=this.players.get(clown),n=this.players.size-1;if(cp&&n>0){const each=Math.floor(Math.floor((cp.tips||0)*.2)/n);if(each>0){treat=each;for(const q of this.players.values())this.tip(q,q===cp?-each*n:each)}}}
    this.bc({t:'clear',mvp,mt,b,stars,bonus,perfect,pm,clown,cm,treat,late,offers:B.offers,board:Object.keys(B.by).map(id=>[+id,B.by[id].done,B.by[id].miss,Math.floor(B.by[id].earn),B.by[id].nm||'']),time:Math.round(B.waveT),lvl:S.bays[b].lvl+1});
  }
  // 插錯：罰錢、連擊歸零、線掉回地上、那個插孔短路鎖 4 秒
  layoutOf(b,L){return b===4?(L%2?'tier':'twin'):b===5?(L%2?'cross':'tier'):['std','tier','cross','twin'][b]}
  miss(p,c,r,s,th){
    const now=Date.now();if((p.missT||0)>now){if(r!==null)this.W.locks[r+s]=now+4000;this.W.bays[bayOf(c.id)].miss++;if(!th)this.releaseHold(p);this.bc({t:'miss',id:p.id,r,s,fine:0,b:bayOf(c.id),free:false});{const B0=this.W.bays[bayOf(c.id)];if(r!==null&&B0.jackShown&&B0.jack===r){B0.jack=-1;this.bc({t:'jackx',b:bayOf(c.id),by:p.id})}}return}p.missT=now+1200;
    const W=this.W,S=this.S,b=bayOf(c.id),B=W.bays[b],free=B.miss<this.lv('ins'),fine=free?0:Math.min(Math.floor(S.money),Math.floor(this.value(b)*this.payMult(b)*.5*(1+Math.min(B.miss,4))));
    S.money-=fine;if(!free){W.combo=0;B.fined=(B.fined||0)+1;if(W.mis&&W.mis.k==='clean')this.misEnd(false)}B.miss++;(B.by[p.id]||(B.by[p.id]={done:0,miss:0,earn:0,nm:p.name})).miss++;S.stats.miss++;if(r!==null)W.locks[r+s]=Date.now()+4000;
    if(th)c.thrown=null;else this.releaseHold(p);this.bc({t:'miss',id:p.id,r,s,fine,b,free});
    if(r!==null&&B.jackShown&&B.jack===r){B.jack=-1;this.bc({t:'jackx',b,by:p.id})}
    if(!free&&B.fined>=3&&!B.chaosed){B.chaosed=true;this.chaos(p.id,'miss')}
  }
  rekeyT(){return this.players.size>=3?45:this.players.size===2?60:75}
  rekey(b){
    const B=this.W.bays[b],labs=[];B.legend=shuffle(B.legend.slice());B.rk=this.rekeyT();
    for(let i=b*CAP;i<b*CAP+CAP;i++){const r=this.W.rows[i];if(r&&!r.done){r.labL=r.labR='g'+B.legend[r.key];labs.push([i,r.labL])}}
    this.bc({t:'rekey',b,legend:B.legend,labs});
  }
  unplug(c,e,by){
    const p=c.plug[e];if(!p)return;this.W.rows[p.r][p.s]=null;c.plug[e]=null;
    if(!c.plug[1-e]){this.W.rows[p.r].cable=null;c.row=null}
    this.bc({t:'unplug',c:c.id,e,by});
  }
  dropDrone(d){const c=this.W.cables[d.c];if(c)for(let e=0;e<2;e++)if(c.held[e]==='d'+d.i){c.held[e]=null;this.bc({t:'rel',c:c.id,e,by:'d'+d.i})}d.c=null;d.phase='idle';d.t=1}
  releaseHold(p,nodes,thrown){
    if(!p.hold)return;const c=this.W.cables[p.hold.c],e=p.hold.e;p.hold=null;
    if(!c||c.held[e]!==p.id)return;c.held[e]=null;
    if(Array.isArray(nodes)&&nodes.length===c.nodes.length&&nodes.every(v=>Number.isFinite(v)&&Math.abs(v)<12000))c.nodes=nodes;else nodes=null;
    if(thrown)p.throwYaw=p.yaw;c.thrown=thrown?{by:p.id,e,at:Date.now(),until:Date.now()+2500}:null;if(thrown)p.throwT=Date.now();
    this.bc({t:'rel',c:c.id,e,by:p.id,nodes,thrown:!!thrown});
  }
  syncDrones(){const W=this.W;while(W.drones.length<this.lv('drone')+(this.has('union')?2:0)){const i=W.drones.length;W.drones.push({i,x:(i-1.5)*1.2,y:2.5,z:6.5,c:null,e:0,phase:'idle',t:1,tr:null})}}
  pickTarget(c,e,from){
    let best=null,bd=1e9;const o=bayOf(c.id)*CAP;
    for(let r=o;r<o+CAP;r++)for(const s of['L','R']){if(!this.W.rows[r]||this.whyInvalid(c,e,r,s))continue;const p=this.portPos(r,s),dd=Math.hypot(p[0]-from[0],p[2]-from[2]);if(dd<bd){bd=dd;best={r,s}}}
    return best;
  }
  tickDrones(dt){
    const W=this.W;
    const sp=2.6*Math.pow(1.3,this.lv('dspeed'))*(this.has('union')?1.3:1);
    for(const d of W.drones){
      const fly=(tx,ty,tz,s)=>{const dx=tx-d.x,dy=ty-d.y,dz=tz-d.z,L=Math.hypot(dx,dy,dz);if(L<=s*dt){d.x=tx;d.y=ty;d.z=tz;return true}d.x+=dx/L*s*dt;d.y+=dy/L*s*dt;d.z+=dz/L*s*dt;return false};
      const c=d.c!==null?W.cables[d.c]:null;
      if(!c||c.done){
        d.c=null;d.phase='idle';if(d.y<2.4)d.y=Math.min(2.5,d.y+dt);
        d.t-=dt;if(d.t>0)continue;d.t=.5;
        // 無人機不碰帶電線，也拉不動被壓住的線；挑最近的
        let k=null,bd=1e9;
        // 無人機只幫忙收尾：解繩結、把已經插好一端的線接上另一端（辨識要靠人）
        for(const x of W.cables){if(!x||x.done||x.type==='live'||x.type==='dud'||!(x.plug[0]||x.plug[1]||x.knot>0)||x.held[0]!==null||x.held[1]!==null||this.isBlocked(x)||W.drones.some(q=>q.c===x.id)||(x.row!==null&&W.bays[bayOf(x.id)].jackShown&&x.row===W.bays[bayOf(x.id)].jack))continue;
          const dd=Math.abs(x.nodes[2]/100-d.z)+Math.random()*3;if(dd<bd){bd=dd;k=x}}
        if(!k)continue;
        d.c=k.id;d.phase=k.knot>0?'knot':'fly';d.e=k.plug[0]?1:k.plug[1]?0:(Math.random()<.5?0:1);d.t=0;continue;
      }
      const node=i=>[c.nodes[i*3]/100,c.nodes[i*3+1]/100,c.nodes[i*3+2]/100];
      if(d.phase==='knot'){
        if(c.knot<=0){d.phase='fly';continue}
        const m=node(Math.floor(c.nodes.length/6));
        if(fly(m[0],m[1]+.5,m[2],sp*1.5)){d.t+=dt;if(d.t>.7){d.t=0;c.knot--;this.bc({t:'knot',c:c.id,k:c.knot})}}
      }else if(d.phase==='fly'){
        if(!c.plug[0]&&!c.plug[1]){d.c=null;d.phase='idle';d.t=1;continue}
        if(c.plug[d.e])d.e=1-d.e;
        if(c.held[d.e]!==null){this.dropDrone(d);continue}
        const m=node(d.e?c.nodes.length/3-1:0);
        if(fly(m[0],m[1]+.35,m[2],sp*1.5)){
          if(!c.rev){c.rev=true;this.bc({t:'reveal',c:c.id})}
          d.tr=this.pickTarget(c,d.e,m);if(!d.tr){this.dropDrone(d);continue}
          c.held[d.e]='d'+d.i;this.bc({t:'grab',c:c.id,e:d.e,by:'d'+d.i});d.phase='carry';
        }
      }else if(d.phase==='carry'){
        if(c.held[d.e]!=='d'+d.i){d.c=null;d.phase='idle';d.t=1;continue}
        if(this.whyInvalid(c,d.e,d.tr.r,d.tr.s)){d.tr=this.pickTarget(c,d.e,[d.x,d.y,d.z]);if(!d.tr)this.dropDrone(d);continue}
        const p=this.portPos(d.tr.r,d.tr.s);
        if(fly(p[0]+(d.tr.s==='L'?.25:-.25),p[1]+.2,p[2],sp)){this.doPlug(c,d.e,d.tr.r,d.tr.s,'d'+d.i);if(d.c!==null){d.phase='fly';d.e=1-d.e}}
      }
    }
  }
  // 咬線蟲：會爬去把只接了一端的線咬掉
  tickBugs(dt){
    const W=this.W,S=this.S,deep=this.deepest(),infest=W.bays.some((B,b)=>S.bays[b].open&&B.mod==='infest'),far=zc(deep)-6.6;
    if(deep>=1&&W.bugs.length<(infest?3:1)){W.bugT-=dt;if(W.bugT<=0){W.bugT=rnd(26,42)*(infest?.35:1);
      W.bugs.push({id:this.seq++,x:rnd(-2.5,2.5),z:far,phase:'seek',t:0,c:null,e:0,life:70,wx:rnd(-2,2),wz:zc(Math.floor(Math.random()*(deep+1)))});this.bc({t:'bugin'})}}
    for(let i=W.bugs.length-1;i>=0;i--){
      const b=W.bugs[i];b.life-=dt;
      const go=(tx,tz,s)=>{const dx=tx-b.x,dz=tz-b.z,L=Math.hypot(dx,dz);if(L<=s*dt){b.x=tx;b.z=tz;return true}b.x+=dx/L*s*dt;b.z+=dz/L*s*dt;return false};
      const c=b.c!==null?W.cables[b.c]:null,ok=c&&!c.done&&c.plug[b.e]&&!c.plug[1-b.e];
      if(b.phase==='seek'){
        if(b.life<=0){b.phase='flee';continue}
        if(!ok){b.c=null;const cand=[];for(const k of W.cables)if(k&&!k.done&&!W.bugs.some(q=>q!==b&&q.c===k.id))for(let e=0;e<2;e++)if(k.plug[e]&&!k.plug[1-e])cand.push([k.id,e]);
          if(cand.length){const pick=cand[Math.floor(Math.random()*cand.length)];b.c=pick[0];b.e=pick[1]}
          else if(go(b.wx,b.wz,1.4)){b.wx=rnd(-2.5,2.5);b.wz=zc(Math.floor(Math.random()*(deep+1)))+rnd(-5,5)}
          continue}
        const pl=c.plug[b.e],pp=this.portPos(pl.r,pl.s);
        if(go(pp[0]*.9,pp[2],2.4)){b.phase='chew';b.t=4.5;this.bc({t:'chew',id:b.id,c:c.id})}
      }else if(b.phase==='chew'){
        if(!ok){b.phase='seek';b.c=null;continue}
        b.t-=dt;if(b.t<=0){this.unplug(c,b.e,'bug');b.phase='flee'}
      }else if(go(b.x,far-.3,3.2))W.bugs.splice(i,1);
    }
  }
  tick(dt){
    const W=this.W,S=this.S;
    if(!this.players.size){this.emptyT+=dt;return}
    this.emptyT=0;
    if(W.combo>0){W.comboT-=dt;if(W.comboT<=0)W.combo=0}
    if(W.multT>0)W.multT-=dt;if(W.slotCd>0)W.slotCd-=dt;
    // 熱區：某個舊區暫時用最深區的單價，吸引人回頭
    if(W.hot){W.hot.t-=dt;if(W.hot.t<=0){W.hot=null;this.bc({t:'hot',b:-1,vals:this.vals()})}}
    else{W.hotT-=dt;if(W.hotT<=0){W.hotT=rnd(110,170);const dp=this.deepest();if(dp>=1){W.hot={b:Math.floor(Math.random()*dp),t:this.has('hot')?90:45};this.bc({t:'hot',b:W.hot.b,dur:W.hot.t,vals:this.vals()})}}}
    if(W.spin&&(W.spin.t-=dt)<=0){const sp=W.spin;W.spin=null;if(sp.mul>0)this.earn(sp.bet*sp.mul);const sq=this.players.get(sp.by);let tp=0;if(sq){tp=sp.mul>0?Math.floor(Math.min(sp.bet*(sp.mul-1)*.05,this.value(this.deepest())*this.payMult(this.deepest())*2)):sp.mul<0?-Math.floor((sq.tips||0)*.2):0;this.tip(sq,tp)}this.bc({t:'slot',by:sp.by,bet:sp.bet,mul:sp.mul,tip:tp});if(sp.mul<0)this.chaos(sp.by)}
    // 新手保護：第一批線清完之前不會有隨機混亂和急件
    if(S.stats.jobs>0&&(this.players.size>1||this.deepest()>=1))W.chaosT-=dt*(this.players.size<=1?.6:1);if(W.chaosT<=0){W.chaosT=rnd(75,130);this.chaos()}
    if((this.saveT-=dt)<=0){this.saveT=20;this.pushSave()}
    if(this.tipD){this.tipD=false;this.bc({t:'tips',l:[...this.players.values()].map(q=>[q.id,Math.floor(q.tips||0)])})}
    if(W.pv&&(W.pv.t-=dt)<=0)this.endVote();
    if(this.players.size>=2){if(W.mis){if((W.mis.t-=dt)<=0)this.misEnd(false)}else{if(W.misT===undefined)W.misT=rnd(45,70);if((W.misT-=dt)<=0)this.misStart()}}else if(W.mis)this.misEnd(false,true);
    this.tickDrones(dt);this.tickBugs(dt);
    for(let b=0;b<BAYS;b++){const B=W.bays[b];
      if(B.state==='play'){if(B.started)B.waveT+=dt;if(B.proto==='shift'&&B.started){B.rk-=dt;if(B.rk<=0)this.rekey(b)}}
      else if(B.state==='clear'){B.stateT-=dt;
        if(B.gp){B.gp.t-=dt;if(B.gp.t<=0){const win=Math.random()<(this.has('cheat')?.6:.5),face=win?B.gp.call:-B.gp.call,stake=Math.min(B.lastBonus,Math.floor(S.money)),gp=B.gp,by=gp.by,backs=[];B.gp=null;const lose=stake;if(win)this.earn(stake);else S.money-=lose;B.gk=(B.gk||0)+1;let gd=0;const G=this.players.get(by),nay=[];
          for(const id in gp.backs){const q=this.players.get(+id),k=gp.backs[id];if(!q)continue;const v=Math.min(k.stake,Math.floor(q.tips||0)),ok=(k.side>0)===win,d=k.side>0?(ok?Math.floor(v*1.5):-v):(ok?0:-v),rec=[+id,k.side,d];this.tip(q,d);backs.push(rec);if(k.side<0){if(ok)nay.push([q,rec]);else gd+=v}}
          // 唱衰是跟發起人對賭：他贏就收走唱衰的賭注；他輸就賠出自己 25% 的小費給唱衰的人平分
          if(win){if(G&&gd)this.tip(G,gd);else gd=0}else if(G&&nay.length){const each=Math.floor(Math.floor((G.tips||0)*.25)/nay.length);if(each>0){for(const[q,rec]of nay){this.tip(q,each);rec[2]+=each}gd=-each*nay.length;this.tip(G,gd)}}B.stateT=Math.max(B.pick?Math.min(B.stateT,2):B.stateT,1.2);if(win&&G&&B.gk<3&&stake>=1){B.re=by;B.lastBonus=stake*2;B.gambled=false;B.stateT=Math.max(B.stateT,4.5)}else B.re=null;this.bc({t:'gambled',b,by,win,face,v:win?stake:lose,re:B.re?B.gk:0,left:B.stateT,backs,gd})}}
        if(B.stateT<=0&&!B.gp){S.bays[b].lvl++;this.buildBay(b,B.pick||'none');this.bc(this.bayMsg(b));
        if(!S.won&&S.bays.every(x=>x.open&&x.lvl>=4)){S.won=true;this.bc({t:'win',stats:S.stats,total:S.total})}
        this.bc({t:'vals',vals:this.vals()});
        this.pushSave()}}}
    // 急件
    if(W.urgent){W.urgent.t-=dt;if(W.urgent.t<=0||!W.rows[W.urgent.r]){W.urgent=null;W.urgentT=rnd(35,60)*(this.has('rush')?.5:1);this.bc({t:'urgfail'})}}
    else if(S.stats.jobs>0){W.urgentT-=dt;if(W.urgentT<=0){const occ=new Set([...this.players.values()].map(p=>Math.max(0,Math.min(BAYS-1,Math.round(-p.z/BAY_LEN)))));const cand=[];W.rows.forEach((r,i)=>{if(r&&!r.done&&r.cable===null&&occ.has(bayOf(i)))cand.push(i)});
      if(cand.length>1){W.urgent={r:cand[Math.floor(Math.random()*cand.length)],t:36};this.bc({t:'urg',r:W.urgent.r})}else W.urgentT=8}}
    // 斷路器
    if(W.powCd>0)W.powCd-=dt;
    if(W.powOff>0){W.powOff-=dt;if(W.powOff<=0){W.powOff=0;
      for(const p of this.players.values()){const c=p.hold&&W.cables[p.hold.c];if(c&&c.type==='live'){this.releaseHold(p);this.bc({t:'zap',id:p.id})}}
      this.bc({t:'power',off:0,cd:W.powCd})}}
    // 幸運封包
    if(!W.packet){W.packetT-=dt;if(W.packetT<=0){W.packet={id:this.seq++,x:rnd(-2.5,2.5),y:1.5,z:zc(Math.floor(Math.random()*(this.deepest()+1)))+rnd(-5,5),life:30};this.bc({t:'pkt',p:W.packet})}}
    else{W.packet.life-=dt;if(W.packet.life<=0){W.packet=null;W.packetT=rnd(40,70);this.bc({t:'pkt',p:null})}}
    const r=v=>Math.round(v*100)/100;
    this.bc({t:'t',ps:[...this.players.values()].map(p=>[p.id,r(p.x),r(p.y),r(p.z),r(p.yaw),r(p.pitch)]),ds:W.drones.map(d=>[r(d.x),r(d.y),r(d.z)]),
      bs:W.bugs.map(b=>[b.id,r(b.x),r(b.z),b.phase==='chew'?1:0]),m:Math.floor(S.money),cb:W.combo,ct:r(W.comboT),bt:W.bays.map(B=>Math.round(B.waveT)),rk:W.bays.map(B=>Math.round(B.rk)),
      ur:W.urgent?[W.urgent.r,r(W.urgent.t)]:null,pw:[r(W.powOff),r(Math.max(0,W.powCd))]});
  }
  join(ws,name,uid){
    const used=new Set([...this.players.values()].map(q=>q.ci));let ci=0;while(used.has(ci))ci++;
    const p={id:this.nextId++,ws,uid,name:String(name||'').replace(/[<>&]/g,'').trim().slice(0,12)||'工程師',ci,x:0,y:1.65,z:8.6,yaw:0,pitch:0,hold:null,tips:(uid&&+this.bank.get(uid))||0};{const cnt=r=>[...this.players.values()].filter(q=>q.role===r).length;p.role=ROLES.slice().sort((a,z)=>cnt(a)-cnt(z))[0]}if(uid)this.bank.delete(uid);
    this.players.set(p.id,p);const W=this.W;for(const B of W.bays)B.pc=Math.max(B.pc||0,this.players.size);
    send(ws,{t:'init',id:p.id,host:!!uid&&uid===this.hostUid,players:[...this.players.values()].map(q=>({id:q.id,name:q.name,ci:q.ci,role:q.role,tips:Math.floor(q.tips||0)})),world:this.pub_(),drones:W.drones.length,packet:W.packet,addrs:lanAddrs(),pub:this.pub});
    this.bc({t:'pj',p:{id:p.id,name:p.name,ci:p.ci,role:p.role}},p);if(W.mis)send(ws,{t:'mis',k:W.mis.k,need:W.mis.need,got:W.mis.got,left:W.mis.t,reward:W.mis.reward});
    return p;
  }
  leave(p){if(p.uid&&p.tips>0&&this.bank.size<200)this.bank.set(p.uid,p.tips);this.releaseHold(p);this.players.delete(p.id);this.bc({t:'pl',id:p.id});if(this.W.pv&&this.players.size&&[...this.players.keys()].every(k=>this.W.pv.v[k]))this.endVote()}
  onMsg(p,m){
    const W=this.W,S=this.S;
    if(('b' in m&&!Number.isInteger(m.b))||('text' in m&&typeof m.text!=='string')||('c' in m&&!Number.isInteger(m.c))||('r' in m&&m.r!==null&&!Number.isInteger(m.r)))return;
    const cable=()=>{const c=W.cables[m.c];return c&&!c.done&&(m.e===0||m.e===1)?c:null};
    switch(m.t){
      case 'm':{const a=m.p;if(Array.isArray(a)&&a.length===5&&a.every(Number.isFinite)){const cl=(v,lo,hi)=>Math.min(hi,Math.max(lo,v));p.x=cl(a[0],-6,6);p.y=cl(a[1],0,5);p.z=cl(a[2],-80,12);p.yaw=cl(a[3],-1e4,1e4);p.pitch=cl(a[4],-2,2)}break}
      case 'grab':{
        const c=cable();if(!c)break;
        const h=c.held[m.e];if(typeof h==='number')break;
        if(c.type==='live'&&W.powOff<=0&&!this.is(p,'fix')){this.bc({t:'zap',id:p.id});break}
        if(typeof h==='string'){const d=W.drones[+h.slice(1)];if(d){c.held[m.e]=null;d.c=null;d.phase='idle';d.t=1.5}}
        for(const d of W.drones)if(d.c===c.id)this.dropDrone(d);
        this.releaseHold(p);
        if(c.plug[m.e])this.unplug(c,m.e,p.id);
        c.thrown=null;c.lift=true;c.held[m.e]=p.id;p.hold={c:c.id,e:m.e};W.bays[bayOf(c.id)].started=true;this.bc({t:'grab',c:c.id,e:m.e,by:p.id});break}
      case 'rel':this.releaseHold(p,m.nodes,m.thrown===true);break;
      case 'snap':{const c=W.cables[m.c];if(c&&!c.done&&Array.isArray(m.nodes)&&m.nodes.length===c.nodes.length&&m.nodes.every(v=>Number.isFinite(v)&&Math.abs(v)<12000)){c.nodes=m.nodes;this.bc({t:'snap',c:c.id,nodes:m.nodes},p)}break}
      case 'plug':{const c=cable();if(!c||(m.s!=='L'&&m.s!=='R'))break;
        const th=c.thrown&&c.thrown.by===p.id&&c.thrown.e===m.e&&Date.now()<c.thrown.until&&Date.now()-c.thrown.at>250&&c.held[m.e]===null;
        if(c.held[m.e]!==p.id&&!th)break;
        if(W.locks[m.r+m.s]>Date.now())break;
        const why=this.whyInvalid(c,m.e,m.r,m.s);
        if(why){if(why==='key')this.miss(p,c,m.r,m.s,th);break}
        if(!th)p.hold=null;this.doPlug(c,m.e,m.r,m.s,p.id,th);break}
      // 拉霸機：押全隊錢包的 10%（期望值略低於 1，純粹找樂子）
      case 'slot':{if((p.slotT||0)>Date.now()||W.slotCd>0)break;const bet=Math.floor(S.money*.1);if(bet<1)break;W.slotCd=3;p.slotT=Date.now()+8000;S.money-=bet;
        const r=Math.random(),mul=r<.5?0:r<.8?2:r<.88?3:r<.89?10:-1;
        W.spin={by:p.id,bet,mul,t:1.6};this.bc({t:'spin',by:p.id,bet});break}
      // 清完一區後的結算時間內：選下一批的合約（pick）、賭一把（gamble：獎金翻倍或歸零，1.5 秒後揭曉）
      case 'pick':{const B=W.bays[m.b];if(!B||B.state!=='clear'||!B.offers||B.pick||(m.i!==0&&m.i!==1))break;B.pick=B.offers[m.i];if(!B.gp)B.stateT=Math.min(B.stateT,B.gambled||!B.lastBonus?2:4);this.bc({t:'picked',b:m.b,by:p.id,con:B.pick,left:Math.max(0,B.stateT)});break}
      // 轉生：通關後重新開張，全部歸零，但之後所有收益永久 +50%，各區規則也會錯開
      case 'prestige':{if(!S.won||!p.uid||p.uid!==this.hostUid)break;S.pres++;S.won=false;S.money=0;S.up={};S.perks=[];W.offer=null;S.bays=S.bays.map((_,b)=>({open:b===0,lvl:1}));
        W.pv=null;W.lvReq=null;W.mis=null;W.lastDone=null;W.rows.fill(null);W.cables.fill(null);W.drones=[];W.bugs=[];W.urgent=null;W.hot=null;W.combo=0;W.packet=null;
        for(const q of this.players.values())q.hold=null;for(const B of W.bays){B.state='idle';B.offers=null;B.pick=null;B.mod='none';B.gp=null}W.spin=null;
        this.buildBay(0);this.bc({t:'world',world:this.pub_(),reset:true,by:p.id});this.pushSave();break}
      case 'gamble':{const B=W.bays[m.b];if(!B||B.state!=='clear'||B.gambled||!B.lastBonus||(B.re&&B.re!==p.id))break;B.gambled=true;const dur=[...this.players.values()].some(q=>q!==p&&(q.tips||0)>=2)?4:1.5;B.gp={by:p.id,t:dur,backs:{},call:m.call===-1?-1:1};
        this.bc({t:'gspin',b:m.b,by:p.id,nm:p.name,call:B.gp.call,dur,v:Math.min(B.lastBonus,Math.floor(S.money))});break}
      // 跟注／唱衰：隊友拿自己一半的小費押這把賭局的輸贏
      case 'back':{const B=W.bays[m.b];if(!B||!B.gp||B.gp.by===p.id||B.gp.backs[p.id]||(m.side!==1&&m.side!==-1))break;const stake=Math.floor((p.tips||0)*.5);if(!(stake>=1))break;
        B.gp.backs[p.id]={side:m.side,stake};this.bc({t:'backed',b:m.b,id:p.id,side:m.side,v:stake});break}
      // 用拋出的插頭砸中隊友：他手上的線會掉
      case 'bonk':{const q=this.players.get(m.id),now=Date.now();if(!q||q===p||(p.bonkT||0)>now||now-(p.throwT||0)>3000||(()=>{const dx=q.x-p.x,dz=q.z-p.z,d=Math.hypot(dx,dz),y=p.throwYaw||0;return d>1.5&&(-Math.sin(y)*dx-Math.cos(y)*dz)/d<.5})()||Math.hypot(p.x-q.x,p.z-q.z)>9)break;p.bonkT=now+1500;p.throwT=0;const top=this.players.size>2&&(q.tips||0)>=1&&[...this.players.values()].every(o=>o===q||(o.tips||0)<(q.tips||0)),rate=top?.2:.1;const kq=q.uid?'u'+q.uid:'#'+q.id,kp=p.uid?'u'+p.uid:'#'+p.id,rb=p.rob&&p.rob[kq],rev=!!rb&&rb.t>now,shield=!rev&&!top&&(q.bonkedT||0)>now;if(!shield)this.releaseHold(q);const stole=shield?0:Math.min(Math.floor(q.tips||0),rev?Math.max(2*(rb.a||0),Math.ceil((q.tips||0)*rate)):Math.ceil((q.tips||0)*rate));if(rb)delete p.rob[kq];if(stole>0){this.tip(q,-stole);this.tip(p,stole);q.bonkedT=now+8000;if(!rev){(q.rob||(q.rob=Object.create(null)))[kp]={t:now+12000,a:stole}}}this.bc({t:'bonk',id:q.id,by:p.id,drop:!shield,bounty:top&&stole>0&&!rev,stole,rev:rev&&stole>0,shield:shield&&(q.tips||0)>=1});break}
      case 'bin':{const c=cable();if(!c||c.held[m.e]!==p.id)break;
        if(c.type!=='dud'){this.miss(p,c,null,null);break}
        const b=bayOf(c.id),v=this.value(b)*TYPE_PAY.dud*this.payMult(b)*(this.is(p,'scan')?2:1);p.hold=null;c.held=[null,null];c.done=true;this.earn(v);this.tip(p,v*.1);S.stats.duds++;
        this.bc({t:'binned',c:c.id,by:p.id,v});break}
      case 'role':{const now=Date.now();if(!ROLES.includes(m.role)||p.role===m.role||(p.roleT||0)>now)break;p.role=m.role;p.roleT=now+10000;this.bc({t:'role',id:p.id,r:m.role});break}
      case 'knot':{const c=W.cables[m.c];if(c&&!c.done&&c.knot>0){c.knot=this.is(p,'fix')?0:c.knot-1;this.bc({t:'knot',c:c.id,k:c.knot,by:p.id})}break}
      case 'reveal':{const c=W.cables[m.c];if(c&&!c.rev){c.rev=true;this.bc({t:'reveal',c:c.id})}break}
      case 'buy':{if(typeof m.id!=='string'||!Object.prototype.hasOwnProperty.call(UPS,m.id))break;const l=this.lv(m.id),k=this.cost(m.id);if(l>=UPS[m.id][2]||S.money<k)break;if(m.id==='dspeed'&&!W.drones.length)break;
        S.money-=k;S.up[m.id]=l+1;this.syncDrones();this.bc({t:'up',id:m.id,lv:l+1,by:p.id,money:S.money,drones:W.drones.length});this.pushSave();break}
      case 'lvlup':{const b=m.b;if(!Number.isInteger(b)||b<0||b>=BAYS||!S.bays[b].open||S.bays[b].lvl>=4||W.bays[b].state!=='play')break;const k=this.lvCost(b);if(S.money<k)break;
        if(this.players.size>1&&W.bays[b].started){const now=Date.now(),r=W.lvReq,live=r&&r.b===b&&r.t>now&&this.players.has(r.by);if(!(live&&r.by!==p.id)){if(!live&&!((p.lvAskT||0)>now)){p.lvAskT=now+3000;W.lvReq={b,by:p.id,t:now+8000};this.bc({t:'lvask',b,by:p.id,k})}break}}W.lvReq=null;
        S.money-=k;S.bays[b].lvl++;this.buildBay(b);this.bc({t:'lvlup',b,by:p.id,money:S.money,lvl:S.bays[b].lvl});this.bc(this.bayMsg(b));
        if(!S.won&&S.bays.every(x=>x.open&&x.lvl>=4)){S.won=true;this.bc({t:'win',stats:S.stats,total:S.total})}this.bc({t:'vals',vals:this.vals()});this.pushSave();break}
      case 'perk':{const id=typeof m.id==='string'&&W.offer&&W.offer.includes(m.id)&&!S.perks.includes(m.id)?m.id:null;if(!id)break;
        if(this.players.size<=1){this.takePerk(id,p.id);break}
        if(!W.pv)W.pv={t:8,v:Object.create(null)};W.pv.v[p.id]=id;this.bc({t:'pvote',left:W.pv.t,v:Object.keys(W.pv.v).map(k=>[+k,W.pv.v[k]])});
        if([...this.players.keys()].every(k=>W.pv.v[k]))this.endVote();break}
      case 'gate':{const b=m.b;if(!Number.isInteger(b)||b<1||b>=BAYS||S.bays[b].open||!S.bays[b-1].open||S.money<BAY_COST[b])break;
        S.money-=BAY_COST[b];S.bays[b].open=true;this.buildBay(b);this.rollOffer();this.bc({t:'gate',b,by:p.id,money:S.money,offer:W.offer});this.bc(this.bayMsg(b));this.bc({t:'vals',vals:this.vals()});this.pushSave();break}
      case 'chat':{const text=String(m.text||'').replace(/[<>&]/g,'').slice(0,80);if(!text)break;
        if(text.startsWith('/kick ')){if(!p.uid||p.uid!==this.hostUid)break;const nm=text.slice(6).trim(),q=[...this.players.values()].find(x=>x!==p&&x.name===nm);
          if(q){if(q.uid&&q.uid!==this.hostUid)this.ban.add(q.uid);this.bc({t:'kicked',id:q.id,by:p.id});try{q.ws.close()}catch(e){}}break}
        this.bc({t:'chat',id:p.id,text});break}
      case 'ping':{if([m.x,m.y,m.z].every(Number.isFinite))this.bc({t:'ping',id:p.id,x:m.x,y:m.y,z:m.z});break}
      case 'pkt':{if(W.packet&&W.packet.id===m.id&&Math.hypot(p.x-W.packet.x,p.z-W.packet.z)<4.5){const b=this.deepest(),v=this.value(b)*5*this.payMult(b);this.earn(v);this.tip(p,v*.1);W.packet=null;W.packetT=rnd(40,70);this.bc({t:'pkt',p:null,by:p.id,v})}break}
      case 'breaker':{if(W.powCd>0)break;W.powOff=10;W.powCd=W.bays.some(B=>B.mod==='surge')?16:24;this.bc({t:'power',off:W.powOff,cd:W.powCd,by:p.id});break}
      case 'bug':{const i=W.bugs.findIndex(b=>b.id===m.id);if(i<0)break;const b=W.bugs[i];if(Math.hypot(p.x-b.x,p.z-b.z)>4.5)break;W.bugs.splice(i,1);
        const d=this.deepest(),v=this.value(d)*2*(W.bays.some(B=>B.mod==='infest')?2:1)*this.payMult(d)*(this.is(p,'fix')?2:1);this.earn(v);this.tip(p,v*.1);S.stats.bugs++;this.bc({t:'bugdead',id:b.id,by:p.id,v,x:b.x,z:b.z});break}
    }
  }
}

/* ---------- 主迴圈 ---------- */
const TICK=1/15;
let lastTick=Date.now();
setInterval(()=>{const now=Date.now(),dt=Math.min(.5,(now-lastTick)/1000);lastTick=now;for(const [code,room] of rooms){try{room.tick(dt)}catch(e){console.error('tick error',code,e&&e.message)}if(room.emptyT>90)rooms.delete(code)}},TICK*1000);

/* ---------- 連線 ---------- */
const wss=new WebSocketServer({server,maxPayload:64*1024});
wss.on('connection',(ws,req)=>{
  const ip=((req&&req.headers['x-forwarded-for'])||'').split(',')[0].trim()||(req&&req.socket.remoteAddress)||'';
  let p=null,room=null;ws.alive=true;ws.on('pong',()=>ws.alive=true);
  ws.on('message',raw=>{
    let m;try{m=JSON.parse(raw)}catch(e){return}
    if(!m||typeof m!=='object')return;
    try{
    const str=v=>typeof v==='string'?v:'';
    if(!p){
      const uid=str(m.uid).slice(0,40);
      if(m.t==='create'||m.t==='quick'){
        if(m.t==='quick')room=[...rooms.values()].filter(r=>r.pub&&r.players.size>0&&r.players.size<MAXP&&!(uid&&r.ban.has(uid))).sort((a,b)=>b.players.size-a.players.size)[0]||null;
        if(!room){let mine=0;for(const r of rooms.values())if(r.ip===ip&&r.players.size)mine++;
          if(rooms.size>=MAXROOMS||mine>=20)return send(ws,{t:'err',msg:'伺服器房間已滿，請稍後再試。'});
          room=new Room(newCode(),m.save,m.t==='quick'||m.pub,uid);room.ip=ip;rooms.set(room.code,room)}
      }else if(m.t==='join'){
        room=rooms.get(str(m.code).toUpperCase().trim());
        if(!room)return send(ws,{t:'err',msg:'找不到這個房間代碼，請確認有沒有打錯。'});
        if(uid&&room.ban.has(uid)){room=null;return send(ws,{t:'err',msg:'你已經被房主請出這個房間。'})}
        if(room.players.size>=MAXP){room=null;return send(ws,{t:'err',msg:'這個房間已經滿了（最多 6 人）。'})}
      }else return;
      p=room.join(ws,str(m.name),uid);return;
    }
    room.onMsg(p,m);
    }catch(e){console.error('message error',e&&e.message)}
  });
  ws.on('close',()=>{if(p&&room){room.leave(p);if(!room.players.size&&Date.now()-room.born<20000)rooms.delete(room.code)}});
  ws.on('error',()=>{});
});
setInterval(()=>{for(const ws of wss.clients){if(!ws.alive){ws.terminate();continue}ws.alive=false;try{ws.ping()}catch(e){}}},20000);
function lanAddrs(){const out=[];for(const list of Object.values(os.networkInterfaces()))for(const a of list||[])if(a.family==='IPv4'&&!a.internal)out.push(`http://${a.address}:${PORT}`);return out}

server.listen(PORT,'0.0.0.0',()=>{
  console.log('理線達人 3D 伺服器已啟動');
  console.log('  本機：    http://localhost:'+PORT);
  for(const a of lanAddrs())console.log('  區域網路：'+a);
});
