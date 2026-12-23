// 理線達人 3D — 第一人稱多人客戶端
import * as THREE from 'three';
import {EffectComposer} from 'three/addons/postprocessing/EffectComposer.js';
import {RenderPass} from 'three/addons/postprocessing/RenderPass.js';
import {UnrealBloomPass} from 'three/addons/postprocessing/UnrealBloomPass.js';
import {OutputPass} from 'three/addons/postprocessing/OutputPass.js';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {HostLink,JoinLink} from './p2p.js';

const PORT_X=3.7,PORT_Y=1.25,ROW_DZ=0.8,SEG=0.3,EYE=1.65,TRAY_Y=2.78;
// 大型機房：沿著 -z 方向排開的 6 個區域，用錢逐區解鎖
const BAYS=6,CAP=18,BAY_LEN=14,BAY_COST=[0,1000,6000,50000,180000,750000];
const BN=['A','B','C','D','E','F'],ACC=['#4cc9f0','#ffd166','#7ae582','#c77dff','#ff9f43','#f78fb3'];
const zc=b=>-b*BAY_LEN,bayOf=i=>Math.floor(i/CAP);
const bayAt=z=>Math.max(0,Math.min(BAYS-1,Math.round(-z/BAY_LEN)));
const inRack=(z,h)=>Math.abs(z-zc(bayAt(z)))<h;
const LAYOUT={std:'標準機房',tier:'雙層插孔',cross:'交叉配線',twin:'雙線堆'};
const MODS={none:'',blackout:'停電（收益 x1.5）',rush:'趕工（時限更緊，收益 x1.5）',infest:'蟲害（收益 x1.3）',surge:'電湧（帶電線變多，收益 x1.3）'};
const THEMES=[[0x060a13,0xd6e8ff],[0x0d0812,0xffd9c2],[0x07110d,0xd2ffe6],[0x0a0a14,0xdcd2ff],[0x120c06,0xffe9c2],[0x06100f,0xc8f4ff]];
const COLORS=['#ff5d6c','#4cc9f0','#ffd166','#7ae582','#c77dff','#ff9f43','#f78fb3','#e8eef7'];
const CNAME=['紅','藍','黃','綠','紫','橘','粉','白'];
const PCOL=['#4cc9f0','#ff9f43','#7ae582','#f78fb3','#c77dff','#ffd166','#ff5d6c','#e8eef7'];
const CITIES=['台北','首爾','奈洛比','利馬','雷克雅維克','孟買','雪梨','里斯本','多倫多','開普敦','曼谷','赫爾辛基'];
const UPS=[
 {id:'value',name:'線材估價',desc:'每條線收益 +25%',base:60,g:3,max:30},
 {id:'speed',name:'動力靴',desc:'移動速度 +8%',base:50,g:1.7,max:8},
 {id:'snap',name:'延伸手套',desc:'伸手插線的距離更遠、瞄準更寬鬆',base:50,g:1.7,max:6},
 {id:'ctime',name:'連擊延時',desc:'連擊維持時間 +1 秒',base:80,g:1.8,max:8},
 {id:'ccap',name:'連擊上限',desc:'連擊倍率的上限 +0.5（基本最高 x2），每一下連擊加的倍率也變多（+0.015）',base:150,g:2,max:6},
 {id:'ins',name:'保險絲',desc:'每批線堆的前幾次插錯不罰錢、不斷連擊、也不算失誤（每級多擋 1 次，零失誤獎金照拿）',base:150,g:2,max:3},
 {id:'drone',name:'整線無人機',desc:'多一台無人機：幫忙解繩結、把插好一端的線接上另一端；牠幫你接完的線照樣吃連擊倍率、也累積連擊',base:300,g:2.6,max:4},
 {id:'dspeed',name:'無人機引擎',desc:'無人機速度 +30%',base:200,g:2,max:5},
 {id:'scan',name:'掃描器電池',desc:'掃描冷卻 -15%',base:120,g:1.8,max:5},
 {id:'bonus',name:'驗收獎金',desc:'清完一區的完成獎金 +60%',base:300,g:2,max:10},
];
const PERKS={tempo:['🥁 節奏大師','連擊倍率上限 +1.5，連擊維持時間 +4 秒'],union:['🤖 無人機工會','多 2 台無人機，而且所有無人機速度 +30%'],slim:['✂ 精簡線路','每一批線堆少 2 條線，升級更快'],audit:['📋 績效獎金','清完一區的完成獎金 x1.6'],radar:['📡 大獎雷達','大獎插孔的倍率 +3（公開的最高 x11）'],clean:['✨ 完美主義','零失誤的完成獎金從 x1.5 變成 x2.5'],rush:['⚡ 急件專線','急件收益 x3 變成 x5，而且急件來得更頻繁'],cheat:['🃏 老千','猜硬幣的勝率從 50% 變成 60%（連莊每一把都算）'],hot:['🔥 熱區擴建','熱區的加成從 +25% 變成 +100%，時間加倍']};
const LV_COST=[800,3000,16000,80000,300000,1000000],lvCost=b=>Math.floor(LV_COST[b]*Math.pow(1.6,st.bays[b].lvl-1));
const has=id=>!!(st.perks&&st.perks.includes(id)),UX=()=>has('rush')?5:3,JX=()=>has('radar')?3:0;
const $=id=>document.getElementById(id);
const clamp=(v,a,b)=>v<a?a:v>b?b:v;
const fmt=n=>{if(n<1000)return Math.floor(n)+'';const u=['K','M','B','T','Qa','Qi','Sx'];let i=-1;while(n>=1000&&i<u.length-1){n/=1000;i++}return n.toFixed(n<10?2:n<100?1:0)+u[i]};
const roomName=r=>{const c=Math.floor((r-1)/CITIES.length);return CITIES[(r-1)%CITIES.length]+' 機房'+(c?' '+(c+1):'')};

/* ================= 狀態 ================= */
const st={id:0,joined:false,players:new Map(),rows:[],cables:[],routes:[],drones:[],hold:null,pend:0,scanT:0,scanCd:0,
  money:0,combo:0,comboT:0,up:{},room:1,wave:0,waves:2,heapR:2,state:'play',packet:null,pings:[],stats:{},addrs:[],mute:false,time:0,
  code:'',host:false,mod:'none',layout:'std',heaps:[[0,0,2]],par:[60,90],waveT:0,urgent:null,bugs:new Map(),pow:[0,0],stun:0,thrown:null,name:'',invite:''};
const me={x:0,z:8.6,y:0,vy:0,yaw:0,pitch:0,vx:0,vz:0};
const GNAME=['圓形','三角','方塊','菱形','星星','十字','圓環','沙漏'];
const PROTO={color:'顏色配對',addr:'讀編號',chart:'查配線表',route:'讀路由單',shift:'會換的配線表'};
const PHELP={color:'線頭標籤和插孔要同色同符號',addr:'線頭標籤的號碼＝插孔號碼（線的顏色是幌子）',chart:'回頭看入口上方的配線表：線的顏色 → 插孔符號',route:'標籤寫「37→52」：一端插左牆 37 號，另一端插右牆 52 號',shift:'配線表會定時更換（看倒數），記得回頭確認'};
const CHAOS={dark:['全館跳電！','靠頭燈摸黑接線'],slip:['地板剛打蠟！','煞不住車了'],mirror:['操作顛倒！','前後左右和滑鼠全反過來'],bonus:['加班費 x3！','20 秒內接好的線收益三倍'],bugs:['蟲群來襲！','快拍掉牠們'],shuffle:['大風吹！','所有人交換位置'],swap:['小費大風吹！','最有錢和最窮的人小費互換'],speed:['咖啡因過量！','全員暴衝']};
const tagText=t=>{const k=t[0],v=t.slice(1);return k==='c'?CNAME[+v]+'色'+GNAME[+v]:k==='t'?CNAME[+v]+'色':k==='n'?v+' 號':v.replace('>','→')};
const labText=t=>{const k=t[0],v=t.slice(1);return k==='c'?CNAME[+v]+'色'+GNAME[+v]:k==='g'?GNAME[+v]:v+' 號'};
const tagWide=t=>t[0]==='n'||t[0]==='r';
const CONN={none:['',''],dbl:['加碼','多幾排插孔（最多 4 排），收益 x1.6'],blind:['盲接','標籤要把線拉出線堆才看得到，收益 x2'],timed:['限時','超過二星時限就沒有完成獎金，收益 x1.5'],swap:['換規則','換成另一種辨識規則，收益 x1.3'],calm:['穩穩來','這一批沒有壞線和區域狀況，收益 x0.8']};
st.bays=Array.from({length:BAYS},(_,b)=>({open:false,lvl:1,layout:'std',mod:'none',par:[60,90],heaps:[[0,zc(b),2]],state:'idle',val:10,cost:BAY_COST[b],g:null}));
st.seen=new Set();st.pres=0;st.hot=-1;st.bt=[];st.rows=new Array(BAYS*CAP).fill(null);st.cables=new Array(BAYS*CAP).fill(null);
const deepest=()=>{let d=0;for(let b=0;b<BAYS;b++)if(st.bays[b].open)d=b;return d};
const lv=id=>st.up[id]||0;
const upCost=u=>Math.floor(u.base*Math.pow(u.g,lv(u.id)));
const comboCap=()=>2+.5*lv('ccap')+(has('tempo')?1.5:0);
const snapR=()=>.6+.14*lv('snap');

/* ================= 音效 ================= */
let AC=null;
function beep(f,d=.09,type='sine',v=.07,delay=0){
  if(st.mute)return;
  try{AC=AC||new (window.AudioContext||window.webkitAudioContext)();const t=AC.currentTime+delay,o=AC.createOscillator(),g=AC.createGain();
    o.type=type;o.frequency.setValueAtTime(f,t);g.gain.setValueAtTime(v,t);g.gain.exponentialRampToValueAtTime(.0001,t+d);o.connect(g).connect(AC.destination);o.start(t);o.stop(t+d+.02)}catch(e){}
}
const sfx={grab:()=>beep(300,.05,'triangle',.05),plug:()=>beep(520,.07,'square',.04),bad:()=>beep(130,.18,'sawtooth',.05),
 done:()=>{const b=440*Math.pow(1.06,Math.min(st.combo,20));beep(b,.12,'triangle',.08);beep(b*1.5,.16,'triangle',.06,.07)},
 buy:()=>{beep(660,.07,'square',.04);beep(990,.1,'square',.04,.06)},knot:()=>beep(220,.06,'square',.05),
 clear:()=>[523,659,784,1047].forEach((f,i)=>beep(f,.22,'triangle',.07,i*.09)),bonus:()=>[880,1175,1568].forEach((f,i)=>beep(f,.12,'sine',.07,i*.05)),
 scan:()=>{beep(400,.35,'sine',.05);beep(800,.35,'sine',.04,.1)},ping:()=>beep(1200,.1,'sine',.05)};

/* ================= 渲染器 ================= */
const canvas=$('c');
const renderer=new THREE.WebGLRenderer({canvas,antialias:true,powerPreference:'high-performance'});
const maxPR=()=>Math.min(devicePixelRatio,1.5);
renderer.setPixelRatio(maxPR());
renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFShadowMap;
// 陰影貼圖只在線或人有動時才重畫（shDirty），不是每一幀都畫
renderer.shadowMap.autoUpdate=false;let shDirty=true,shT=0,curBay=-1;
renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1.15;
const scene=new THREE.Scene();scene.background=new THREE.Color(0x05070d);scene.fog=new THREE.FogExp2(0x060a13,.04);
const camera=new THREE.PerspectiveCamera(75,1,.05,130);camera.rotation.order='YXZ';scene.add(camera);
const composer=new EffectComposer(renderer,new THREE.WebGLRenderTarget(4,4,{type:THREE.HalfFloatType,samples:4}));
composer.addPass(new RenderPass(scene,camera));
const bloom=new UnrealBloomPass(new THREE.Vector2(4,4),.55,.6,.82);composer.addPass(bloom);
composer.addPass(new OutputPass());
let lowfx=false;
function resize(){const w=innerWidth,h=innerHeight;renderer.setSize(w,h,false);composer.setSize(w,h);camera.aspect=w/h;camera.updateProjectionMatrix()}
addEventListener('resize',resize);resize();

/* ================= 貼圖工具 ================= */
function ctex(w,h,draw,rx=1,ry=1){const c=document.createElement('canvas');c.width=w;c.height=h;draw(c.getContext('2d'),w,h);
  const t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;t.wrapS=t.wrapT=THREE.RepeatWrapping;t.repeat.set(rx,ry);t.anisotropy=8;return t}
function drawGlyph(g,i,x,y,r,col){
  g.fillStyle=col;g.beginPath();
  if(i===0)g.arc(x,y,r,0,7);
  else if(i===1){g.moveTo(x,y-r);g.lineTo(x+r,y+r*.8);g.lineTo(x-r,y+r*.8)}
  else if(i===2)g.rect(x-r*.85,y-r*.85,r*1.7,r*1.7);
  else if(i===3){g.moveTo(x,y-r*1.15);g.lineTo(x+r,y);g.lineTo(x,y+r*1.15);g.lineTo(x-r,y)}
  else if(i===4){for(let k=0;k<10;k++){const a=-Math.PI/2+k*Math.PI/5,q=k&1?r*.48:r*1.15;g.lineTo(x+Math.cos(a)*q,y+Math.sin(a)*q)}}
  else if(i===5){const t=r*.38;g.rect(x-t,y-r,t*2,r*2);g.rect(x-r,y-t,r*2,t*2)}
  else if(i===6){g.arc(x,y,r,0,7);g.moveTo(x+r*.45,y);g.arc(x,y,r*.45,0,7,true)}
  else{g.moveTo(x-r,y-r);g.lineTo(x+r,y-r);g.lineTo(x-r,y+r);g.lineTo(x+r,y+r)}
  g.closePath();g.fill(i===6?'evenodd':'nonzero');
}
// 插孔面板貼圖 / 線頭標籤貼圖
// 插孔標示：畫進每一區共用的一張大貼圖（6x6 格），整區的標示只要畫一次
function drawLab(g,lab,x,y){const k=lab[0],v=lab.slice(1),col=k==='c'?COLORS[+v]:'#9fb4d4';
  g.fillStyle='#0a0e18';g.fillRect(x,y,128,128);g.strokeStyle=col;g.lineWidth=k==='c'?10:8;g.strokeRect(x+8,y+8,112,112);
  if(k==='c')drawGlyph(g,+v,x+64,y+64,30,col);else if(k==='g')drawGlyph(g,+v,x+64,y+64,30,'#e8eef7');
  else{g.fillStyle='#e8eef7';g.font='bold 66px system-ui';g.textAlign='center';g.textBaseline='middle';g.fillText(v,x+64,y+69)}}
const tagTex=COLORS.map((c,i)=>ctex(64,64,(g)=>{g.fillStyle=c;g.beginPath();g.arc(32,32,30,0,7);g.fill();g.strokeStyle='#070a12';g.lineWidth=4;g.stroke();drawGlyph(g,i,32,32,15,'#070a12')}));
const dustTag=ctex(64,64,(g)=>{g.fillStyle='#6b7385';g.beginPath();g.arc(32,32,30,0,7);g.fill();g.fillStyle='#070a12';g.font='bold 40px system-ui';g.textAlign='center';g.textBaseline='middle';g.fillText('?',32,35)});
const texCache=new Map();
// 標籤貼圖快取太大時，丟掉目前沒有任何線在用的
function trimTex(){if(texCache.size<=260)return;const used=new Set();for(const c of st.cables)if(c)used.add('T'+c.tagS);
  for(const[k,t]of texCache){if(texCache.size<=160)break;if(!used.has(k)&&!tagTex.includes(t)){t.dispose();texCache.delete(k)}}}
function tagTexOf(tag){let t=texCache.get('T'+tag);if(t)return t;const k=tag[0],v=tag.slice(1);
  if(k==='c')t=tagTex[+v];
  else if(k==='t')t=ctex(64,64,(g)=>{g.fillStyle=COLORS[+v];g.beginPath();g.arc(32,32,30,0,7);g.fill();g.strokeStyle='#070a12';g.lineWidth=4;g.stroke()});
  else t=ctex(154,64,(g)=>{g.fillStyle='#10151f';g.beginPath();g.roundRect(3,3,148,58,14);g.fill();g.strokeStyle='#8fa3c4';g.lineWidth=5;g.stroke();g.fillStyle='#c9d4e6';g.font='bold 40px system-ui';g.textAlign='center';g.textBaseline='middle';g.fillText(v.replace('>','→'),77,35)});
  texCache.set('T'+tag,t);trimTex();return t}
function textSprite(text,color='#fff',scale=1){
  const t=ctex(256,64,(g)=>{g.font='bold 34px system-ui,"Microsoft JhengHei"';g.textAlign='center';g.textBaseline='middle';g.lineWidth=7;g.strokeStyle='rgba(0,0,0,.85)';g.strokeText(text,128,32);g.fillStyle=color;g.fillText(text,128,32)});
  const s=new THREE.Sprite(new THREE.SpriteMaterial({map:t,transparent:true,depthWrite:false}));s.scale.set(1.3*scale,.325*scale,1);return s;
}

/* ================= 場景建模（靜態） ================= */
const M={
  floor:new THREE.MeshStandardMaterial({roughness:.55,metalness:.25,map:ctex(256,256,(g,w)=>{
    g.fillStyle='#232b3b';g.fillRect(0,0,w,w);
    for(let y=0;y<2;y++)for(let x=0;x<2;x++){const X=x*128,Y=y*128;g.fillStyle=(x+y)&1?'#262f41':'#202838';g.fillRect(X+2,Y+2,124,124);
      g.fillStyle='#161c28';for(const[a,b]of[[8,8],[120,8],[8,120],[120,120]]){g.beginPath();g.arc(X+a,Y+b,3,0,7);g.fill()}
      if(x===1&&y===0){g.fillStyle='#141a25';for(let i=0;i<7;i++)for(let j=0;j<7;j++){g.beginPath();g.arc(X+22+i*14,Y+22+j*14,3.2,0,7);g.fill()}}}
    g.strokeStyle='#0f141d';g.lineWidth=3;g.strokeRect(0,0,128,128);g.strokeRect(128,0,128,128);g.strokeRect(0,128,128,128);g.strokeRect(128,128,128,128)},10,14)}),
  wall:new THREE.MeshStandardMaterial({roughness:.8,metalness:.1,map:ctex(256,256,(g,w)=>{
    g.fillStyle='#2a3344';g.fillRect(0,0,w,w);g.fillStyle='#313b4f';g.fillRect(4,4,248,150);g.fillStyle='#262e3e';g.fillRect(4,162,248,90);
    g.fillStyle='#e0a83a';g.fillRect(0,154,256,6);g.fillStyle='#1b2230';g.fillRect(0,0,3,256);for(const[a,b]of[[14,14],[242,14],[14,142],[242,142]]){g.beginPath();g.arc(a,b,3,0,7);g.fill()}},1,1)}),
  ceil:new THREE.MeshStandardMaterial({color:0x151a25,roughness:.9}),
  rack:new THREE.MeshStandardMaterial({color:0x161b26,roughness:.45,metalness:.7}),
  trim:new THREE.MeshStandardMaterial({color:0x39455c,roughness:.4,metalness:.8}),
  dark:new THREE.MeshStandardMaterial({color:0x0b0e15,roughness:.6,metalness:.4}),
  yellow:new THREE.MeshStandardMaterial({color:0xe0a83a,roughness:.6}),
  red:new THREE.MeshStandardMaterial({color:0xb3262e,roughness:.5}),
  wood:new THREE.MeshStandardMaterial({color:0x6b5137,roughness:.85}),
  door:new THREE.MeshStandardMaterial({roughness:.5,metalness:.6,map:ctex(128,512,(g)=>{
    g.fillStyle='#10141d';g.fillRect(0,0,128,512);g.fillStyle='#1b212e';g.fillRect(6,6,116,500);
    g.fillStyle='#0a0d14';for(let y=14;y<500;y+=9)for(let x=12+((y/9)&1)*4;x<118;x+=8){g.beginPath();g.arc(x,y,2.2,0,7);g.fill()}
    g.fillStyle='#39455c';g.fillRect(104,220,10,70);g.fillStyle='#10141d';g.fillRect(6,0,116,4)})}),
};
function box(w,h,d,mat,x,y,z,parent=scene,shadow=false){const m=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),mat);m.position.set(x,y,z);m.castShadow=shadow;m.receiveShadow=true;m.userData.bx=1;parent.add(m);return m}
// 把不會動的方塊依材質合併成少數幾個模型，大幅減少繪製次數
function mergeStatic(){
  const groups=new Map();
  for(const m of[...scene.children]){if(!m.isMesh||!m.userData.bx||m.userData.dyn)continue;
    const k=m.material.uuid+(m.castShadow?'s':'');let a=groups.get(k);if(!a)groups.set(k,a={mat:m.material,sh:m.castShadow,list:[]});a.list.push(m)}
  for(const a of groups.values()){if(a.list.length<2)continue;
    const geos=a.list.map(m=>{m.updateMatrix();const g=m.geometry.clone().applyMatrix4(m.matrix);m.geometry.dispose();scene.remove(m);return g});
    const mesh=new THREE.Mesh(mergeGeometries(geos),a.mat);geos.forEach(g=>g.dispose());mesh.castShadow=a.sh;mesh.receiveShadow=true;mesh.matrixAutoUpdate=false;scene.add(mesh)}
}
const HX=5.6,HH=3.6,LZ=11,ZMIN=zc(BAYS-1)-8.4;
const bayLights=[],lightMats=[],fans=[],gates=[],breakers=[],screens=[];let spot,hemi,ledMesh=null,ledCount=0;
const breakerMat=new THREE.MeshBasicMaterial({color:0x39ff7a});
const bins=[],SLOT={x:-2.75,y:1.25,z:LZ-.85},SLOTS=[SLOT];
function buildFacility(){
  const len=LZ-ZMIN,mid=(LZ+ZMIN)/2;
  M.floor.map.repeat.set(10,Math.round(len/1.12));
  const floor=new THREE.Mesh(new THREE.PlaneGeometry(HX*2,len),M.floor);floor.rotation.x=-Math.PI/2;floor.position.z=mid;floor.receiveShadow=true;scene.add(floor);
  const ceil=new THREE.Mesh(new THREE.PlaneGeometry(HX*2,len),M.ceil);ceil.rotation.x=Math.PI/2;ceil.position.set(0,HH,mid);scene.add(ceil);
  const wallZ=M.wall.clone();wallZ.map=M.wall.map.clone();wallZ.map.repeat.set(5,1);
  const wallX=M.wall.clone();wallX.map=M.wall.map.clone();wallX.map.repeat.set(Math.round(len/2.1),1);
  for(const[z,ry]of[[LZ,Math.PI],[ZMIN,0]]){const a=new THREE.Mesh(new THREE.PlaneGeometry(HX*2,HH),wallZ);a.position.set(0,HH/2,z);a.rotation.y=ry;a.receiveShadow=true;scene.add(a)}
  for(const s of[-1,1]){
    const w=new THREE.Mesh(new THREE.PlaneGeometry(len,HH),wallX);w.position.set(s*HX,HH/2,mid);w.rotation.y=-s*Math.PI/2;w.receiveShadow=true;scene.add(w);
    box(.06,.12,len,M.trim,s*(HX-.03),.06,mid);
    const pipe=new THREE.Mesh(new THREE.CylinderGeometry(.09,.09,len,10),s>0?M.red:M.trim);pipe.rotation.x=Math.PI/2;pipe.position.set(s*2.6,HH-.18,mid);scene.add(pipe);
  }
  box(1.6,.5,len-1,M.rack,0,HH-.26,mid); // 中央風管
  const NC=BAYS*28,cabs=new THREE.InstancedMesh(G.cab,M.rack,NC),doors=new THREE.InstancedMesh(G.door,M.door,NC),caps=new THREE.InstancedMesh(G.cap,M.trim,NC),
    rungs=new THREE.InstancedMesh(new THREE.BoxGeometry(.48,.03,.04),M.trim,BAYS*84);
  const q=new THREE.Quaternion(),eu=new THREE.Euler(),one=new THREE.Vector3(1,1,1),v=new THREE.Vector3(),ledPos=[];let ci=0,ri=0;
  const stripe=ctex(128,128,(g)=>{g.fillStyle='#1a2030';g.fillRect(0,0,128,128);g.fillStyle='#232b3d';for(let y=6;y<128;y+=16)g.fillRect(0,y,128,3);
    g.save();g.beginPath();g.rect(0,96,128,26);g.clip();g.fillStyle='#e0a83a';g.fillRect(0,96,128,26);g.fillStyle='#14181f';for(let x=-40;x<160;x+=26){g.beginPath();g.moveTo(x,122);g.lineTo(x+13,122);g.lineTo(x+39,96);g.lineTo(x+26,96);g.fill()}g.restore()},6,1);
  const shutterMat=new THREE.MeshStandardMaterial({map:stripe,roughness:.5,metalness:.6}),binLid=new THREE.MeshBasicMaterial({color:0x2fbf6a}),
    slotMat=new THREE.MeshBasicMaterial({map:ctex(256,200,(g)=>{g.fillStyle='#120812';g.fillRect(0,0,256,200);g.fillStyle='#ffd166';g.font='bold 44px system-ui,"Microsoft JhengHei"';g.textAlign='center';g.fillText('拉霸機',128,56);g.font='bold 60px system-ui';g.fillText('7 7 7',128,128);g.fillStyle='#ff9f43';g.font='22px system-ui,"Microsoft JhengHei"';g.fillText('押全隊錢包 10%',128,176)})});
  for(let b=0;b<BAYS;b++){
    const Z=zc(b),acc=new THREE.Color(ACC[b]),zj=Z+7,stripM=new THREE.MeshBasicMaterial({color:acc.clone().multiplyScalar(.55)});
    for(const s of[-1,1]){
      for(let k=0;k<14;k++){const z=Z+(k-6.5)*ROW_DZ;
        tmpM.makeTranslation(s*4.3,1.1,z);cabs.setMatrixAt(ci,tmpM);cabs.setColorAt(ci,tmpC.set(0xffffff).lerp(acc,.22));
        eu.set(0,-s*Math.PI/2,0);q.setFromEuler(eu);tmpM.compose(v.set(s*3.795,1.1,z),q,one);doors.setMatrixAt(ci,tmpM);
        tmpM.makeTranslation(s*4.3,2.225,z);caps.setMatrixAt(ci,tmpM);ci++;
        for(let i=0;i<7;i++)ledPos.push([s*3.788,.25+Math.random()*1.85,z+(Math.random()-.5)*.5])}
      for(let i=0;i<42;i++){tmpM.makeTranslation(s*4.3,TRAY_Y+.1,Z-6.15+i*.3);rungs.setMatrixAt(ri++,tmpM)}
      for(const dx of[-.22,.22])box(.04,.06,12.4,M.trim,s*4.3+dx,TRAY_Y+.12,Z);
      for(let z=-6;z<=6;z+=4)box(.03,HH-TRAY_Y-.1,.03,M.trim,s*4.3,(HH+TRAY_Y+.1)/2,Z+z);
      box(.05,.012,11.2,stripM,s*3.62,.012,Z); // 區域色帶
    }
    // 燈具
    const lm=new THREE.MeshStandardMaterial({color:0x222831,emissive:new THREE.Color(THEMES[b][1]),emissiveIntensity:.2});lightMats.push(lm);
    for(const x of[-1.7,1.7])for(const z of[-3.2,3.2])box(.34,.06,2.6,lm,x,HH-.04,Z+z);
    // （區域照明改用下面的三盞共用燈）
    // 地面區域字母與吊掛狀態螢幕
    const letter=new THREE.Mesh(new THREE.PlaneGeometry(2.4,2.4),new THREE.MeshBasicMaterial({transparent:true,opacity:.55,depthWrite:false,map:ctex(128,128,(g)=>{g.strokeStyle=ACC[b];g.lineWidth=6;g.strokeRect(8,8,112,112);g.fillStyle=ACC[b];g.font='bold 92px system-ui';g.textAlign='center';g.textBaseline='middle';g.fillText(BN[b],64,70)})}));
    letter.rotation.x=-Math.PI/2;letter.position.set(0,.014,Z+6.4);scene.add(letter);
    const sc=document.createElement('canvas');sc.width=512;sc.height=160;const tex=new THREE.CanvasTexture(sc);tex.colorSpace=THREE.SRGBColorSpace;screens.push({ctx:sc.getContext('2d'),tex});
    box(2.0,.7,.08,M.dark,0,3.2,Z+5.95);const scr=new THREE.Mesh(new THREE.PlaneGeometry(1.9,.6),new THREE.MeshBasicMaterial({map:tex}));scr.position.set(0,3.2,Z+6);scene.add(scr);
    // 走道節點：斷路器、空調機
    box(.12,.7,.5,M.yellow,-HX+.07,1.35,zj+1);box(.04,.12,.4,M.dark,-HX+.14,1.62,zj+1);box(.08,.26,.06,M.red,-HX+.16,1.3,zj+1);
    box(.04,.1,.1,breakerMat,-HX+.14,1.05,zj+1);breakers.push({x:-HX+.2,y:1.35,z:zj+1});
    {const bl=textSprite('斷路器','#ffd166',.6);bl.position.set(-HX+.3,1.95,zj+1);scene.add(bl)}
    box(1,2.3,1.6,M.rack,HX-.55,1.15,zj+1.1,scene,true);box(.04,.5,1.5,M.dark,HX-1.07,.45,zj+1.1);
    const fan=new THREE.Mesh(new THREE.CylinderGeometry(.42,.42,.04,5),M.trim);fan.rotation.z=Math.PI/2;fan.position.set(HX-1.07,1.35,zj+1.1);scene.add(fan);fans.push(fan);
    const fr=new THREE.Mesh(new THREE.TorusGeometry(.46,.04,8,24),M.dark);fr.rotation.y=Math.PI/2;fr.position.set(HX-1.08,1.35,zj+1.1);scene.add(fr);
    // 回收桶（丟壞線用）
    box(.7,.85,.7,M.trim,4.55,.425,zj-.8,scene,true);box(.76,.06,.76,binLid,4.55,.86,zj-.8);bins.push({x:4.55,y:.9,z:zj-.8});
    {const bl=textSprite('♻ 壞線回收桶','#7ae582',.75);bl.position.set(4.55,1.35,zj-.8);scene.add(bl)}
    // 每一區入口都有一台拉霸機（A 區用大廳那台）
    if(b>=1){const sz=zj-.8;box(.5,1.7,.8,M.red,-4.85,.85,sz,scene,true);box(.54,.1,.84,M.yellow,-4.85,1.75,sz);
      const sm=new THREE.Mesh(new THREE.PlaneGeometry(.62,.5),slotMat);sm.position.set(-4.59,1.3,sz);sm.rotation.y=Math.PI/2;scene.add(sm);
      const sg=textSprite('🎰 拉霸機','#ffd166',.75);sg.position.set(-4.55,2.15,sz);scene.add(sg);SLOTS.push({x:-4.55,y:1.3,z:sz,b})}
    // 閘門
    if(b>=1){
      for(const s of[-1,1])box(.5,HH,.4,M.trim,s*(HX-.25),HH/2,zj);box(HX*2,.4,.4,M.trim,0,HH-.2,zj);
      box(HX*2-1,.08,.3,M.yellow,0,.04,zj);
      const sh=box(HX*2-1,HH-.4,.14,shutterMat,0,(HH-.4)/2,zj);sh.userData.dyn=1;
      const sign=textSprite(`🔒 ${BN[b]} 區　$${fmt(BAY_COST[b])}`,ACC[b],2.2);sign.position.set(0,1.9,zj+.25);scene.add(sign);
      gates[b]={sh,sign};
    }
  }
  cabs.castShadow=true;cabs.receiveShadow=true;scene.add(cabs,doors,caps,rungs);
  // 區域照明只用 3 盞燈，跟著玩家移到最近的三個區（含大廳），每個像素要算的燈從 8 盞降到 3 盞
  for(let k=0;k<3;k++){const l=new THREE.PointLight(0xffffff,0,24,1.3);l.position.set(0,3.1,0);l.bi=-9;scene.add(l);bayLights.push(l)}
  ledCount=ledPos.length;ledMesh=new THREE.InstancedMesh(G.led,new THREE.MeshBasicMaterial(),ledCount);
  ledPos.forEach((p,i)=>{tmpM.makeTranslation(p[0],p[1],p[2]);ledMesh.setMatrixAt(i,tmpM);ledMesh.setColorAt(i,tmpC.setHex(Math.random()<.5?0x0c3a1c:0x3a0c0c))});scene.add(ledMesh);
  scene.add(hemi=new THREE.HemisphereLight(0x8aa4d0,0x1a2030,1.5));
  spot=new THREE.SpotLight(0xcfe0ff,40,11,.72,.55,1.3);spot.position.set(0,3.5,0);spot.target.position.set(0,0,0);spot.castShadow=true;spot.shadow.mapSize.set(1024,1024);spot.shadow.bias=-.0015;scene.add(spot,spot.target);
  // 拉霸機
  {const sg=textSprite('🎰 拉霸機','#ffd166',.9);sg.position.set(SLOT.x,2.25,LZ-.5);scene.add(sg)}
  box(.8,1.8,.55,M.red,SLOT.x,.9,LZ-.4,scene,true);box(.84,.12,.6,M.yellow,SLOT.x,1.86,LZ-.4);box(.1,.1,.2,M.yellow,SLOT.x+.45,1.02,LZ-.6);box(.07,.62,.07,M.yellow,SLOT.x+.5,1.3,LZ-.66);
  {const kn=new THREE.Mesh(new THREE.SphereGeometry(.11,14,10),new THREE.MeshStandardMaterial({color:0xff3b3b,emissive:0xff2020,emissiveIntensity:.7,roughness:.3}));kn.position.set(SLOT.x+.5,1.66,LZ-.66);scene.add(kn);st.slotKnob=kn;
    const sm=new THREE.Mesh(new THREE.PlaneGeometry(.62,.5),new THREE.MeshBasicMaterial({map:ctex(256,200,(g)=>{g.fillStyle='#120812';g.fillRect(0,0,256,200);g.fillStyle='#ffd166';g.font='bold 44px system-ui,"Microsoft JhengHei"';g.textAlign='center';g.fillText('拉霸機',128,56);g.font='bold 60px system-ui';g.fillText('7 7 7',128,128);g.fillStyle='#ff9f43';g.font='22px system-ui,"Microsoft JhengHei"';g.fillText('押全隊錢包 10%',128,176)})}));
    sm.position.set(SLOT.x,1.3,LZ-.685);sm.rotation.y=Math.PI;scene.add(sm)}
  // 入口大廳：大門、工作台、木箱、線軸
  box(2.3,2.6,.12,M.trim,0,1.3,LZ-.05);box(1.02,2.4,.06,M.rack,-.53,1.2,LZ-.12);box(1.02,2.4,.06,M.rack,.53,1.2,LZ-.12);
  const exit=new THREE.Mesh(new THREE.PlaneGeometry(.7,.24),new THREE.MeshBasicMaterial({map:ctex(128,44,(g)=>{g.fillStyle='#0a7a3c';g.fillRect(0,0,128,44);g.fillStyle='#d9ffe9';g.font='bold 28px system-ui';g.textAlign='center';g.textBaseline='middle';g.fillText('EXIT 出口',64,24)})}));
  exit.position.set(0,2.85,LZ-.13);exit.rotation.y=Math.PI;scene.add(exit);
  box(1.8,.06,.8,M.wood,3.4,.9,LZ-.7,scene,true);for(const[a,c]of[[-.8,-.3],[.8,-.3],[-.8,.3],[.8,.3]])box(.06,.9,.06,M.trim,3.4+a,.45,LZ-.7+c);
  box(.7,.45,.05,M.dark,3.4,1.35,LZ-.45);
  const mon=new THREE.Mesh(new THREE.PlaneGeometry(.62,.38),new THREE.MeshBasicMaterial({map:ctex(128,80,(g)=>{g.fillStyle='#071421';g.fillRect(0,0,128,80);g.fillStyle='#39d98a';g.font='9px monospace';['> net status','core-sw   DOWN','edge-01   DOWN','uplink    ....','> retry in 5s_'].forEach((s,i)=>g.fillText(s,6,14+i*14))})}));
  mon.position.set(3.4,1.35,LZ-.48);mon.rotation.y=Math.PI;scene.add(mon);
  box(.8,.8,.8,M.wood,-4.5,.4,LZ-1.1,scene,true);box(.6,.6,.6,M.wood,-4.45,1.1,LZ-1.05,scene,true).rotation.y=.4;box(.7,.7,.7,M.wood,-3.6,.35,LZ-.8,scene,true).rotation.y=-.3;
  for(const[x,z,c]of[[-4.6,LZ-2.3,0x4cc9f0],[1.6,LZ-.6,0xff9f43],[-2.6,ZMIN+1,0x7ae582],[2,ZMIN+.8,0xc77dff]]){
    const g=new THREE.Group();g.position.set(x,.38,z);g.rotation.x=Math.PI/2;scene.add(g);
    const sp=new THREE.Mesh(new THREE.CylinderGeometry(.24,.24,.3,20),new THREE.MeshStandardMaterial({color:c,roughness:.6}));sp.castShadow=true;g.add(sp);
    for(const y of[-.17,.17]){const d=new THREE.Mesh(new THREE.CylinderGeometry(.38,.38,.04,24),M.wood);d.position.y=y;d.castShadow=true;g.add(d)}}
  for(const[x,z]of[[1.5,LZ-.9],[-2,LZ-.7]]){const cone=new THREE.Mesh(new THREE.ConeGeometry(.16,.5,12),new THREE.MeshStandardMaterial({color:0xff6a1a,roughness:.6}));cone.position.set(x,.27,z);cone.castShadow=true;scene.add(cone);box(.36,.03,.36,M.dark,x,.015,z)}
  mergeStatic();
}
function bayCount(b){const B=st.bays[b];if(B.cnt)return B.cnt;let n=0,d=0;for(let i=b*CAP;i<b*CAP+CAP;i++){const r=st.rows[i];if(r){n++;if(r.done)d++}}return B.cnt=[n,d]}
function drawBay(b){
  const sc=screens[b];if(!sc)return;const g=sc.ctx,B=st.bays[b],[n,d]=bayCount(b);
  g.fillStyle='#06111d';g.fillRect(0,0,512,160);g.strokeStyle=ACC[b];g.lineWidth=4;g.strokeRect(4,4,504,152);
  g.fillStyle=ACC[b];g.font='bold 56px system-ui,"Microsoft JhengHei"';g.textAlign='left';g.textBaseline='alphabetic';g.fillText(BN[b]+' 區',20,70);
  g.fillStyle='#cfe0f5';g.font='24px system-ui,"Microsoft JhengHei"';
  if(!B.open)g.fillText('未解鎖　$'+fmt(BAY_COST[b]),200,62);
  else{g.fillText(`${LAYOUT[B.layout]}　等級 ${B.lvl}`,200,44);g.fillText(B.state==='clear'?'等待下一批線堆…':`已接好 ${d} / ${n}`+(MODS[B.mod]?'　'+MODS[B.mod].split('（')[0]:''),200,78);
    g.fillStyle='#0d2233';g.fillRect(20,104,472,30);g.fillStyle=n&&d>=n?'#7ae582':ACC[b];g.fillRect(20,104,472*(n?d/n:0),30)}
  sc.tex.needsUpdate=true;
}

/* ================= 動態物件（機櫃、插孔、線） ================= */
const G={cab:new THREE.BoxGeometry(1,2.2,.76),door:new THREE.PlaneGeometry(.72,2.12),cap:new THREE.BoxGeometry(1.02,.05,.78),plate:new THREE.PlaneGeometry(.26,.26),
  frame:new THREE.BoxGeometry(.05,.34,.34),led:new THREE.BoxGeometry(.012,.028,.028),
  plug:new THREE.BoxGeometry(.085,.07,.2),tip:new THREE.BoxGeometry(.05,.035,.07),knot:new THREE.SphereGeometry(.1,14,10),beam:new THREE.CylinderGeometry(.05,.05,1.6,8,1,true),
  pulse:new THREE.SphereGeometry(.06,8,6)};
const tipMat=new THREE.MeshStandardMaterial({color:0xcfd6e4,metalness:.9,roughness:.3});
const GSET=new Set(Object.values(G)),MSET=new Set([...Object.values(M),tipMat]);
const tmpC=new THREE.Color(),tmpM=new THREE.Matrix4();
const portPos=(r,s,out=new THREE.Vector3())=>{const p=st.rows[r]['p'+s];return out.set(p[0],p[1],p[2])};
// 一區的插孔：外框用一個實例化模型、標示用一張合併的面片，各只要一次繪製（原本每個插孔各兩次）
const QV=[[-1,-1],[1,-1],[-1,1],[1,1]],_pc=new THREE.Color();
function plateQuad(B,j,sc){const a=B.plGeo.attributes.position,c=B.plC[j],h=.13*sc;let o=j*4;for(const q of QV)a.setXYZ(o++,c[0],c[1]+q[1]*h,c[2]+q[0]*h*c[3]);a.needsUpdate=true}
function drawPlates(b){const B=st.bays[b];if(!B.plGeo)return;const g=B.plCv.getContext('2d');
  for(let i=0;i<CAP;i++){const row=st.rows[b*CAP+i];if(!row)continue;for(let k=0;k<2;k++){const j=i*2+k;drawLab(g,row[k?'labR':'labL'],(j%6)*128,Math.floor(j/6)*128)}}
  B.plTex.needsUpdate=true}
// 插孔外框的亮度與顏色（短路時變紅）；值沒變就不動
function portGlow(m,I,lk){if(m.I===I&&m.lk===lk)return;m.I=I;m.lk=lk;const F=st.bays[m.b].frames;if(!F)return;
  if(lk)_pc.setRGB(1,.02,.02);else _pc.copy(m.col);F.setColorAt(m.j,_pc.multiplyScalar(I*.95+.04));F.instanceColor.needsUpdate=true}
function buildPorts(b){
  const B=st.bays[b],BG=B.g,N=CAP*2;B.frames=null;B.plGeo=null;
  let any=false;for(let i=b*CAP;i<b*CAP+CAP;i++)if(st.rows[i])any=true;if(!any)return;
  if(!B.plCv){B.plCv=document.createElement('canvas');B.plCv.width=B.plCv.height=768}
  B.plTex=new THREE.CanvasTexture(B.plCv);B.plTex.colorSpace=THREE.SRGBColorSpace;B.plTex.anisotropy=8;
  const uv=new Float32Array(N*8),ix=[];B.plC=[];
  B.plGeo=new THREE.BufferGeometry();B.plGeo.setAttribute('position',new THREE.BufferAttribute(new Float32Array(N*12),3));
  B.frames=new THREE.InstancedMesh(G.frame,new THREE.MeshBasicMaterial(),N);
  for(let i=0;i<CAP;i++){const row=st.rows[b*CAP+i];
    for(let k=0;k<2;k++){const j=i*2+k,s=k?1:-1,side=k?'R':'L',cx=j%6,cy=Math.floor(j/6);
      uv.set([cx/6,1-(cy+1)/6,(cx+1)/6,1-(cy+1)/6,cx/6,1-cy/6,(cx+1)/6,1-cy/6],j*8);ix.push(j*4,j*4+1,j*4+2,j*4+2,j*4+1,j*4+3);
      if(!row){B.plC[j]=[0,1,zc(b),0];plateQuad(B,j,0);tmpM.makeScale(0,0,0).setPosition(0,1,zc(b));B.frames.setMatrixAt(j,tmpM);B.frames.setColorAt(j,_pc.setRGB(0,0,0));continue}
      const pp=row['p'+side],z=pp[2],PY=pp[1],col=new THREE.Color(row.color>=0?COLORS[row.color]:'#7f93b5');
      tmpM.makeTranslation(s*3.775,PY,z);B.frames.setMatrixAt(j,tmpM);B.plC[j]=[s*3.745,PY,z,s];plateQuad(B,j,1);
      const beam=new THREE.Mesh(G.beam,new THREE.MeshBasicMaterial({color:col,transparent:true,opacity:.0,blending:THREE.AdditiveBlending,depthWrite:false,side:THREE.DoubleSide}));
      beam.position.set(s*3.6,PY+1,z);beam.visible=false;BG.add(beam);
      const m=row['m'+side]={j,b,col,beam,lockT:0,I:-1,lk:false,hot:false};portGlow(m,.35,false);
    }}
  B.plGeo.setAttribute('uv',new THREE.BufferAttribute(uv,2));B.plGeo.setIndex(ix);
  BG.add(B.frames,new THREE.Mesh(B.plGeo,new THREE.MeshBasicMaterial({map:B.plTex})));drawPlates(b);
}
buildFacility();
const RS=6,RAD=.032;
function mkCable(sc,idx){
  const BG=st.bays[bayOf(sc.id)].g;
  const n=sc.nodes.length/3,p=new Float32Array(n*3);for(let i=0;i<n*3;i++)p[i]=sc.nodes[i]/100;
  const c={id:sc.id,color:sc.color,key:sc.key,tagS:sc.tag,type:sc.type,knot:sc.knot,rev:sc.rev,plug:sc.plug,held:sc.held,row:sc.row,done:sc.done,lift:!!sc.lift,n,p,pp:p.slice(),target:null,blendN:0,awake:1.5,rank:idx,knotIdx:Math.floor(n/2),blk:sc.blk||[],heap:sc.heap||0,bay:bayOf(sc.id),rad:sc.type==='heavy'?.058:RAD,blocked:false,flash:false,tagOn:[true,true],tagUp:(idx%3)*.09};
  const cast=c.bay===curBay;
  const geo=new THREE.BufferGeometry();geo.setAttribute('position',new THREE.BufferAttribute(new Float32Array(n*RS*3),3));geo.setAttribute('normal',new THREE.BufferAttribute(new Float32Array(n*RS*3),3));
  const ix=[];for(let i=0;i<n-1;i++)for(let k=0;k<RS;k++){const a=i*RS+k,b=i*RS+(k+1)%RS;ix.push(a,a+RS,b,b,a+RS,b+RS)}geo.setIndex(ix);
  // 線不會離開自己的區，給一個固定的包圍球，背對時就不用畫
  geo.boundingSphere=new THREE.Sphere(new THREE.Vector3(0,1.5,zc(c.bay)),11.5);
  c.mat=new THREE.MeshStandardMaterial({roughness:.45,metalness:.1,side:THREE.DoubleSide});
  c.mesh=new THREE.Mesh(geo,c.mat);c.mesh.castShadow=cast;c.mesh.receiveShadow=true;c.mesh.matrixAutoUpdate=false;BG.add(c.mesh);
  c.plugM=[];c.tag=[];
  for(let e=0;e<2;e++){
    const g=new THREE.Mesh(G.plug,c.mat);g.castShadow=cast;BG.add(g);c.plugM.push(g);
    const sp=new THREE.Sprite(new THREE.SpriteMaterial({transparent:true,depthWrite:false}));sp.scale.set(.17,.17,1);sp.material.color.setHex(0xdcdcdc);BG.add(sp);c.tag.push(sp);
  }
  c.knotM=new THREE.Mesh(G.knot,c.mat);c.knotM.castShadow=cast;BG.add(c.knotM);
  styleCable(c);c.mesh.visible=!c.done;
  return c;
}
function styleCable(c){
  const col=new THREE.Color(c.rev?COLORS[c.color]:'#6b7385');
  if(c.type==='gold'){c.mat.color.copy(col).lerp(new THREE.Color('#ffd76a'),.1);c.mat.emissive.set('#b07a10');c.mat.emissiveIntensity=.2;c.mat.metalness=.7;c.mat.roughness=.3}
  else if(c.type==='heavy'){c.mat.color.copy(col).multiplyScalar(.6);c.mat.emissive.copy(col);c.mat.emissiveIntensity=.05;c.mat.roughness=.8}
  else{c.mat.color.copy(col);c.mat.emissive.copy(col);c.mat.emissiveIntensity=c.rev?.12:0}
  for(const t of c.tag){t.material.map=c.rev?tagTexOf(c.tagS):dustTag;t.material.needsUpdate=true}
}
function rerank(b){const r=[0,0,0];for(let i=b*CAP;i<b*CAP+CAP;i++){const c=st.cables[i];if(!c||c.done)continue;if(c.rank!==r[c.heap]){c.rank=r[c.heap];c.awake=Math.max(c.awake,2)}r[c.heap]++}}
// 纏繞：被還躺在線堆上的線壓住時，拉不出線堆
const blocking=b=>b&&!b.done&&!b.lift&&!b.plug[0]&&!b.plug[1]&&b.held[0]===null&&b.held[1]===null;
function isBlocked(c){if(c.plug[0]||c.plug[1])return false;for(const j of c.blk)if(blocking(st.cables[j]))return true;return false}
function floorH(c,x,z){const H=st.bays[c.bay].heaps[c.heap]||st.bays[c.bay].heaps[0];let g=clamp(1-Math.hypot(x-H[0],z-H[1])/(H[2]+.7),0,1);g=g*g*(3-2*g);return .036+c.rank*.04*g+(c.id%5)*.004}

const _t=new THREE.Vector3(),_n=new THREE.Vector3(),_b=new THREE.Vector3(),_up=new THREE.Vector3(0,1,0),_rx=new THREE.Vector3(1,0,0),_z=new THREE.Vector3(0,0,1),_v=new THREE.Vector3(),_v2=new THREE.Vector3();
const RCS=[],RSN=[];for(let k=0;k<RS;k++){RCS.push(Math.cos(k/RS*Math.PI*2));RSN.push(Math.sin(k/RS*Math.PI*2))}
const _tv=new THREE.Vector3(),_ts=new THREE.Vector3();
// 插頭前端的金屬頭：整區共用一個實例化模型
function setTip(c,e){const T=st.bays[c.bay].tips;if(!T)return;const g=c.plugM[e],s=g.visible?g.scale.x:0;
  _tv.set(0,0,.13*s).applyQuaternion(g.quaternion).add(g.position);tmpM.compose(_tv,g.quaternion,_ts.setScalar(s));T.setMatrixAt((c.id%CAP)*2+e,tmpM);T.instanceMatrix.needsUpdate=true}
function updateCableVisual(c){
  const p=c.p,n=c.n,pos=c.mesh.geometry.attributes.position,nor=c.mesh.geometry.attributes.normal,pa=pos.array,na=nor.array,rad=c.rad;
  for(let i=0;i<n;i++){
    const a=Math.max(0,i-1)*3,b=Math.min(n-1,i+1)*3;
    _t.set(p[b]-p[a],p[b+1]-p[a+1],p[b+2]-p[a+2]).normalize();
    _n.crossVectors(_t,Math.abs(_t.y)>.95?_rx:_up).normalize();_b.crossVectors(_t,_n);
    const px=p[i*3],py=p[i*3+1],pz=p[i*3+2];
    for(let k=0;k<RS;k++){const cs=RCS[k],sn=RSN[k],o=(i*RS+k)*3;
      const dx=_n.x*cs+_b.x*sn,dy=_n.y*cs+_b.y*sn,dz=_n.z*cs+_b.z*sn;
      pa[o]=px+dx*rad;pa[o+1]=py+dy*rad;pa[o+2]=pz+dz*rad;na[o]=dx;na[o+1]=dy;na[o+2]=dz}
  }
  pos.needsUpdate=true;nor.needsUpdate=true;if(c.bay===curBay)shDirty=true;
  for(let e=0;e<2;e++){
    const i=(e?n-1:0)*3,j=(e?n-2:1)*3,g=c.plugM[e];
    g.position.set(p[i],p[i+1],p[i+2]);
    if(c.plug[e])_v.set(c.plug[e].s==='L'?-1:1,0,0);else{_v.set(p[i]-p[j],p[i+1]-p[j+1],p[i+2]-p[j+2]);if(_v.lengthSq()<1e-8)_v.set(0,0,1);_v.normalize()}
    g.quaternion.setFromUnitVectors(_z,_v);setTip(c,e);
    // 標籤高度錯開三層，線堆裡的標籤才不會全部疊在一起
    c.tag[e].position.set(p[i],p[i+1]+.2+c.tagUp,p[i+2]);c.tagOn[e]=!c.plug[e]&&c.held[e]!==st.id;
  }
  c.knotM.visible=c.knot>0;if(c.knot>0){const k=c.knotIdx*3;c.knotM.position.set(p[k],p[k+1]+.03,p[k+2]);c.knotM.scale.setScalar(.6+c.knot*.2)}
}
function hideCable(c){c.mesh.visible=false;c.knotM.visible=false;shDirty=true;for(let e=0;e<2;e++){c.plugM[e].visible=false;c.tag[e].visible=false;c.tagOn[e]=false;setTip(c,e)}}

// 完成後的整齊走線（進天花板線槽）
function mkRoute(r,instant){
  const row=st.rows[r],BG=st.bays[bayOf(r)].g,X=PORT_X,y=row.pL[1],low=y<1,ix=low?3.36:3.46,T=low?TRAY_Y-.12:TRAY_Y,zl=row.pL[2],zr=row.pR[2];
  const pts=[[-X,y,zl],[-ix-.04,y,zl],[-ix,y+.06,zl],[-ix,T-.08,zl],[-ix+.08,T,zl],[ix-.08,T,zr],[ix,T-.08,zr],[ix,y+.06,zr],[ix+.04,y,zr],[X,y,zr]].map(a=>new THREE.Vector3(a[0],a[1],a[2]));
  const curve=new THREE.CatmullRomCurve3(pts,false,'catmullrom',.02);
  const geo=new THREE.TubeGeometry(curve,90,.03,6,false),col=new THREE.Color(COLORS[row.color>=0?row.color:(st.cables[row.cable]||{color:7}).color]);
  const mesh=new THREE.Mesh(geo,new THREE.MeshStandardMaterial({color:col,emissive:col,emissiveIntensity:1.5,roughness:.4}));BG.add(mesh);
  const pulse=new THREE.Mesh(G.pulse,new THREE.MeshBasicMaterial({color:0xffffff}));BG.add(pulse);
  const rt={mesh,curve,pulse,t:instant?1:0,total:geo.index.count,off:Math.random(),bay:bayOf(r)};if(!instant)geo.setDrawRange(0,0);st.routes.push(rt);
  mesh.matrixAutoUpdate=false;for(const s of['L','R']){const m=row['m'+s];if(m)portGlow(m,2.2,false)}
}
// 配線表：線的顏色 → 插孔符號（只掛在每區入口上方，要回頭看）
function drawLegend(b){
  const B=st.bays[b];if(!B.legTex)return;const g=B.legCv.getContext('2d');
  g.fillStyle='#06111d';g.fillRect(0,0,1024,256);g.strokeStyle=ACC[b];g.lineWidth=6;g.strokeRect(3,3,1018,250);
  g.fillStyle='#cfe0f5';g.font='bold 30px system-ui,"Microsoft JhengHei"';g.textAlign='center';g.textBaseline='middle';g.fillText('配線表　線的顏色 ▼ 要插的插孔符號',512,30);
  for(let k=0;k<8;k++){const x=92+k*120;g.fillStyle=COLORS[k];g.beginPath();g.arc(x,90,30,0,7);g.fill();g.fillStyle='#070a12';g.font='bold 30px system-ui,"Microsoft JhengHei"';g.fillText(CNAME[k],x,92);g.fillStyle='#8fa3c4';g.font='24px system-ui';g.fillText('▼',x,142);drawGlyph(g,B.legend[k],x,202,30,'#e8eef7')}
  B.legTex.needsUpdate=true;
}
function applyWorld(w){
  Object.assign(st,{code:w.code||'',perks:w.perks||[],offer:w.offer||null,won:!!w.won,pres:w.pres||0,hot:w.hot===undefined?-1:w.hot,money:w.money,up:w.up||{},stats:w.stats||{},combo:w.combo||0,hold:null,thrown:null,urgent:null});
  for(let b=0;b<BAYS;b++)applyBay(b,w.bays[b],w.rows.slice(b*CAP,b*CAP+CAP),w.cables.slice(b*CAP,b*CAP+CAP),false);
  renderShop();
}
// 重建一個區域（新線堆送達、解鎖、或剛進入房間）
function applyBay(b,info,rows,cables,announce){
  const B=st.bays[b];
  if(B.g){scene.remove(B.g);B.g.traverse(o=>{if(o.isMesh&&o.geometry&&!GSET.has(o.geometry))o.geometry.dispose();const m=o.material;if(m&&!MSET.has(m))m.dispose();if(o.isInstancedMesh)o.dispose()});if(B.plTex){B.plTex.dispose();B.plTex=null}}
  B.g=new THREE.Group();scene.add(B.g);B.att=true;B.cnt=null;shDirty=true;Object.assign(B,info);B.gs=null;B.jackT0=performance.now()-(info.jackE||0)*1000;
  B.tips=new THREE.InstancedMesh(G.tip,tipMat,CAP*2);B.tips.frustumCulled=false;tmpM.makeScale(0,0,0);for(let i=0;i<CAP*2;i++)B.tips.setMatrixAt(i,tmpM);B.g.add(B.tips);
  st.routes=st.routes.filter(rt=>rt.bay!==b);
  if(st.hold&&st.hold.c.bay===b)st.hold=null;if(st.thrown&&st.thrown.c.bay===b)st.thrown=null;
  for(let i=0;i<CAP;i++)st.rows[b*CAP+i]=rows[i]?{...rows[i]}:null;
  for(const H of B.heaps){if(!B.open)break;const ring=new THREE.Mesh(new THREE.RingGeometry(H[2]+1.1,H[2]+1.22,64),new THREE.MeshBasicMaterial({color:0xe0a83a,transparent:true,opacity:.35}));ring.rotation.x=-Math.PI/2;ring.position.set(H[0],.016,H[1]);B.g.add(ring)}
  buildPorts(b);aim=null;
  // 重連時如果這一區正在結算，把合約選項和剩餘時間接回來
  B.gambled=!!info.gambled;B.offers=info.offers||null;B.picked=info.picked||null;if(B.offers&&info.left>0)st.lastClear={b,end:st.time+info.left};
  if(B.legTex){B.legTex.dispose();B.legTex=null}
  if(B.open&&B.legend){B.legCv=document.createElement('canvas');B.legCv.width=1024;B.legCv.height=256;B.legTex=new THREE.CanvasTexture(B.legCv);B.legTex.colorSpace=THREE.SRGBColorSpace;
    const bd=new THREE.Mesh(new THREE.PlaneGeometry(4.6,1.15),new THREE.MeshBasicMaterial({map:B.legTex}));bd.position.set(0,2.62,zc(b)+5.85);bd.rotation.y=Math.PI;B.g.add(bd);
    const bd2=new THREE.Mesh(bd.geometry,bd.material);bd2.position.set(0,2.62,zc(b)-5.85);B.g.add(bd2);drawLegend(b)}
  for(let i=0;i<CAP;i++)st.cables[b*CAP+i]=cables[i]?mkCable(cables[i],i):null;
  rerank(b);let n=0;
  for(let i=b*CAP;i<b*CAP+CAP;i++){const c=st.cables[i];if(!c)continue;n++;
    for(let k=0;k<c.n;k++){const fh=floorH(c,c.p[k*3],c.p[k*3+2]);if(c.p[k*3+1]<fh)c.p[k*3+1]=fh}c.pp.set(c.p);
    for(let e=0;e<2;e++)if(c.held[e]===st.id)st.hold={c,e};
    if(c.done)hideCable(c);else updateCableVisual(c)}
  for(let i=b*CAP;i<b*CAP+CAP;i++)if(st.rows[i]&&st.rows[i].done)mkRoute(i,true);
  drawBay(b);
  if(announce&&B.open){const txt=`${BN[b]} 區 新線堆送達<small>等級 ${B.lvl}・${PROTO[B.proto]}・${n} 條線${B.nd?`（其中 ${B.nd} 條是壞線：標籤對不上任何插孔，丟進回收桶）`:''}${MODS[B.mod]?'　狀況：'+MODS[B.mod]:''}</small>`;
    if(bayAt(me.z)===b)banner(txt,3500);else chatLine(`<span style="color:${ACC[b]}">📦 ${BN[b]} 區有新線堆送達（等級 ${B.lvl}，${n} 條線）</span>`);beep(600,.12,'sine',.04);beep(800,.12,'sine',.04,.1)}
}

/* ================= 玩家、無人機、封包 ================= */
function mkAvatar(pl){
  const g=new THREE.Group(),col=new THREE.Color(PCOL[pl.ci%PCOL.length]);
  const bm=new THREE.MeshStandardMaterial({color:col,roughness:.6}),dk=new THREE.MeshStandardMaterial({color:0x1b2130,roughness:.5});
  const body=new THREE.Mesh(new THREE.CapsuleGeometry(.24,.6,6,14),bm);body.position.y=.95;body.castShadow=true;g.add(body);
  for(const s of[-1,1]){const leg=new THREE.Mesh(new THREE.CapsuleGeometry(.1,.4,4,8),dk);leg.position.set(s*.13,.32,0);leg.castShadow=true;g.add(leg);
    const arm=new THREE.Mesh(new THREE.CapsuleGeometry(.075,.42,4,8),bm);arm.position.set(s*.33,1.02,-.08);arm.rotation.x=-.5;arm.castShadow=true;g.add(arm)}
  const head=new THREE.Group();head.position.y=1.6;g.add(head);
  const hm=new THREE.Mesh(new THREE.SphereGeometry(.2,16,12),new THREE.MeshStandardMaterial({color:0xf0d2b6,roughness:.8}));hm.castShadow=true;head.add(hm);
  const helmet=new THREE.Mesh(new THREE.SphereGeometry(.215,16,10,0,Math.PI*2,0,Math.PI*.5),new THREE.MeshStandardMaterial({color:0xe0a83a,roughness:.4}));helmet.position.y=.02;head.add(helmet);
  const visor=new THREE.Mesh(new THREE.BoxGeometry(.3,.07,.12),new THREE.MeshStandardMaterial({color:0x111,emissive:col,emissiveIntensity:.9}));visor.position.set(0,.02,-.15);head.add(visor);
  const pack=new THREE.Mesh(new THREE.BoxGeometry(.32,.4,.16),dk);pack.position.set(0,1.05,.26);g.add(pack);
  const tag=textSprite(pl.name,PCOL[pl.ci%PCOL.length],.62);tag.position.y=1.97;g.add(tag);
  scene.add(g);return{g,head};
}
function addPlayer(pl){
  if(st.players.has(pl.id))return;
  const o={id:pl.id,name:pl.name,ci:pl.ci,x:0,y:EYE,z:6.8,yaw:0,pitch:0,tx:0,ty:EYE,tz:6.8,tyaw:0,tpitch:0,av:null,tips:pl.tips||0};
  if(pl.id!==st.id)o.av=mkAvatar(pl);st.players.set(pl.id,o);renderPlayers();
}
function removePlayer(id){const o=st.players.get(id);if(!o)return;if(o.av)scene.remove(o.av.g);st.players.delete(id);renderPlayers()}
function renderPlayers(){const ps=[...st.players.values()],top=Math.max(0,...ps.map(p=>p.tips||0));$('plist').innerHTML=ps.map(p=>`<div class="pl"><i style="background:${PCOL[p.ci%PCOL.length]}"></i>${ps.length>=2&&p.role&&ROLE[p.role]?ROLE[p.role][0]+' ':''}${p.name}${p.id===st.id?'（你）':''}<span style="margin-left:auto;padding-left:12px;color:#ffd166">${top>0&&p.tips===top&&ps.length>1?'👑 ':''}小費 $${fmt(p.tips||0)}</span></div>`).join('')}
function openBet(){return st.bays.findIndex(B=>B.gs&&B.gs.open&&!B.gs.mine)}
function betBusy(){return st.time<(st.betT||0)||st.bays.some(B=>B.gs&&B.gs.by!==st.id)}
function backBay(){return Math.floor(myTips()/2)>=1?openBet():-1}
function myTips(){const o=st.players.get(st.id);return o?o.tips||0:0}
// 賭一把進行中的那一行：誰押了、隊友可以跟注或唱衰
function gsLine(b){const B=st.bays[b],k=B.clr,s=B.gs;if(!k||!s)return;const h=Math.floor(myTips()/2);
  k.g=`<b style="color:#ffd166">🎲 ${s.nm||who(s.by)} 押 $${fmt(s.v)} 獎金猜「${s.call<0?'反面':'正面'}」，硬幣在空中…</b>`+(s.open&&!s.mine?(h>=1?`<br><span style="font-size:1.25em;color:#fff">[G] 跟注　[V] 唱衰　押你一半的小費 $${fmt(h)}</span><br>跟注：他猜中你賺 1.5 倍，猜錯賠掉賭注。唱衰：他猜錯你分走他 25% 的小費，他猜中你的賭注歸他`:'<br>你的小費還不夠跟注（接線就會有小費）'):'')+(s.list.length?'<br>'+s.list.map(x=>`${who(x[0])} ${x[1]>0?'跟注':'唱衰'} $${fmt(x[2])}`).join('・'):'')}
function handOf(x,y,z,yaw,pitch,out){
  const cp=Math.cos(pitch);
  return out.set(x-Math.sin(yaw)*cp*.75+Math.cos(yaw)*.2,y+Math.sin(pitch)*.75-.3,z-Math.cos(yaw)*cp*.75-Math.sin(yaw)*.2);
}
function syncDrones(count){
  while(st.drones.length>count)scene.remove(st.drones.pop().g);
  while(st.drones.length<count){
    const g=new THREE.Group();const body=new THREE.Mesh(new THREE.SphereGeometry(.11,12,10),new THREE.MeshStandardMaterial({color:0x2a3448,emissive:0x7ae5ff,emissiveIntensity:.8}));g.add(body);
    const rot=[];for(const[a,b]of[[-1,-1],[1,-1],[-1,1],[1,1]]){const arm=new THREE.Mesh(new THREE.BoxGeometry(.03,.02,.26),M.trim);arm.position.set(a*.09,0,b*.09);arm.rotation.y=a*b*Math.PI/4;g.add(arm);
      const r=new THREE.Mesh(new THREE.CylinderGeometry(.1,.1,.008,3),new THREE.MeshBasicMaterial({color:0x9fd8ff,transparent:true,opacity:.5}));r.position.set(a*.17,.04,b*.17);g.add(r);rot.push(r)}
    g.position.set(0,2.5,6.5);scene.add(g);
    st.drones.push({g,rot,x:0,y:2.5,z:6.5,tx:0,ty:2.5,tz:6.5});
  }
}
let pktMesh=null;
function setPacket(p){
  st.packet=p;
  if(!pktMesh){pktMesh=new THREE.Group();const b=new THREE.Mesh(new THREE.BoxGeometry(.4,.28,.1),new THREE.MeshStandardMaterial({color:0x16324a,emissive:0x7ae5ff,emissiveIntensity:.7}));pktMesh.add(b);
    const s=textSprite('幸運封包','#7ae5ff',.7);s.position.y=.35;pktMesh.add(s);scene.add(pktMesh)}
  pktMesh.visible=!!p;if(p)pktMesh.position.set(p.x,p.y,p.z);
}
// 第一人稱的手
const glove=new THREE.Group();
{const m=new THREE.MeshStandardMaterial({color:0xe0a83a,roughness:.7});const palm=new THREE.Mesh(new THREE.BoxGeometry(.1,.1,.16),m);glove.add(palm);
 const sleeve=new THREE.Mesh(new THREE.CylinderGeometry(.055,.07,.34,10),new THREE.MeshStandardMaterial({color:0x2a3448,roughness:.7}));sleeve.rotation.x=Math.PI/2;sleeve.position.z=.24;glove.add(sleeve);
 glove.position.set(.27,-.3,-.5);glove.rotation.set(.15,.25,0);camera.add(glove)}
// 停電時的頭燈
const headlamp=new THREE.SpotLight(0xfff2d6,0,16,.55,.5,1.1);headlamp.position.set(0,0,0);headlamp.target.position.set(0,0,-1);camera.add(headlamp,headlamp.target);

/* ================= 規則（與伺服器一致） ================= */
// preWhy：不洩漏答案的理由（可以直接告訴玩家）；whyInvalid：完整規則
function preWhy(c,e,r,s){
  const row=st.rows[r];
  if(c.done||c.plug[e])return '這一端已經接好了';
  if(!c.rev)return '先把灰塵線拉出線堆，看清楚標籤';
  if(c.knot>0)return '這條線打結了，先對準繩結按左鍵解開';
  if(isBlocked(c))return '被上面的線壓住了：先把閃白光的那幾條拿起來（拿起來過就不再壓住）';
  if(row.done||row[s]!==null)return '這個插孔已被占用';
  return '';
}
function whyInvalid(c,e,r,s){
  const w=preWhy(c,e,r,s);if(w)return w;const row=st.rows[r];
  if(row.key!==c.key)return '標示不符';
  if(c.row!==null){if(c.row!==r)return '另一端要接在同一排的另一側'}else if(row.cable!==null)return '這一排已經有別條線了';
  return '';
}

/* ================= 物理 ================= */
const _pin=[new THREE.Vector3(),new THREE.Vector3()],_hand=new THREE.Vector3(),_myHand=new THREE.Vector3();
function pinOf(c,e,out){
  if(c.plug[e]){portPos(c.plug[e].r,c.plug[e].s,out);return 1}
  const h=c.held[e];if(h===null||h===undefined)return 0;
  if(h===st.id){out.copy(_myHand);return 1}
  if(typeof h==='string'){const d=st.drones[+h.slice(1)];if(!d)return 0;out.set(d.x,d.y-.2,d.z);return 2}
  const pl=st.players.get(h);if(!pl)return 0;handOf(pl.x,pl.y,pl.z,pl.yaw,pl.pitch,out);return 2;
}
function simCable(c){
  const p=c.p,pp=c.pp,n=c.n;
  if(c.target){for(let i=0;i<n*3;i++){p[i]+=(c.target[i]-p[i])*.35;pp[i]=p[i]}if(--c.blendN<=0)c.target=null;return}
  const k0=pinOf(c,0,_pin[0]),k1=pinOf(c,1,_pin[1]);
  if(c.blocked){const H=st.bays[c.bay].heaps[c.heap],R=H[2]+.6;for(let e=0;e<2;e++){if(!(e?k1:k0)||c.plug[e])continue;const v=_pin[e],dx=v.x-H[0],dz=v.z-H[1],d=Math.hypot(dx,dz);if(d>R){v.x=H[0]+dx*R/d;v.z=H[1]+dz*R/d;v.y=Math.min(v.y,.9)}}}
  // 線長限制：兩端都被固定時，自己手上那端不能拉超過線長
  if(k0&&k1){const L=(n-1)*SEG*1.04,d=_pin[0].distanceTo(_pin[1]);if(d>L){const mine=c.held[0]===st.id?0:c.held[1]===st.id?1:-1;if(mine>=0){const o=_pin[1-mine];_pin[mine].sub(o).multiplyScalar(L/d).add(o)}}}
  for(let i=0;i<n;i++){const a=i*3;
    const vx=(p[a]-pp[a])*.985,vy=(p[a+1]-pp[a+1])*.985,vz=(p[a+2]-pp[a+2])*.985;
    pp[a]=p[a];pp[a+1]=p[a+1];pp[a+2]=p[a+2];p[a]+=vx;p[a+1]+=vy-.0027;p[a+2]+=vz}
  const pin=()=>{
    if(k0){if(k0===1){p[0]=_pin[0].x;p[1]=_pin[0].y;p[2]=_pin[0].z}else{p[0]+=(_pin[0].x-p[0])*.4;p[1]+=(_pin[0].y-p[1])*.4;p[2]+=(_pin[0].z-p[2])*.4}}
    if(k1){const a=(n-1)*3;if(k1===1){p[a]=_pin[1].x;p[a+1]=_pin[1].y;p[a+2]=_pin[1].z}else{p[a]+=(_pin[1].x-p[a])*.4;p[a+1]+=(_pin[1].y-p[a+1])*.4;p[a+2]+=(_pin[1].z-p[a+2])*.4}}
  };
  pin();
  for(let it=0;it<14;it++){
    for(let q=0;q<n-1;q++){const i=(it&1)?n-2-q:q,a=i*3,b=a+3;
      const dx=p[b]-p[a],dy=p[b+1]-p[a+1],dz=p[b+2]-p[a+2],d=Math.sqrt(dx*dx+dy*dy+dz*dz)||1e-5,diff=(d-SEG)/d;
      const wa=(i===0&&k0)?0:1,wb=(i+1===n-1&&k1)?0:1,s=wa+wb;if(!s)continue;
      const fa=diff*wa/s,fb=diff*wb/s;p[a]+=dx*fa;p[a+1]+=dy*fa;p[a+2]+=dz*fa;p[b]-=dx*fb;p[b+1]-=dy*fb;p[b+2]-=dz*fb}
  }
  pin();
  const free=c.held[0]===null&&c.held[1]===null,zLo=Math.max(ZMIN+.2,zc(c.bay)-6.9),zHi=c.bay?zc(c.bay)+6.9:LZ-.2;
  for(let i=0;i<n;i++){const a=i*3;
    if((i===0&&k0)||(i===n-1&&k1))continue;
    const lim=inRack(p[a+2],6.2)?3.72:5.3;p[a]=clamp(p[a],-lim,lim);p[a+2]=free?clamp(p[a+2],zLo,zHi):clamp(p[a+2],ZMIN+.2,LZ-.2);
    const fh=floorH(c,p[a],p[a+2]);
    if(p[a+1]<fh){p[a+1]=fh;pp[a]+=(p[a]-pp[a])*.45;pp[a+2]+=(p[a+2]-pp[a+2])*.45}
  }
}
const snapshot=c=>Array.from(c.p,v=>Math.round(v*100));
function laterSnap(c){setTimeout(()=>{if(st.cables.includes(c)&&!c.done&&c.held[0]===null&&c.held[1]===null)net({t:'snap',c:c.id,nodes:snapshot(c)})},1800)}

/* ================= 網路 ================= */
let ws=null;
const net=o=>{if(ws&&ws.readyState===1)ws.send(JSON.stringify(o))};
const uid=(()=>{try{let u=localStorage.getItem('tw3d.uid');if(!u){u=Math.random().toString(36).slice(2)+Date.now().toString(36);localStorage.setItem('tw3d.uid',u)}return u}catch(e){return 'u'+Math.random()}})();
const loadSave=()=>{try{return JSON.parse(localStorage.getItem('tw3d.save'))}catch(e){return null}};
let reconnecting=false,retries=0;
// 預設是點對點：建立房間的人的瀏覽器當主機，不需要伺服器。網址加上 ?ws=1 則改連專用伺服器（server.js）。
const P2P=!/[?&]ws\b/.test(location.search);
let p2pSaid='';
function p2pNote(k){if(k===p2pSaid)return;p2pSaid=k;
  if(k==='ok')chatLine('<span style="color:#7ae582">🔗 房間已經開放：把房號或邀請連結傳給朋友就能加入。你是房主，關掉這個分頁房間就會結束。</span>');
  else if(k==='lost')chatLine('<span style="color:#ff9f43">⚠ 目前連不上配對服務：已經在房間裡的人不受影響，但新朋友暫時加不進來（會自動重試）。</span>');
  else if(k==='taken')banner('⚠ 房號被占用了<small>朋友會加不進來：請重新整理頁面，再建立一次房間</small>',6000,1)}
function connect(msg){
  if(ws){try{ws.onclose=null;ws.close()}catch(e){}}
  p2pSaid='';const sock=ws=!P2P?new WebSocket((location.protocol==='https:'?'wss://':'ws://')+location.host):msg.t==='join'?new JoinLink(msg.code):new HostLink(p2pNote);
  sock.onopen=()=>net(msg);
  sock.onerror=e=>{if(!reconnecting)showErr((e&&e.msg)||'連不上伺服器，請稍後再試。')};
  sock.onclose=()=>{if(sock!==ws)return;if(!st.joined&&!reconnecting)return;st.joined=false;reconnecting=true;
    if(retries++>=(P2P?3:10)){reconnecting=false;retries=0;$('hud').style.display='none';showOverlay('menu');showErr(P2P?'與房主的連線中斷了：房主可能關掉了遊戲，房間也就結束了。':'與伺服器的連線中斷了。');return}
    banner(`連線中斷<small>重新連線中…（${retries}）</small>`,2500);setTimeout(()=>connect({t:'join',code:st.code,name:st.name,uid}),1500)};
  sock.onmessage=ev=>{let m;try{m=JSON.parse(ev.data)}catch(e){return}onMsg(m)};
}
// 拉霸轉輪與翻硬幣的動畫（畫面右側的小面板，所有人都看得到）
const SYM=['🍒','🔔','💎','7️⃣','🍋','⭐'],rs=()=>SYM[Math.floor(Math.random()*SYM.length)];
let slotAn=null,coinAn=null;
function slotStart(by,bet){
  const el=$('slotFx');clearTimeout(slotStart.h);el.style.display='block';el.className='';$('slotCap').textContent='🎰 '+who(by)+' 押 $'+fmt(bet);$('slotRes').textContent='';st.leverT=st.time;
  if(slotAn)slotAn.forEach(a=>a&&a.cancel());
  slotAn=[...el.querySelectorAll('.reel>div')].map((d,i)=>{let h='';for(let k=0;k<8;k++)h+='<b>'+SYM[(k+i*2)%SYM.length]+'</b>';d.innerHTML=h;
    return d.animate([{transform:'translateY(0)'},{transform:'translateY(-384px)'}],{duration:300+i*50,iterations:Infinity,easing:'linear'})});
}
function slotStop(m){
  const el=$('slotFx'),fin=m.mul>=10?['7️⃣','7️⃣','7️⃣']:m.mul>=3?['💎','💎','💎']:m.mul>0?['🍒','🍒','🍒']:m.mul<0?['🌀','🌀','🌀']:(()=>{const a=rs();let b=rs();while(b===a)b=rs();if(Math.random()<.55)return[a,a,b];let c=rs();while(c===a||c===b)c=rs();return[a,b,c]})();
  [...el.querySelectorAll('.reel>div')].forEach((d,i)=>setTimeout(()=>{
    if(slotAn&&slotAn[i])slotAn[i].cancel();d.innerHTML='<b>'+fin[i]+'</b><b>'+rs()+'</b><b>'+rs()+'</b><b>'+rs()+'</b>';
    const a=d.animate([{transform:'translateY(-192px)'},{transform:'translateY(6px)',offset:.85},{transform:'translateY(0)'}],{duration:380,easing:'cubic-bezier(.2,.7,.3,1)',fill:'forwards'});
    if(slotAn)slotAn[i]=a;beep(520+i*120,.06,'square',.05)},i*430));
  setTimeout(()=>{el.className=m.mul>0?'win':m.mul<0?'chaos':'lose';$('slotRes').textContent=m.mul>=10?'JACKPOT x10！':m.mul>0?'中了 x'+m.mul+'！':m.mul<0?'混亂！':'沒中…'},1280);
  clearTimeout(slotStart.h);slotStart.h=setTimeout(()=>{el.style.display='none'},3600);
}
function coinStart(m){
  const el=$('coinFx');clearTimeout(coinStart.h);el.style.display='block';el.className='';$('coinCap').textContent='🎲 '+(m.nm||who(m.by))+' 猜'+(m.call<0?'反面':'正面')+'　賭 $'+fmt(m.v);$('coinRes').textContent='';
  if(coinAn)coinAn.cancel();
  coinAn=$('coin').animate([{transform:'translateY(0) rotateX(0deg)'},{transform:'translateY(-34px) rotateX(540deg)'},{transform:'translateY(0) rotateX(1080deg)'}],{duration:620,iterations:Infinity,easing:'linear'});
}
function coinEnd(m){
  const el=$('coinFx');if(el.style.display!=='block'){el.style.display='block';$('coinCap').textContent='🎲 '+who(m.by)+' 擲硬幣'}
  el.className='';if(coinAn)coinAn.cancel();const end=1440+(m.face<0?180:0);
  coinAn=$('coin').animate([{transform:'translateY(0) rotateX(0deg)'},{transform:'translateY(-34px) rotateX('+end*.6+'deg)',offset:.45},{transform:'translateY(0) rotateX('+end+'deg)',offset:.82},{transform:'translateY(-7px) rotateX('+end+'deg)',offset:.91},{transform:'translateY(0) rotateX('+end+'deg)'}],{duration:700,easing:'ease-out',fill:'forwards'});
  setTimeout(()=>{el.className=m.win?'win':'lose';$('coinRes').textContent=(m.face<0?'反面':'正面')+(m.win?'　猜中！':'　猜錯…');beep(m.win?1200:180,.12,m.win?'sine':'sawtooth',.06)},700);
  clearTimeout(coinStart.h);coinStart.h=setTimeout(()=>{el.style.display='none'},2600);
}
const ROLE={plug:['🔌','接線員','自己接好的線收益 +20%'],scan:['🔍','檢查員','看得出哪一條是壞線；回收壞線的收益 x2'],fix:['🛠','維修員','帶電線不用斷電就能拿；繩結按一下就解開；除蟲收益 x2']};
const MIS={relay:['接力','一條線的兩端由不同的人接上'],sync:['同步','兩個人在 2.5 秒內各接好一條線'],clean:['零失誤','全隊連續接好線，中途不能插錯']};
const myRole=()=>st.players.size>=2?(st.players.get(st.id)||{}).role||null:null;
function roleSay(){const r=myRole();if(!r||st.roleSaid===r)return;st.roleSaid=r;chatLine(`<span style="color:#7ae5ff">${ROLE[r][0]} 你的角色是「${ROLE[r][1]}」：${ROLE[r][2]}（按 Tab 可以換角色）</span>`)}
const farBay=b=>st.players.size>=3&&b!==bayAt(me.z);
function showErr(t){const e=$('err');e.textContent=t;e.style.display='block'}
function gain(text,col){const e=document.createElement('div');e.className='gain';e.textContent=text;if(col)e.style.color=col;$('gains').appendChild(e);setTimeout(()=>e.remove(),1800)}
function chatLine(html){const e=document.createElement('div');e.innerHTML=html;$('chatLog').appendChild(e);setTimeout(()=>e.remove(),12000);while($('chatLog').children.length>7)$('chatLog').firstChild.remove()}
// pri：優先度。正在顯示的重要橫幅（完成結算＝2、通關/轉生＝3）不會被一般訊息蓋掉，被擋下的訊息改用小提示顯示
function clearBanner(b,ms,left){const B=st.bays[b],k=B.clr;if(left!==undefined&&st.lastClear&&st.lastClear.b===b)st.lastClear.end=Math.min(st.lastClear.end,st.time+left);if(!k)return;const o=B.offers;if(ms===undefined){ms=(banner.until||0)-performance.now();if(banner.pri!==2||banner.bay!==b||ms<300)return;if(left!==undefined)ms=Math.min(ms,left*1000+200)}
  const con=B.picked?`下一批合約：「${CONN[B.picked][0]}」（${CONN[B.picked][1]}）`:o?`選下一批的合約<br>[1] ${CONN[o[0]][0]}（${CONN[o[0]][1]}）<br>[2] ${CONN[o[1]][0]}（${CONN[o[1]][1]}）`:'';
  banner(`${k.head}<small>${k.sub}<br>${k.rows}<br><b style="color:#ffd166">${con}</b>${k.g?'<br>'+k.g:B.gambled?'':'<br>擲硬幣賭獎金：[G] 猜正面　[V] 猜反面　猜中翻倍、猜錯歸零'}</small>`,ms,2);banner.bay=b}
function banner(html,ms=2600,pri=0){const n=performance.now();if(n<(banner.until||0)&&pri<(banner.pri||0)){gain(html.replace(/<small>[\s\S]*/,'').replace(/<[^>]+>/g,''));return}
  banner.pri=pri;banner.until=n+ms;const b=$('banner');b.innerHTML=html;b.style.opacity=1;document.body.classList.add('bn');clearTimeout(banner.t);banner.t=setTimeout(()=>{b.style.opacity=0;document.body.classList.remove('bn')},ms)}
const who=by=>typeof by==='string'?'無人機':(st.players.get(by)||{}).name||'?';
function onMsg(m){
  const c=m.c!==undefined?st.cables[m.c]:null;
  switch(m.t){
    case 'err':reconnecting=false;retries=0;$('hud').style.display='none';showOverlay('menu');showErr(m.msg);break;
    case 'save':if(st.host)try{localStorage.setItem('tw3d.save',JSON.stringify(m.save))}catch(e){}break;
    case 'init':
      st.id=m.id;st.joined=true;st.chaos=null;st.seen.clear();st.lastClear=null;st.addrs=m.addrs||[];st.host=!!m.host;reconnecting=false;retries=0;st.code='';for(const b of st.bugs.values())scene.remove(b.g);st.bugs.clear();
      for(const o of[...st.players.keys()])removePlayer(o);
      m.players.forEach(addPlayer);m.players.forEach(q=>{const o=st.players.get(q.id);if(o)o.role=q.role});st.mis=null;st.roleSaid=null;renderPlayers();roleSay();syncDrones(m.drones);applyWorld(m.world);setPacket(m.packet);
      me.x=(Math.random()-.5)*2;me.z=8.6;me.yaw=0;me.pitch=0;
      {const local=/^(localhost|127\.|\[::1\])/.test(location.hostname),base=local&&st.addrs[0]?st.addrs[0]:location.origin;st.invite=P2P?location.origin+location.pathname+'?room='+st.code:base+'/?room='+st.code+'&ws=1';
        $('invite').textContent=st.invite;$('codeBig').textContent=st.code;$('codeTxt').textContent='房號 '+st.code;try{history.replaceState(null,'','?room='+st.code+(P2P?'':'&ws=1'))}catch(e){}}
      $('hud').style.display='block';showOverlay(null);lock();
      chatLine('<span style="color:#7ae5ff">已進入機房。對準線頭按左鍵拿起來。</span>');break;
    case 'world':applyWorld(m.world);if(m.reset){for(const d of st.drones)scene.remove(d.g);st.drones=[];me.x=0;me.z=8.6;me.vx=me.vz=0;st.chaos=null;st.lastBay=-1;st.seen.clear();st.lastClear=null;setPacket(null);sfx.clear();
      banner(`♻ 轉生第 ${st.pres} 次<small>${who(m.by)} 讓機房重新開張：所有收益永久 x${(1+.5*st.pres).toFixed(1)}，各區的規則也換了</small>`,6000,3)}break;
    case 'picked':st.bays[m.b].picked=m.con;clearBanner(m.b,undefined,m.left);chatLine(`<span style="color:#ffd166">📜 ${who(m.by)} 幫 ${BN[m.b]} 區選了合約「${CONN[m.con][0]}」：${CONN[m.con][1]}</span>`);beep(880,.08,'sine',.05);break;
    case 'hot':st.hot=m.b;if(m.vals)m.vals.forEach((v,b)=>{st.bays[b].val=v});if(m.b>=0){chatLine(`<span style="color:#ff9f43">🔥 ${BN[m.b]} 區變成熱區 ${m.dur} 秒：每條線的單價比最深的區再高 ${has('hot')?100:25}%</span>`);banner(`🔥 ${BN[m.b]} 區熱區！<small>${m.dur} 秒內這一區的單價比最深的區再高 ${has('hot')?100:25}%，值得回頭</small>`,3000);beep(520,.1,'square',.05);beep(780,.1,'square',.05,.1)}break;
    case 'bay':applyBay(m.b,m.info,m.rows,m.cables,true);break;
    case 'lvask':{const t=`🏗 ${who(m.by)} 想花 $${fmt(m.k)} 把 ${BN[m.b]} 區外包升級（會清掉這一區進行中的線堆）：8 秒內再一人在商店按同一顆才生效`;chatLine(`<span style="color:#7ae5ff">${t}</span>`);if(m.by!==st.id)gain(t,'#7ae5ff');break}
    case 'lvlup':st.money=m.money;chatLine(`<span style="color:#7ae5ff">🏗 ${who(m.by)} 花錢把 ${BN[m.b]} 區外包升到等級 ${m.lvl}</span>`);sfx.buy();setTimeout(renderShop,50);break;
    case 'pvote':{const nw=!st.pv;st.pv=m.left>0?{end:st.time+m.left,v:m.v}:null;if(st.pv&&nw){banner('🔧 改造投票開始<small>8 秒內按 Tab 投票：多數決，平手擲骰</small>',2600,1);chatLine('<span style="color:#ffd166">🔧 機房改造投票開始：8 秒內按 Tab 投票（多數決，平手擲骰）</span>');sfx.buy()}renderShop();break}
    case 'perk':st.perks=m.perks;st.offer=m.offer||null;st.pv=null;st.perkLock=performance.now()+700;syncDrones(m.drones);if(m.vals)m.vals.forEach((v,b)=>{st.bays[b].val=v});chatLine(`<span style="color:#ffd166">🔧 ${m.votes?'投票結果'+(m.votes.tie?'（平手，擲骰決定）':''):who(m.by)+' 選了'}機房改造「${PERKS[m.id][0]}」：${PERKS[m.id][1]}</span>`);banner(`🔧 ${PERKS[m.id][0]}<small>${PERKS[m.id][1]}</small>`,3200,1);sfx.buy();renderShop();break;
    case 'gate':st.money=m.money;if(m.offer!==undefined){st.offer=m.offer||null;renderShop()}chatLine(`<span style="color:${ACC[m.b]}">🔓 ${who(m.by)} 解鎖了 ${BN[m.b]} 區！</span>`);banner(`${BN[m.b]} 區已解鎖<small>閘門打開了，往機房深處前進${m.offer?'<br>🔧 可以選一項機房改造：按 Tab':''}</small>`,4200);sfx.clear();break;
    case 'vals':m.vals.forEach((v,b)=>{st.bays[b].val=v});break;
    case 'tips':for(const[id,v]of m.l){const o=st.players.get(id);if(o)o.tips=v}renderPlayers();break;
    case 'jack':{const B=st.bays[m.b],row=st.rows[m.r];B.jackR=m.r;B.jackT0=performance.now();if(row){const lb=labText(row.labL)+(row.labR!==row.labL?' → '+labText(row.labR):'');if(bayAt(me.z)===m.b)banner(`💰 大獎插孔公開了！<small>「${lb}」那一排（閃爍的粗光柱）。誰先把線接上就拿走：前 10 秒收益 x${8+JX()}，之後每 4 秒少 1 倍（最低 x${5+JX()}）；在這個插孔插錯線，大獎就爆掉</small>`,3400);chatLine(`<span style="color:#ffe17a">💰 ${BN[m.b]} 區的大獎插孔公開了：「${lb}」那一排，先接上的人拿走</span>`);sfx.bonus()}break}
    case 'jackx':{st.bays[m.b].jackR=-1;const t=`💥 ${who(m.by)} 把 ${BN[m.b]} 區的大獎插爆了！`;chatLine(`<span style="color:#ff8a8a">${t}</span>`);if(bayAt(me.z)===m.b){banner(`<span style="color:#ff5d6c">💥 大獎爆掉了</span><small>${who(m.by)} 在大獎插孔插錯了線</small>`,2600);sfx.bad()}break}
    case 'backed':{const B=st.bays[m.b];if(B.gs){B.gs.list.push([m.id,m.side,m.v]);if(m.id===st.id)B.gs.mine=true;gsLine(m.b);clearBanner(m.b)}chatLine(`<span style="color:#ffd166">🎲 ${who(m.id)} ${m.side>0?'跟注':'唱衰'}，押了 $${fmt(m.v)} 小費</span>`);beep(m.side>0?880:330,.08,'square',.05);break}
    case 'pj':if(st.players.size===1)chatLine('<span style="color:#8fa3c4">有隊友了：單人津貼結束，改成多人分工的單價，下一批線堆也會變大</span>');addPlayer(m.p);{const o=st.players.get(m.p.id);if(o)o.role=m.p.role}renderPlayers();roleSay();for(const B of st.bays)B.pc=Math.max(B.pc||0,st.players.size);chatLine(`<span style="color:#8fa3c4">${m.p.name} 加入了機房</span>`);beep(700,.1,'sine',.04);break;
    case 'pl':{const o=st.players.get(m.id);if(o)chatLine(`<span style="color:#8fa3c4">${o.name} 離開了</span>`);removePlayer(m.id);break}
    case 't':
      for(const a of m.ps){const o=st.players.get(a[0]);if(o){o.tx=a[1];o.ty=a[2];o.tz=a[3];o.tyaw=a[4];o.tpitch=a[5]}}
      syncDrones(m.ds.length);m.ds.forEach((a,i)=>{const d=st.drones[i];d.tx=a[0];d.ty=a[1];d.tz=a[2]});
      st.money=m.m;st.combo=m.cb;st.comboT=m.ct;st.bt=m.bt||[];if(m.rk)m.rk.forEach((v,b)=>st.bays[b].rk=v);st.urgent=m.ur||null;st.pow=m.pw||[0,0];syncBugs(m.bs||[]);break;
    case 'grab':if(!c)break;c.held[m.e]=m.by;if(typeof m.by==='number')c.lift=true;c.awake=3;c.target=null;if(m.by===st.id){st.hold={c,e:m.e,t:st.time};sfx.grab()}break;
    case 'rel':if(!c)break;c.held[m.e]=null;c.awake=3;
      if(m.by===st.id){st.lastHeld=c;if(st.hold&&st.hold.c===c&&st.hold.e===m.e)st.hold=null}
      else if(m.nodes){c.target=Float32Array.from(m.nodes,v=>v/100);c.blendN=8}break;
    case 'snap':if(c&&!c.done&&c.held[0]===null&&c.held[1]===null){c.target=Float32Array.from(m.nodes,v=>v/100);c.blendN=8;c.awake=1}break;
    case 'plug':if(!c)break;c.plug[m.e]={r:m.r,s:m.s};c.held[m.e]=null;c.row=m.r;c.awake=3;st.rows[m.r][m.s]=c.id;st.rows[m.r].cable=c.id;
      if(m.by===st.id){if(m.thrown)st.thrown=null;else st.hold=null;st.pend=0;sfx.plug();laterSnap(c);if(m.thrown){gain('飛插成功！','#7ae5ff');sfx.bonus()}}else beep(520,.05,'square',.02);break;
    case 'unplug':if(!c)break;{const p=c.plug[m.e];if(p){st.rows[p.r][p.s]=null;c.plug[m.e]=null;if(!c.plug[1-m.e]){st.rows[p.r].cable=null;c.row=null}}c.awake=3;
      if(m.by==='bug'){chatLine(`<span style="color:#ff8a8a">🐛 咬線蟲把${CNAME[c.color]}色線的插頭咬掉了！</span>`);sfx.bad()}}break;
    case 'miss':{const row=m.r!==null&&st.rows[m.r],mm=row&&row['m'+m.s];if(mm)mm.lockT=st.time+4;if(!m.free)st.combo=0;
      if(m.id===st.id){const hc=(st.thrown&&st.thrown.sent&&st.thrown.c)||(st.hold&&st.hold.c)||st.lastHeld,lab=row&&row['lab'+m.s],why=hc&&hc.tagS&&lab?`<br>你拿的是〔${tagText(hc.tagS)}〕，這個插孔是「${labText(lab)}」`:'',hd=m.r===null?'✖ 這條不是壞線':'✖ 插錯了';if(st.thrown&&st.thrown.sent)st.thrown=null;st.pend=0;flash('#ff5d6c');sfx.bad();banner(m.free?`<span style="color:#ffd166">${hd}</span><small>保險絲擋下了這一次${why}</small>`:`<span style="color:#ff5d6c">${hd}</span><small>罰 $${fmt(m.fine)}・連擊歸零・${m.r===null?'好線不能丟回收桶':'這個插孔短路 4 秒'}${why}</small>`,why?2600:1500);gain(m.free?'插錯了！保險絲擋下了這一次':`插錯了！　-$${fmt(m.fine)}　連擊歸零`,'#ff5d6c')}else if(!farBay(m.b)){chatLine(`<span style="color:#ff8a8a">✖ ${who(m.id)} 在 ${BN[m.b]} 區插錯了${m.free?'（保險絲擋下）':'，罰 $'+fmt(m.fine)}</span>`);beep(130,.12,'sawtooth',.03)}break}
    case 'binned':{const k=st.cables[m.c];if(k){k.done=true;k.held=[null,null];hideCable(k);rerank(k.bay);if(st.hold&&st.hold.c===k)st.hold=null}if(!(k&&farBay(k.bay)&&m.by!==st.id)){gain(`回收壞線 +${fmt(m.v)}　${who(m.by)}`,'#7ae582');sfx.bonus()}break}
    case 'rekey':{const B=st.bays[m.b];B.legend=m.legend;
      for(const[r,lab]of m.labs){const row=st.rows[r];if(!row)continue;row.labL=row.labR=lab}
      drawPlates(m.b);
      drawLegend(m.b);if(bayAt(me.z)===m.b){banner('配線表更換了！<small>回頭看入口上方的新配線表</small>',2600);beep(900,.1,'square',.05);beep(700,.1,'square',.05,.12)}break}
    case 'win':st.won=true;sfx.clear();{const ps=[...st.players.values()].sort((a,b)=>(b.tips||0)-(a.tips||0));if(ps.length>1&&ps[0].tips>0)chatLine(`<span style="color:#ffe17a">👑 小費王：${ps[0].name}　$${fmt(ps[0].tips)}</span>`)}banner(`🌐 全球連線恢復！<small>六個區域全部達到等級 4　共接好 ${m.stats.cables} 條線・${m.stats.stars} 顆星・零失誤 ${m.stats.perfect} 次<br>機房會繼續送來更難的線堆，可以無限玩下去；開商店（Tab）可以「轉生」重新開張，換取永久收益加成</small>`,14000,3);renderShop();break;
    case 'slot':if(!m._d&&$('slotFx').style.display==='block'){slotStop(m);st.slotHold=performance.now()+1400;setTimeout(()=>onMsg(Object.assign({},m,{_d:1})),1400);break}
    {const n=who(m.by),t=m.mul===0?`🎰 ${n} 拉霸輸掉了 $${fmt(m.bet)}`:m.mul<0?`🎰 ${n} 拉霸抽中了「混亂」！（賭注 $${fmt(m.bet)} 也沒了）`:`🎰 ${n} 拉霸中了 x${m.mul}：淨賺 $${fmt(m.bet*(m.mul-1))}`;
      chatLine(`<span style="color:${m.mul>0?'#ffe17a':'#ff8a8a'}">${t}${m.tip>0?'（小費 +$'+fmt(m.tip)+'）':m.tip<0?'（小費被扣 $'+fmt(-m.tip)+'）':''}</span>`);banner(m.mul>0?`🎰 x${m.mul}！<small>${n} 幫全隊淨賺 $${fmt(m.bet*(m.mul-1))}</small>`:m.mul<0?'🎰 混亂！':`<span style="color:#ff5d6c">🎰 沒中</span><small>${n} 輸掉了 $${fmt(m.bet)}</small>`,1800,1);if(m.mul>0){gain(t,'#ffe17a');sfx.bonus();if(m.mul>=10)banner('🎰 JACKPOT x10！',3000)}else if(m.by===st.id){gain(t,'#ff5d6c');sfx.bad()}break}
    case 'gspin':{coinStart(m);const B=st.bays[m.b];const dur=m.dur||1.5,open=dur>2&&m.by!==st.id;B.gambled=true;B.gs={by:m.by,nm:m.nm,call:m.call,v:m.v,open,mine:false,list:[],end:st.time+dur};gsLine(m.b);if(st.lastClear&&st.lastClear.b===m.b)st.lastClear.end=Math.max(st.lastClear.end,st.time+dur+.5);
      {const rem=(banner.until||0)-performance.now();clearBanner(m.b,banner.pri===2&&banner.bay===m.b&&rem>300?Math.max(rem,(dur+1.2)*1000):undefined)}
      chatLine(`<span style="color:#ffd166">🎲 ${who(m.by)} 拿 ${BN[m.b]} 區的 $${fmt(m.v)} 獎金猜${m.call<0?'反面':'正面'}…${open?(myTips()>=2?'（'+Math.round(dur)+' 秒內按 G 跟注、按 V 唱衰，押你一半的小費）':'（你還沒有小費可以押）'):''}</span>`);for(let i=0;i<Math.round(dur*4);i++)beep(380+i*40,.08,'square',.04,i*.24);break}
    case 'spin':st.slotT=m.by===st.id?st.time+8:Math.max(st.slotT||0,st.time+3);slotStart(m.by,m.bet);for(let i=0;i<7;i++)beep(420+i*80,.07,'square',.04,i*.2);break;
    case 'kicked':if(m.id===st.id){st.joined=false;reconnecting=false;$('hud').style.display='none';showOverlay('menu');showErr('你被房主請出了房間。')}else chatLine(`<span style="color:#ff8a8a">${who(m.id)} 被房主請出了房間</span>`);break;
    case 'gambled':if(!m._d){coinEnd(m);setTimeout(()=>onMsg(Object.assign({},m,{_d:1,left:Math.max(.4,m.left-.7)})),700);break}
    {st.bays[m.b].gambled=!(m.re&&m.by===st.id);if(m.by!==st.id)st.betT=st.time+1.2;const fc=m.face?(m.face>0?'正面':'反面'):'',t=`🎲 ${who(m.by)} 拿 ${BN[m.b]} 區獎金賭一把${fc?'，硬幣是'+fc:''}：${m.win?'翻倍！+':'歸零… -'}$${fmt(m.v)}`;chatLine(`<span style="color:${m.win?'#ffe17a':'#ff8a8a'}">${t}</span>`);gain(t,m.win?'#ffe17a':'#ff5d6c');{const k=st.bays[m.b].clr;if(k){k.g=m.win?`<b style="color:#ffe17a">🎲 硬幣是${fc}，${who(m.by)} 猜中了：獎金翻倍 +$${fmt(m.v)}</b>`:`<b style="color:#ff5d6c">🎲 硬幣是${fc}，${who(m.by)} 猜錯了：獎金歸零 -$${fmt(m.v)}</b>`;if(m.re)k.g+=`<br><b style="color:#ff9f43">🔥 連莊 ${m.re}／2：${m.by===st.id?'[G]／[V] 再賭 $'+fmt(m.v*2)+'（贏了再翻倍，輸了全吐回去）':who(m.by)+' 可以再賭 $'+fmt(m.v*2)+'，快喊停！'}</b>`;if(m.gd)k.g+=`<br>${who(m.by)} ${m.gd>0?'收走唱衰的人 $'+fmt(m.gd):'賠給唱衰的人 $'+fmt(-m.gd)} 小費`;if(m.backs&&m.backs.length)k.g+='<br>'+m.backs.map(x=>`${who(x[0])} ${x[1]>0?'跟注':'唱衰'}${x[2]===0?'沒有輸贏':(x[2]>0?'贏了 +':'輸了 -')+'$'+fmt(Math.abs(x[2]))+' 小費'}`).join('・')}st.bays[m.b].gs=null;if(m.re){st.lastClear=Object.assign(st.lastClear&&st.lastClear.b===m.b?st.lastClear:{},{b:m.b,end:st.time+m.left});clearBanner(m.b,m.left*1000+200)}else if(banner.pri===2&&banner.bay===m.b&&(banner.until||0)-performance.now()>=300)clearBanner(m.b,undefined,m.left);else{if(st.lastClear&&st.lastClear.b===m.b)st.lastClear.end=Math.min(st.lastClear.end,st.time+m.left);clearBanner(m.b,Math.max(1200,m.left*1000+200))}if(m.gd)chatLine(`<span style="color:#ffd166">💸 ${who(m.by)} ${m.gd>0?'賭贏了，收走唱衰的人 $'+fmt(m.gd):'賭輸了，賠給唱衰的人 $'+fmt(-m.gd)} 小費</span>`);for(const x of m.backs||[])if(x[0]===st.id)gain(x[2]===0?`${x[1]>0?'跟注':'唱衰'}：沒有輸贏`:`${x[1]>0?'跟注':'唱衰'}${x[2]>0?'贏了！小費 +':'輸了… 小費 -'}$${fmt(Math.abs(x[2]))}`,x[2]>0?'#ffe17a':'#ff5d6c')}if(m.win)sfx.bonus();else sfx.bad();break}
    case 'bonk':if(m.rev)chatLine(`<span style="color:#ff5d6c">🔥 ${who(m.by)} 復仇成功！從 ${who(m.id)} 手上搶回 $${fmt(m.stole)} 小費</span>`);if(m.bounty)chatLine(`<span style="color:#ffd166">👑 懸賞！${who(m.by)} 砸中小費王 ${who(m.id)}，搶走 $${fmt(m.stole)}（小費王沒有護盾，一次被搶 20%）</span>`);if(m.id===st.id&&m.stole&&!m.rev)setTimeout(()=>gain('12 秒內拿線砸回去：最多搶回兩倍','#ff9f43'),700);
      if(m.id===st.id){if(m.drop!==false)st.hold=null;me.pitch=clamp(me.pitch+.25,-1.45,1.45);flash('#ffffff');beep(220,.15,'square',.07);chatLine(`<span style="color:#ff9f43">💥 你被 ${who(m.by)} 的插頭砸中${m.drop!==false?'，線掉了':'（免疫中，線沒掉）'}！${m.stole?'還被搶走 $'+fmt(m.stole)+' 小費！':''}</span>`)}else if(!m.rev)chatLine(`<span style="color:#ff9f43">💥 ${who(m.by)} 用插頭砸中了 ${who(m.id)}${m.stole?'，搶走 $'+fmt(m.stole)+' 小費':''}</span>`);if(m.by===st.id&&m.shield)gain('對方剛被砸過，這次搶不到小費','#8fa3c4');if(m.by===st.id&&m.stole)gain(`砸中 ${who(m.id)}！搶到 $${fmt(m.stole)} 小費`,'#ffe17a');break;
    case 'chaos':if(!m._d&&m.by&&!m.why&&performance.now()<(st.slotHold||0)){setTimeout(()=>onMsg(Object.assign({},m,{_d:1})),1450);break}
    {if(m.sw)chatLine(`<span style="color:#ff9f43">🌪 小費大風吹：${who(m.sw[0])} 和 ${who(m.sw[1])} 的小費互換！</span>`);st.chaos={k:m.k,t:m.dur,end:performance.now()+m.dur*1000};const C=CHAOS[m.k];banner(`🌀 ${C[0]}<small>${C[1]}${m.by?'　（'+who(m.by)+(m.why==='miss'?' 插錯太多次引爆的）':' 拉霸抽到的）'):''}</small>`,3200);beep(300,.2,'sawtooth',.06);beep(450,.2,'sawtooth',.06,.15);beep(240,.3,'sawtooth',.06,.3);
      if(m.tp)for(const[id,x,z]of m.tp)if(id===st.id){me.x=clamp(x,-3,3);me.z=z;me.vx=me.vz=0}break}
    case 'done':if(!c)break;c.done=true;st.stats.cables=(st.stats.cables||0)+1;st.rows[m.r].done=true;st.bays[bayOf(m.r)].cnt=null;hideCable(c);mkRoute(m.r,false);rerank(c.bay);st.combo=m.combo;
      if(m.jack){const sh=st.bays[bayOf(m.r)].jackR===m.r;st.bays[bayOf(m.r)].jackR=-1;banner(sh?`🎉 大獎被 ${who(m.by)} 拿走了！<small>這條線收益 x${m.jm||5}，小費也入袋</small>`:`🎉 神秘大獎插孔！<small>${who(m.by)} 插中了這一區的隱藏大獎，這條線收益 x5</small>`,3000);sfx.bonus()}
      if(!(farBay(c.bay)&&m.by!==st.id&&!m.jack&&!m.urg))gain(`+${fmt(m.v)}　${who(m.by)}${m.jack?'　大獎 x'+(m.jm||5)+'！':''}${m.urg?'　急件 x'+UX()+'！':''}${m.thrown?'　飛插 x1.5':''}${m.relay?'　接力 x1.3':''}${m.sync?'　同步 x1.5':''}`,m.urg?'#ff9f43':c.type==='gold'?'#ffe17a':null);if(farBay(c.bay)&&m.by!==st.id){}else if(typeof m.by==='number')sfx.done();else beep(700,.05,'sine',.03);drawBay(c.bay);break;
    case 'role':{const o=st.players.get(m.id);if(o){o.role=m.r;renderPlayers();if(m.id===st.id){st.roleSaid=null;roleSay();sfx.buy()}else chatLine(`<span style="color:#8fa3c4">${o.name} 換成了 ${ROLE[m.r][0]} ${ROLE[m.r][1]}</span>`);renderShop()}break}
    case 'mis':st.mis={k:m.k,need:m.need,got:m.got,end:st.time+m.left,reward:m.reward};banner(`🎯 聯合任務：${MIS[m.k][0]}<small>${MIS[m.k][1]}　${m.need} 次・${Math.round(m.left)} 秒內完成，全隊獎金 $${fmt(m.reward)}</small>`,3600,1);beep(660,.1,'triangle',.06);beep(880,.14,'triangle',.06,.14);break;
    case 'misp':if(st.mis){st.mis.got=m.got;gain(`🎯 ${MIS[st.mis.k][0]} ${m.got}/${st.mis.need}`,'#7ae5ff')}break;
    case 'misend':st.mis=null;if(m.ok){banner(`🎯 任務完成！<small>${MIS[m.k][0]}：全隊獎金 +$${fmt(m.reward)}，每人都有小費</small>`,3000,1);chatLine(`<span style="color:#7ae582">🎯 聯合任務「${MIS[m.k][0]}」完成：+$${fmt(m.reward)}</span>`);sfx.bonus()}else{chatLine(`<span style="color:#8fa3c4">🎯 聯合任務「${MIS[m.k][0]}」沒有達成</span>`)}break;
    case 'knot':if(!c)break;c.knot=m.k;c.dirty=true;sfx.knot();if(m.k<=0)beep(880,.12,'triangle',.06);break;
    case 'reveal':if(!c)break;c.rev=true;styleCable(c);beep(900,.08,'sine',.04);break;
    case 'up':st.up[m.id]=m.lv;st.money=m.money;syncDrones(m.drones);sfx.buy();renderShop();
      chatLine(`<span style="color:#ffd166">${who(m.by)} 購買了 ${(UPS.find(u=>u.id===m.id)||{name:m.id}).name} Lv.${m.lv}</span>`);break;
    case 'chat':{const o=st.players.get(m.id);if(o)chatLine(`<b style="color:${PCOL[o.ci%PCOL.length]}">${o.name}</b>：${m.text}`);break}
    case 'ping':addPing(m);break;
    case 'pkt':setPacket(m.p);if(m.by!==undefined){gain(`幸運封包 +${fmt(m.v)}　${who(m.by)}`,'#7ae5ff');sfx.bonus()}else if(m.p){chatLine('<span style="color:#7ae5ff">機房裡出現了幸運封包！</span>');beep(1000,.2,'sine',.04)}break;
    case 'clear':{sfx.clear();st.bays[m.b].state='clear';drawBay(m.b);const txt=`${BN[m.b]} 區完成　${'★'.repeat(m.stars)}${'☆'.repeat(3-m.stars)}`+(m.perfect?'　零失誤 x'+m.pm:m.pm>1?'　失誤很少 x1.2':'');
      if(m.mvp&&m.mt>0&&st.players.size>1)chatLine(`<span style="color:#ffe17a">⭐ ${BN[m.b]} 區接最多線：${who(m.mvp)}（小費 +$${fmt(m.mt)}）</span>`);st.bays[m.b].gs=null;st.bays[m.b].jackR=-1;
      const nmOf=id=>st.players.has(id)?who(id):(m.board.find(x=>x[0]===id)||[])[4]||'?';
      if(m.clown)chatLine(`<span style="color:#ff9f43">🤡 ${BN[m.b]} 區失誤王：${nmOf(m.clown)}（插錯 ${m.cm} 次）${m.treat?'，請客！每位隊友 +$'+fmt(m.treat)+' 小費':''}</span>`);
      if(bayAt(me.z)!==m.b)chatLine(`<span style="color:#7ae582">✔ ${txt}　獎金 +$${fmt(m.bonus)}（10 秒內按 1／2 選合約${m.bonus?'、按 G／V 猜正反賭獎金':''}）</span>`);
      {const B=st.bays[m.b];B.offers=m.offers;B.picked=null;B.gambled=!m.bonus;st.lastClear={b:m.b,end:st.time+10};gain(`${txt}　+${fmt(m.bonus)}`,'#7ae582');
        const top=m.board.slice().sort((a,b)=>b[3]-a[3]),rowsH=top.map((x,i)=>`${i===0&&top.length>1?'🥇 ':''}${nmOf(x[0])}：接好 ${x[1]} 條・插錯 ${x[2]} 次・賺進 $${fmt(x[3])}`).join('<br>');
        B.clr={head:`${BN[m.b]} 區完成　${'★'.repeat(m.stars)}${'☆'.repeat(3-m.stars)}`,sub:(m.perfect?'零失誤 x'+m.pm+'　':m.pm>1?'失誤很少 x1.2　':'')+(m.late?'超過時限，這次沒有完成獎金':`用時 ${m.time} 秒　獎金 +$${fmt(m.bonus)}`),rows:rowsH,g:''};clearBanner(m.b,9600);break}}


    case 'zap':if(m.id===st.id){st.stun=1.4;st.hold=null;flash('#fff7b0');beep(90,.4,'sawtooth',.09);chatLine('<span style="color:#ffe17a">⚡ 被電到了！帶電線要先去牆上的黃色斷路器拉閘</span>')}else beep(90,.2,'sawtooth',.03);break;
    case 'power':st.pow=[m.off,m.cd];if(m.off>0){beep(160,.5,'square',.05);chatLine(`<span style="color:#ffe17a">${who(m.by)} 拉下了斷路器：10 秒內帶電線可以安全搬運</span>`)}else beep(320,.3,'square',.04);break;
    case 'urg':{const r=st.rows[m.r];if(r){chatLine(`<span style="color:#ff9f43">⚡ 急件！${BN[bayOf(m.r)]} 區「${labText(r.labL)}」插孔 36 秒內接好，收益 x${UX()}</span>`);beep(1400,.12,'square',.05);beep(1400,.12,'square',.05,.18)}break}
    case 'urgfail':if(!m.q)chatLine('<span style="color:#8fa3c4">急件逾時了</span>');break;
    case 'bugin':chatLine('<span style="color:#ff8a8a">🐛 有咬線蟲爬進機房了，對準牠按左鍵拍掉</span>');beep(180,.25,'square',.04);break;
    case 'chew':{const k=st.cables[m.c];if(k)chatLine(`<span style="color:#ff8a8a">🐛 蟲正在 ${BN[k.bay]} 區咬線的插頭，快去拍掉！</span>`);beep(200,.1,'square',.05);beep(200,.1,'square',.05,.15);break}
    case 'bugdead':gain(`除蟲 +${fmt(m.v)}　${who(m.by)}`,'#7ae582');sfx.bonus();break;
  }
}
function flash(col){const f=$('flash');f.style.transition='none';f.style.background=col;f.style.opacity=.8;setTimeout(()=>{f.style.transition='opacity .5s';f.style.opacity=0},90)}
let BUGG=null;
function mkBug(){
  if(!BUGG)BUGG={bm:new THREE.MeshStandardMaterial({color:0x2a1a12,roughness:.4,metalness:.5}),em:new THREE.MeshBasicMaterial({color:0xff3030}),b:new THREE.SphereGeometry(.2,12,8),h:new THREE.SphereGeometry(.11,10,8),e:new THREE.SphereGeometry(.035,6,6),l:new THREE.BoxGeometry(.26,.025,.03)};
  const g=new THREE.Group(),bm=BUGG.bm;
  const body=new THREE.Mesh(BUGG.b,bm);body.scale.set(1,.55,1.4);body.position.y=.16;body.castShadow=true;g.add(body);
  const head=new THREE.Mesh(BUGG.h,bm);head.position.set(0,.15,-.3);g.add(head);
  for(const s of[-1,1]){const eye=new THREE.Mesh(BUGG.e,BUGG.em);eye.position.set(s*.06,.19,-.38);g.add(eye);
    for(let i=0;i<3;i++){const leg=new THREE.Mesh(BUGG.l,bm);leg.position.set(s*.26,.1,-.15+i*.16);leg.rotation.z=-s*.5;g.add(leg)}}
  scene.add(g);return g;
}
function syncBugs(bs){
  const seen=new Set();
  for(const a of bs){seen.add(a[0]);let b=st.bugs.get(a[0]);if(!b){b={id:a[0],g:mkBug(),x:a[1],z:a[2],tx:a[1],tz:a[2],chew:0};st.bugs.set(a[0],b)}b.tx=a[1];b.tz=a[2];b.chew=a[3]}
  for(const [id,b] of st.bugs)if(!seen.has(id)){scene.remove(b.g);st.bugs.delete(id)}
}
function addPing(m){
  const o=st.players.get(m.id);const g=new THREE.Group();g.position.set(m.x,m.y,m.z);
  const col=new THREE.Color(o?PCOL[o.ci%PCOL.length]:'#fff');
  const r=new THREE.Mesh(new THREE.TorusGeometry(.25,.03,8,24),new THREE.MeshBasicMaterial({color:col}));r.rotation.x=Math.PI/2;g.add(r);
  const b=new THREE.Mesh(new THREE.CylinderGeometry(.03,.03,2.4,6),new THREE.MeshBasicMaterial({color:col,transparent:true,opacity:.6}));b.position.y=1.2;g.add(b);
  scene.add(g);st.pings.push({g,t:5});sfx.ping();
}

/* ================= 輸入 ================= */
const keys={};let locked=false,overlay='menu',chatting=false,dragLook=false;
function showOverlay(name){overlay=name;for(const id of['menu','pause','shop'])$(id).classList.toggle('show',id===name);if(name&&document.pointerLockElement)document.exitPointerLock()}
// 用原始滑鼠輸入（不受系統加速影響）；不支援時退回一般模式
function lock(){try{const r=canvas.requestPointerLock({unadjustedMovement:true});if(r&&r.catch)r.catch(()=>{try{const q=canvas.requestPointerLock();if(q&&q.catch)q.catch(()=>{})}catch(e){}})}catch(e){try{canvas.requestPointerLock()}catch(e2){}}}
let mAvg=0,sens=1;
document.addEventListener('pointerlockchange',()=>{locked=document.pointerLockElement===canvas;if(!locked&&st.joined&&!overlay&&!chatting)showOverlay('pause')});
canvas.addEventListener('mousedown',ev=>{if(!st.joined||overlay)return;if(!locked){lock();dragLook=true;return}if(ev.button===0)interact();else if(ev.button===2)throwIt()});
canvas.addEventListener('contextmenu',ev=>ev.preventDefault());
addEventListener('mouseup',()=>dragLook=false);
addEventListener('mousemove',ev=>{
  if(!st.joined||overlay||!(locked||dragLook))return;
  const dx=ev.movementX||0,dy=ev.movementY||0,mag=Math.hypot(dx,dy);
  // 瀏覽器在滑鼠鎖定時偶爾會回報異常巨大的位移，會讓視角瞬間甩走：這裡把它濾掉
  const spike=mag>500||(mag>90&&mag>mAvg*7+40);mAvg=mAvg*.8+Math.min(mag,150)*.2;if(spike)return;
  const mir=st.chaos&&st.chaos.k==='mirror'?-1:1;me.yaw-=dx*.0023*sens*mir;me.pitch=clamp(me.pitch-dy*.0023*sens*mir,-1.45,1.45)});
try{sens=+localStorage.getItem('tw3d.sens')||1}catch(e){}
$('sens').value=sens;$('sens').oninput=e=>{sens=+e.target.value;try{localStorage.setItem('tw3d.sens',sens)}catch(er){}};
addEventListener('keydown',ev=>{
  if(chatting){if(ev.key==='Enter'){const v=$('chatIn').value.trim();if(v)net({t:'chat',text:v});closeChat();lock()}else if(ev.key==='Escape')closeChat();return}
  if(!st.joined)return;
  if(ev.code==='Tab'){ev.preventDefault();if(overlay==='shop'){showOverlay(null);lock()}else if(!overlay||overlay==='pause'){renderShop();showOverlay('shop')}return}
  if(overlay){if(ev.code==='Escape'&&overlay==='shop'){showOverlay(null)}return}
  if(ev.repeat)return;
  keys[ev.code]=true;
  if(ev.code==='KeyE')interact();
  else if(ev.code==='KeyQ')scan();
  else if(ev.code==='Digit1'||ev.code==='Digit2'){const b=clearBay(),B=st.bays[b];if(B.state==='clear'&&B.offers&&!B.picked)net({t:'pick',b,i:ev.code==='Digit1'?0:1})}
  else if(ev.code==='KeyG'){const gb=backBay();if(gb>=0)net({t:'back',b:gb,side:1});else if(!betBusy()){const b=clearBay(),B=st.bays[b];if(B.state==='clear'&&!B.gambled)net({t:'gamble',b,call:1})}}
  else if(ev.code==='KeyV'){const gb=backBay();if(gb>=0)net({t:'back',b:gb,side:-1});else if(!betBusy()){const b=clearBay(),B=st.bays[b];if(B.state==='clear'&&!B.gambled)net({t:'gamble',b,call:-1})}}
  else if(ev.code==='KeyR')throwIt();
  else if(ev.code==='KeyF')ping();
  else if(ev.code==='KeyM'){st.mute=!st.mute;$('mute').checked=st.mute}
  else if(ev.code==='Enter'){ev.preventDefault();chatting=true;for(const k in keys)keys[k]=false;if(document.pointerLockElement)document.exitPointerLock();$('chatIn').style.display='block';$('chatIn').value='';$('chatIn').focus()}
  else if(ev.code==='Space')ev.preventDefault();
});
addEventListener('keyup',ev=>{keys[ev.code]=false});
addEventListener('blur',()=>{for(const k in keys)keys[k]=false});
// 合約與賭獎金要對哪一區：所在的區剛清完就用它，否則用最近一次清完的區（不必走回去）
function clearBay(){const b=bayAt(me.z);return st.bays[b].state==='clear'||!st.lastClear||st.time>st.lastClear.end?b:st.lastClear.b}
function closeChat(){chatting=false;$('chatIn').style.display='none';$('chatIn').blur()}
function enter(kind){
  const n=$('name').value.trim()||'工程師'+Math.floor(Math.random()*90+10);st.name=n;try{localStorage.setItem('tw3d.name',n)}catch(e){}$('err').style.display='none';
  if(kind==='join'){const code=$('code').value.trim().toUpperCase();if(code.length!==4)return showErr('請輸入 4 個字母的房間代碼。');connect({t:'join',code,name:n,uid})}
  else connect({t:kind,name:n,uid,save:loadSave(),pub:$('pub').checked});
}
if(P2P){$('quick').style.display='none';$('create').style.gridColumn='1/-1';const l=$('pub').closest('label');if(l)l.style.display='none'}
$('create').onclick=()=>enter('create');$('quick').onclick=()=>enter('quick');$('join').onclick=()=>enter('join');
$('code').addEventListener('keydown',ev=>{if(ev.key==='Enter')enter('join')});
{const r=new URLSearchParams(location.search).get('room');if(r){$('code').value=r.toUpperCase().slice(0,4);$('join').classList.remove('sec');$('create').classList.add('sec')}}
$('copy').onclick=()=>{const ok=()=>{$('copy').textContent='已複製！';setTimeout(()=>$('copy').textContent='複製邀請連結',1500)};if(navigator.clipboard)navigator.clipboard.writeText(st.invite).then(ok,()=>{})};

$('name').addEventListener('keydown',ev=>{if(ev.key==='Enter')enter($('code').value?'join':'create')});
try{$('name').value=localStorage.getItem('tw3d.name')||''}catch(e){}
$('resume').onclick=()=>{showOverlay(null);lock()};
$('shopClose').onclick=()=>{showOverlay(null);lock()};
$('mute').onchange=e=>st.mute=e.target.checked;
$('lowfx').onchange=e=>{lowfx=e.target.checked;renderer.shadowMap.enabled=!lowfx;spot.castShadow=!lowfx;renderer.setPixelRatio(lowfx?1:maxPR());composer.setPixelRatio(lowfx?1:maxPR());shDirty=true;resize()};

function renderShop(){
  $('shopMoney').textContent='$ '+fmt(st.money);
  const el=$('shopList');el.innerHTML='';
  if(st.players.size>=2){const h=document.createElement('div');h.style.cssText='grid-column:1/-1;font-weight:800;color:#7ae5ff';h.textContent='🎭 角色分工（多人專屬，隨時可以換，換完要等 10 秒）';el.appendChild(h);
    const w=document.createElement('div');w.style.cssText='grid-column:1/-1;display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px;margin-bottom:6px';const mine=myRole();for(const r in ROLE){const n=[...st.players.values()].filter(p=>p.role===r).length,b=document.createElement('button');b.className='up pk'+(r===mine?' max':'');if(r===mine)b.style.borderColor='#7ae582';b.innerHTML=`<div class="n">${ROLE[r][0]} ${ROLE[r][1]}<span>${n} 人</span></div><div class="d">${ROLE[r][2]}</div><div class="c">${r===mine?'✔ 你現在的角色':'換成這個'}</div>`;b.onclick=()=>{if(r!==mine)net({t:'role',role:r})};w.appendChild(b)}el.appendChild(w)}
  if(st.offer){const h=document.createElement('div');h.style.cssText='grid-column:1/-1;font-weight:800;color:#ffd166';h.textContent='🔧 機房改造：三選一（免費，全隊共用，選了不能換；每開一道閘門可以選一次）'+(st.players.size>1?'　多人：第一票投下後 8 秒內多數決，平手擲骰':'');el.appendChild(h);
    const w=document.createElement('div');w.style.cssText='grid-column:1/-1;display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px;margin-bottom:6px';st.offer.forEach((id,i)=>{const b=document.createElement('button');const multi=st.players.size>1,vc=st.pv?st.pv.v.filter(x=>x[1]===id).length:0,mine=!!st.pv&&st.pv.v.some(x=>x[0]===st.id&&x[1]===id);b.className='up pk';b.style.borderColor=mine?'#7ae582':'#ffd166';b.innerHTML=`<div class="n">${PERKS[id][0]}</div><div class="d">${PERKS[id][1]}</div><div class="c">${multi?(mine?'✔ 已投這一票':'投這一票')+(vc?`（${vc} 票）`:''):'選這個'}</div>`;b.onclick=()=>{if(performance.now()<(st.perkLock||0))return;net({t:'perk',id})};w.appendChild(b)});el.appendChild(w)}
  if(st.perks&&st.perks.length){const d=document.createElement('div');d.style.cssText='grid-column:1/-1;font-size:13px;color:#cfe0f5;line-height:1.7';d.innerHTML='<b style="color:#ffd166">已完成的改造</b><br>'+st.perks.map(id=>`${PERKS[id][0]}：${PERKS[id][1]}`).join('<br>');el.appendChild(d)}
  {const bs=[];for(let b=0;b<BAYS;b++)if(st.bays[b].open&&st.bays[b].lvl<4)bs.push(b);if(bs.length){const h=document.createElement('div');h.style.cssText='grid-column:1/-1;font-weight:800;color:#7ae5ff;margin-top:6px';h.textContent='🏗 外包升級：花錢讓一區直接升一級（只到等級 4；那一區現在的線堆會整批換掉）'+(st.players.size>1?'　多人：線堆已經開工的話，要再一人按同一顆才生效':'');el.appendChild(h);
    for(const b of bs){const B=st.bays[b],c=lvCost(b),busy=B.state!=='play',x=document.createElement('button');x.className='up'+(st.money<c||busy?' no':'');x.innerHTML=`<div class="n">${BN[b]} 區<span>Lv.${B.lvl} → ${B.lvl+1}</span></div><div class="d">通關需要六區都到等級 4</div><div class="c">${busy?'結算中，等下一批':'$ '+fmt(c)}</div>`;x.onclick=()=>net({t:'lvlup',b});el.appendChild(x)}}}
  {const h=document.createElement('div');h.style.cssText='grid-column:1/-1;font-weight:800;color:#7ae5ff;margin-top:6px';h.textContent='🛒 升級';el.appendChild(h)}
  for(const u of UPS){const l=lv(u.id),max=l>=u.max,c=upCost(u),need=u.id==='dspeed'&&!lv('drone')&&!has('union');
    const b=document.createElement('button');b.className='up'+(max?' max':(st.money<c||need)?' no':'');
    b.innerHTML=`<div class="n">${u.name}<span>Lv.${l}</span></div><div class="d">${u.desc}</div><div class="c">${max?'✔ 已滿級':need?'需要先有無人機':'$ '+fmt(c)}</div>`;
    b.onclick=()=>net({t:'buy',id:u.id});el.appendChild(b)}
  if(st.host&&st.players.size>1){const d=document.createElement('div');d.style.cssText='grid-column:1/-1;font-size:12px;color:#7d8eab';d.textContent='房主：在聊天輸入「/kick 名字」可以把搗亂的人請出房間';el.appendChild(d)}
  if(st.won&&st.host){const b=document.createElement('button');b.className='up';b.style.borderColor='#ffd166';b.innerHTML=`<div class="n">♻ 轉生（重新開張）<span>已轉生 ${st.pres} 次</span></div><div class="d">金錢、升級、各區進度全部歸零；之後所有收益永久再 +50%，各區的辨識規則也會錯開</div><div class="c">點兩下確認</div>`;
    b.ondblclick=()=>net({t:'prestige'});el.appendChild(b)}
}

/* ================= 互動 ================= */
const _o=new THREE.Vector3(),_d=new THREE.Vector3();
let aim=null;
function findAim(){
  camera.getWorldPosition(_o);camera.getWorldDirection(_d);
  let bs=1e9,k='',A=null,E2=0;
  const test=(x,y,z,rad,pri)=>{const vx=x-_o.x,vy=y-_o.y,vz=z-_o.z,t=vx*_d.x+vy*_d.y+vz*_d.z;if(t<.2||t>3.6)return false;const dist=Math.sqrt(Math.max(0,vx*vx+vy*vy+vz*vz-t*t));if(dist>rad)return false;const s=dist+t*.03-pri;if(s<bs){bs=s;return true}return false};
  if(st.packet&&test(st.packet.x,st.packet.y,st.packet.z,.4,1))k='pkt';
  for(const b of st.bugs.values())if(test(b.x,.18,b.z,.45,1)){k='bug';A=b.id}
  for(const br of breakers)if(test(br.x,br.y,br.z,.45,.5))k='breaker';
  for(let b=1;b<BAYS;b++)if(!st.bays[b].open&&st.bays[b-1].open&&test(0,1.5,zc(b)+7,1.7,-.5)){k='gate';A=b}
  if(!st.hold)for(const S of SLOTS)if((S.b===undefined||st.bays[S.b].open)&&test(S.x,S.y,S.z,.6,.3))k='slot';
  if(st.hold){const c=st.hold.c,reach=2.3+.25*lv('snap'),rad=.2+.02*lv('snap');
    for(let r=c.bay*CAP;r<c.bay*CAP+CAP;r++){const row=st.rows[r];if(!row||row.done)continue;
      for(let q=0;q<2;q++){const s=q?'R':'L';if(row[s]!==null)continue;const p=row['p'+s];if((p[0]-_o.x)*_d.x+(p[1]-_o.y)*_d.y+(p[2]-_o.z)*_d.z<=reach&&test(p[0],p[1],p[2],rad,.3)){k='port';A=r;E2=s}}}
    for(const bn of bins)if(test(bn.x,bn.y,bn.z,.55,.2))k='bin'}
  else{const cb=bayAt(me.z);
    // 只找伸手可及的區（所在的區和緊鄰的區）
    for(let b=Math.max(0,cb-1);b<=Math.min(BAYS-1,cb+1);b++){if(Math.abs(me.z-zc(b))>13.5)continue;
      for(let i=b*CAP;i<b*CAP+CAP;i++){const c=st.cables[i];if(!c||c.done)continue;
        if(c.knot>0){const j=c.knotIdx*3;if(test(c.p[j],c.p[j+1],c.p[j+2],.2,.1)){k='knot';A=c}}
        for(let e=0;e<2;e++){if(typeof c.held[e]==='number')continue;const j=(e?c.n-1:0)*3;if(test(c.p[j],c.p[j+1],c.p[j+2],.22,0)){k='end';A=c;E2=e}}}}}
  return k===''?null:k==='bug'?{k,id:A}:k==='gate'?{k,b:A}:k==='port'?{k,r:A,s:E2}:k==='knot'?{k,c:A}:k==='end'?{k,c:A,e:E2}:{k};
}
let aimC=null,aimE=-1;
function dropHeld(){if(!st.hold)return;const{c,e}=st.hold;st.hold=null;c.held[e]=null;c.awake=3;net({t:'rel',c:c.id,e,nodes:snapshot(c)});laterSnap(c);beep(240,.05,'triangle',.04)}
function interact(){
  if(st.state!=='play'||st.stun>0)return;
  if(aim&&aim.k==='pkt'&&st.packet){net({t:'pkt',id:st.packet.id});return}
  if(aim&&aim.k==='bug'){net({t:'bug',id:aim.id});beep(150,.08,'square',.06);return}
  if(aim&&aim.k==='gate'&&!st.hold){if(st.money>=BAY_COST[aim.b])net({t:'gate',b:aim.b});else sfx.bad();return}
  if(aim&&aim.k==='breaker'){if(st.pow[1]>0)beep(130,.1,'sawtooth',.04);else net({t:'breaker'});return}
  if(aim&&aim.k==='slot'){if(st.money<10||st.time<(st.slotT||0))sfx.bad();else{st.slotT=st.time+1;net({t:'slot'});beep(660,.06,'square',.05);beep(880,.06,'square',.05,.08);beep(1100,.06,'square',.05,.16)}return}
  if(st.hold&&aim&&aim.k==='port'){const{c,e}=st.hold,x=st.rows[aim.r]['m'+aim.s];if((x&&x.lockT>st.time)||st.pend>0){sfx.bad();return}
    let w=preWhy(c,e,aim.r,aim.s);if(!w&&st.rows[aim.r].key===c.key)w=whyInvalid(c,e,aim.r,aim.s);
    if(w){st.warn=w;st.warnT=2.2;sfx.bad();return}st.pend=.4;net({t:'plug',c:c.id,e,r:aim.r,s:aim.s});return}
  if(st.hold&&aim&&aim.k==='bin'){net({t:'bin',c:st.hold.c.id,e:st.hold.e});return}
  if(st.hold){dropHeld();return}
  if(!aim)return;
  if(aim.k==='knot')net({t:'knot',c:aim.c.id});
  else if(aim.k==='end')net({t:'grab',c:aim.c.id,e:aim.e});
}
function throwIt(){
  if(!st.hold||st.state!=='play'||st.stun>0)return;const{c,e}=st.hold;camera.getWorldDirection(_d);
  for(let j=0;j<8&&j<c.n;j++){const a=(e?c.n-1-j:j)*3,w=(1-j/8)/60;c.pp[a]=c.p[a]-_d.x*9*w;c.pp[a+1]=c.p[a+1]-(_d.y*9+2.5)*w;c.pp[a+2]=c.p[a+2]-_d.z*9*w}
  st.hold=null;c.held[e]=null;c.awake=3;st.thrown={c,e,t:2.2};net({t:'rel',c:c.id,e,nodes:snapshot(c),thrown:true});laterSnap(c);beep(500,.12,'triangle',.05);beep(300,.12,'triangle',.04,.06);
}
function scan(){if(st.scanCd>0)return;st.scanT=7;st.scanCd=20*Math.pow(.85,lv('scan'));sfx.scan()}
function ping(){camera.getWorldPosition(_o);camera.getWorldDirection(_d);let t=_d.y<-.05?Math.min(9,-_o.y/_d.y):6;net({t:'ping',x:_o.x+_d.x*t,y:Math.max(.05,_o.y+_d.y*t),z:_o.z+_d.z*t})}

/* ================= 主迴圈 ================= */
let last=performance.now(),acc=0,sendT=0,uiT=0,ledT=0,bob=0;
let slowT=0,fastT=0,qLevel=0;
function tick(now){
  requestAnimationFrame(tick);
  const raw=(now-last)/1000,dt=Math.min(.05,raw);last=now;st.time+=dt;
  if(st.joined)update(dt);else{const a=st.time*.12;camera.position.set(Math.sin(a)*2.5,2.2,Math.cos(a)*6);camera.rotation.set(0,0,0);camera.lookAt(0,1,0)}
  ambient(dt);
  if(lowfx)renderer.render(scene,camera);else composer.render();
  // 自動降畫質：持續掉幀時先降解析度，再關閉光暈與陰影
  if(st.joined&&!document.hidden&&raw<.5){if(raw>1/40)slowT+=raw;else slowT=Math.max(0,slowT-raw*.5);
    if(slowT>3&&qLevel<2){slowT=0;qLevel++;
      if(qLevel===1){renderer.setPixelRatio(1);composer.setPixelRatio(1);resize()}else{lowfx=true;$('lowfx').checked=true;renderer.shadowMap.enabled=false;spot.castShadow=false}
      chatLine('<span style="color:#8fa3c4">偵測到畫面不順，已自動調低畫質（可在 Esc 選單調整）</span>')}}
}
function update(dt){
  // --- 移動 ---
  const active=!overlay&&!chatting;
  if(st.stun>0)st.stun-=dt;
  if(st.chaos){st.chaos.t=(st.chaos.end-performance.now())/1000;if(st.chaos.t<=0)st.chaos=null}
  const ch=st.chaos?st.chaos.k:'';
  let f=0,s=0;if(active&&st.stun<=0){f=(keys.KeyW?1:0)-(keys.KeyS?1:0);s=(keys.KeyD?1:0)-(keys.KeyA?1:0);if(ch==='mirror'){f=-f;s=-s}}
  let sp=(keys.ShiftLeft||keys.ShiftRight?5.6:3.5)*(1+.08*lv('speed'));if(ch==='speed')sp*=1.9;
  if(st.hold&&st.hold.c.type==='heavy'&&st.hold.c.held[1-st.hold.e]===null)sp*=.5;
  {const L=Math.hypot(f,s)||1,sy=Math.sin(me.yaw),cy=Math.cos(me.yaw),mv=f||s,a=ch==='slip'?Math.min(1,dt*1.2):1;
    me.vx+=((mv?(-sy*f+cy*s)/L*sp:0)-me.vx)*a;me.vz+=((mv?(-cy*f-sy*s)/L*sp:0)-me.vz)*a;
    if(Math.abs(me.vx)+Math.abs(me.vz)>.01){const nx=me.x+me.vx*dt,nz=me.z+me.vz*dt,oz=me.z,d=deepest();
      me.x=nx;me.z=clamp(nz,(d<BAYS-1?zc(d+1)+8.3:ZMIN+.5),LZ-.6);
      if(inRack(me.z,6.15)&&Math.abs(me.x)>3.3){if(!inRack(oz,6.15))me.z=oz;else me.x=clamp(me.x,-3.3,3.3)}
      me.x=clamp(me.x,-5.05,5.05);if(me.z>LZ-1.6&&me.x<-2.1&&me.x>-3.4){if(oz<=LZ-1.59)me.z=LZ-1.6;else me.x=me.x>-2.75?-2.1:-3.4}if(me.y===0)bob+=dt*Math.hypot(me.vx,me.vz)*2.2}}
  if(active&&keys.Space&&me.y===0)me.vy=4.2;
  me.vy-=12*dt;me.y+=me.vy*dt;if(me.y<=0){me.y=0;me.vy=0}
  const ey=EYE+me.y+Math.sin(bob)*.025;
  camera.position.set(me.x,ey,me.z);camera.rotation.y=me.yaw;camera.rotation.x=me.pitch;
  handOf(me.x,ey,me.z,me.yaw,me.pitch,_myHand);
  glove.position.y=-.3+Math.sin(bob)*.008+(st.hold?.04:0);
  sendT-=dt;if(sendT<=0){sendT=1/15;net({t:'m',p:[+me.x.toFixed(2),+ey.toFixed(2),+me.z.toFixed(2),+me.yaw.toFixed(3),+me.pitch.toFixed(3)]})}
  // --- 其他玩家 / 無人機 ---
  const k=Math.min(1,dt*12);
  for(const o of st.players.values()){
    if(o.id===st.id){o.x=me.x;o.y=ey;o.z=me.z;o.yaw=me.yaw;o.pitch=me.pitch;continue}
    const mv=Math.abs(o.tx-o.x)+Math.abs(o.ty-o.y)+Math.abs(o.tz-o.z)>.004;
    o.x+=(o.tx-o.x)*k;o.y+=(o.ty-o.y)*k;o.z+=(o.tz-o.z)*k;o.pitch+=(o.tpitch-o.pitch)*k;
    let dy=o.tyaw-o.yaw;dy=Math.atan2(Math.sin(dy),Math.cos(dy));o.yaw+=dy*k;
    o.av.g.position.set(o.x,o.y-EYE,o.z);o.av.g.rotation.y=o.yaw;o.av.head.rotation.x=o.pitch;if((mv||Math.abs(dy)>.01)&&bayAt(o.z)===curBay)shDirty=true;
  }
  for(const d of st.drones){d.x+=(d.tx-d.x)*k;d.y+=(d.ty-d.y)*k;d.z+=(d.tz-d.z)*k;d.g.position.set(d.x,d.y+Math.sin(st.time*3+d.tx)*.03,d.z);for(const r of d.rot)r.rotation.y+=dt*40}
  // --- 手上的線 ---
  let valids=[],warn='';
  if(st.warnT>0){st.warnT-=dt;warn=st.warn}
  if(st.scanT<=0){st.scanFor=null;st.scanC=null}
  if(st.hold){
    const{c,e}=st.hold;st.pend-=dt;
    const H=st.bays[c.bay].heaps[c.heap];if(!c.rev&&Math.hypot(_myHand.x-H[0],_myHand.z-H[1])>H[2]+1.2){c.rev=true;styleCable(c);net({t:'reveal',c:c.id})}
    // 掃描器只給提示：亮起的插孔裡有一半是對的
    if(st.scanT>0){const sk=c.id+'|'+c.row;if(st.scanFor!==sk){st.scanFor=sk;st.scanC=st.scanC||{};if(st.scanC[sk])st.scanSet=st.scanC[sk];else{const ok=[],no=[];
        // 以「整排」為單位：對的那幾排，加上同樣數量的錯排
        for(let r=c.bay*CAP;r<c.bay*CAP+CAP;r++){const row=st.rows[r];if(!row||row.done)continue;const ms=['L','R'].filter(s=>row[s]===null).map(s=>row['m'+s]);
          if(row.key===c.key&&(c.row===null?row.cable===null:c.row===r))ok.push(ms);else if(row.cable===null)no.push(ms)}
        no.sort(()=>Math.random()-.5);st.scanSet=st.scanC[sk]=ok.length?ok.concat(no.slice(0,ok.length)).flat():[]}}
      valids=st.scanSet}
    // 另一端已經插好的線：直接亮出同一排的另一個插孔（辨識已經做完了，省掉找孔的時間）
    else if(c.row!==null){const row=st.rows[c.row];if(row&&!row.done){const m2=row[row.L===null?'mL':'mR'];if(m2)valids=[m2]}}
    if(Math.abs(me.z-zc(c.bay))>8.6){st.warn=`這條線屬於 ${BN[c.bay]} 區，帶不出去`;st.warnT=2.5;dropHeld()}
  }
  if(st.thrown){const{c,e}=st.thrown;st.thrown.t-=dt;st.pend-=dt;
    if(!st.thrown.bonk){const i=(e?c.n-1:0)*3;for(const o of st.players.values())if(o.id!==st.id&&Math.hypot(c.p[i]-o.x,c.p[i+2]-o.z)<.55&&c.p[i+1]>.5){st.thrown.bonk=true;net({t:'bonk',id:o.id});break}}
    if(st.thrown.t<=0||c.done||c.held[e]!==null||c.plug[e])st.thrown=null;
    else if(st.pend<=0&&st.thrown.t<1.9&&!st.thrown.sent){const i=(e?c.n-1:0)*3;_v.set(c.p[i],c.p[i+1],c.p[i+2]);
      // 拋出的插頭只會插進離它最近的插孔（半徑固定），插錯一樣算失誤
      let br=-1,bsd='L',bd=.42;for(let r=c.bay*CAP;r<c.bay*CAP+CAP;r++)if(st.rows[r])for(const s of['L','R']){const d=portPos(r,s,_v2).distanceTo(_v);if(d<bd&&!preWhy(c,e,r,s)&&!(st.rows[r]['m'+s].lockT>st.time)){bd=d;br=r;bsd=s}}
      if(br>=0){st.pend=.6;st.thrown.sent=true;net({t:'plug',c:c.id,e,r:br,s:bsd});st.thrown.t=Math.min(st.thrown.t,.3)}}}
  const ur=st.urgent?st.rows[st.urgent[0]]:null,ap=aim&&aim.k==='port'?st.rows[aim.r]:null;
  // 插孔的光效：只處理畫面上有的區
  for(let b=0;b<BAYS;b++){const B=st.bays[b];if(!B.att||!B.frames)continue;
    for(let r=b*CAP;r<b*CAP+CAP;r++){const row=st.rows[r];if(!row)continue;
      for(let q=0;q<2;q++){const s=q?'R':'L',m=row['m'+s];if(!m)continue;
        const jk=B.jackR===r&&!row.done&&row[s]===null;if(jk){if(!m.jk){m.jk=true;m.bc0=m.beam.material.color.getHex()}m.beam.material.color.setHex(Math.sin(st.time*9)>0?0xffffff:0xffb300)}else if(m.jk){m.jk=false;m.beam.material.color.setHex(m.bc0)}const u=row===ur&&!row.done&&row[s]===null,on=(row[s]===null&&!row.done&&valids.includes(m))||u||jk,lk=m.lockT>st.time&&!row.done,hot=row===ap&&aim.s===s;
        if(m.beam.visible!==on)m.beam.visible=on;
        if(on){const w=jk?3.4:u?2.2:1;m.beam.material.opacity=jk?.55+.4*Math.sin(st.time*18):u?.35+.3*Math.sin(st.time*12):.25+.2*Math.sin(st.time*6);m.beam.scale.set(w,1,w)}
        if(hot!==m.hot){m.hot=hot;plateQuad(B,m.j,hot?1.3:1)}
        portGlow(m,row.done?2.2:lk?2.5:hot?2:on?1.2+Math.sin(st.time*8)*.6:(row[s]!==null?1.1:.35),lk)}}}
  for(const b of st.bugs.values()){const dx=b.tx-b.x,dz=b.tz-b.z;b.x+=dx*k;b.z+=dz*k;if(dx*dx+dz*dz>1e-4)b.g.rotation.y=Math.atan2(-dx,-dz);b.g.position.set(b.x,b.chew?Math.abs(Math.sin(st.time*20))*.04:0,b.z)}
  // --- 線的物理（固定步長）：只算醒著的線 ---
  acc=Math.min(acc+dt,.05);
  while(acc>=1/60){acc-=1/60;for(const c of st.cables){if(!c||c.done)continue;if(c.held[0]!==null||c.held[1]!==null)c.awake=2;if(c.awake>0||c.target){c.blocked=isBlocked(c);simCable(c);c.awake-=1/60;c.dirty=true}}}
  if(st.scanT>0)st.scanT-=dt;if(st.scanCd>0)st.scanCd-=dt;
  // 線的外觀：纏繞／帶電提示、標籤。只處理畫面上有的區，標籤只在走近時顯示
  {const scanning=st.scanT>0,hc=st.hold?st.hold.c:null,live=st.pow[0]<=0;
  for(let b=0;b<BAYS;b++){const B=st.bays[b];if(!B.att)continue;const dT=Math.abs(me.z-zc(b)),nearT=dT<13,tf=Math.min(1,(13-dT)/2.5);
    for(let i=b*CAP;i<b*CAP+CAP;i++){const c=st.cables[i];if(!c||c.done)continue;c.blocked=isBlocked(c);
      const fl=!!(hc&&hc.blocked&&hc.blk.includes(c.id)&&blocking(c));
      if(fl){c.mat.emissive.setHex(0xffffff);c.mat.emissiveIntensity=1+Math.sin(st.time*10)*.7;c.flash=true}
      else if(c.flash){c.flash=false;styleCable(c)}
      else if(c.type==='live'&&c.rev){c.mat.emissive.setHex(0xfff06a);c.mat.emissiveIntensity=live?.9+Math.sin(st.time*14+c.id)*.8:.05}
      if(c.dirty){updateCableVisual(c);c.dirty=false}
      const w=c.rev&&tagWide(c.tagS);
      for(let e=0;e<2;e++){const t=c.tag[e],on=c.tagOn[e]&&nearT;if(t.visible!==on)t.visible=on;if(!on)continue;
        // 準星對著的那個標籤放大並畫在最上層，疊在一起時掃過去就能一個一個看
        const foc=!scanning&&aimC===c&&aimE===e,top=scanning||foc;
        if(t.material.depthTest===top){t.material.depthTest=!top}t.renderOrder=foc?20:scanning?10:0;
        const sc=(scanning?.32+.05*Math.sin(st.time*8):foc?.3:.19)*tf;t.scale.set(w?sc*2.6:sc,w?sc*1.08:sc,1);t.material.opacity=c.blocked&&!foc?.45:1}}}}
  // --- 準星 ---
  aim=findAim();
  {const nc=aim&&aim.k==='end'?aim.c:null,ne=nc?aim.e:-1;
    if(nc!==aimC||ne!==aimE){if(aimC&&!aimC.done&&st.cables[aimC.id]===aimC){aimC.plugM[aimE].scale.setScalar(1);setTip(aimC,aimE)}aimC=nc;aimE=ne;if(nc){nc.plugM[ne].scale.setScalar(1.5);setTip(nc,ne)}}}
  // --- 走線動畫 ---
  for(const rt of st.routes){if(!st.bays[rt.bay].att)continue;if(rt.t<1){rt.t=Math.min(1,rt.t+dt*1.2);rt.mesh.geometry.setDrawRange(0,Math.floor(rt.total*rt.t/36)*36)}
    rt.curve.getPointAt((st.time*.25+rt.off)%1,rt.pulse.position);rt.pulse.visible=rt.t>=1}
  if(pktMesh&&pktMesh.visible){pktMesh.rotation.y+=dt*1.5;pktMesh.position.y=st.packet.y+Math.sin(st.time*2)*.15}
  for(let i=st.pings.length-1;i>=0;i--){const p=st.pings[i];p.t-=dt;p.g.children[0].scale.setScalar(1+Math.sin(st.time*8)*.2);if(p.t<=0){scene.remove(p.g);p.g.traverse(o=>{if(o.geometry&&!o.isSprite)o.geometry.dispose();if(o.material){if(o.material.map)o.material.map.dispose();o.material.dispose()}});st.pings.splice(i,1)}}
  // --- HUD ---
  uiT-=dt;if(uiT<=0){uiT=.1;hud(warn)}
}
// HUD 元素的快取：內容沒變就不重寫 DOM
const _ec={};
const E=id=>_ec[id]||(_ec[id]={el:$(id),h:null,t:null,set innerHTML(v){if(v!==this.h){this.h=v;this.t=null;this.el.innerHTML=v}},set textContent(v){if(v!==this.t){this.t=v;this.h=null;this.el.textContent=v}}});
function hud(warn){
  E('money').textContent='$ '+fmt(st.money);
  const cur=bayAt(me.z),B=st.bays[cur],[n,done]=bayCount(cur),pc=Math.max(st.players.size,B.pc||0),team=pc<=1?1.25:.66*Math.pow(2/pc,.9),np=st.players.size,inBay=b=>{let k=0;for(const p of st.players.values())if(bayAt(p.id===st.id?me.z:p.av?p.av.g.position.z:99)===b)k++;return k},here=inBay(cur),sq=np<3?1:here<=2?1.3:2/here;st.crowd=np>=3&&here>2;st.inBay=inBay;
  if(B.open&&st.lastBay!==cur&&Math.abs(me.z-zc(cur))<6.2&&(st.lastBay=cur,!st.seen.has(cur+B.proto))){st.seen.add(cur+B.proto);banner(`<span style="color:${ACC[cur]}">${BN[cur]} 區</span>　${PROTO[B.proto]}<small>${PHELP[B.proto]}</small>`,3000)}
  E('mult').textContent=`這一區每條 ≈ ${fmt(B.val*Math.pow(1.25,lv('value'))*team*sq*(1+.5*st.pres))}`+(st.pres?`　轉生 ${st.pres} 次`:'')+(np>=3?(sq>1?'　🤝 小組加成 x1.3':`　⚠ 這一區擠了 ${here} 人：收益只剩 x${sq.toFixed(2)}`):pc>1?`　${pc} 人分工`:'　含單人津貼');
  E('room').innerHTML=`<span style="color:${ACC[cur]}">${BN[cur]} 區</span>・${PROTO[B.proto]||''}・等級 ${B.lvl}`+(B.con&&B.con!=='none'?`・合約「${CONN[B.con][0]}」`:'')+(st.hot===cur?'　🔥熱區':'')+(!st.won&&B.lvl<4&&cur<BAYS-1&&st.bays.every(x=>x.open)?'　⏫ 收尾加班：升到等級 4 前照最深區的單價算':'');
  E('wave').textContent=B.state==='clear'?((B.offers&&!B.picked?`選合約 [1] ${CONN[B.offers[0]][0]}　[2] ${CONN[B.offers[1]][0]}　`:B.picked?`下一批合約「${CONN[B.picked][0]}」　`:'')+(B.gambled?'':'[G]／[V] 猜正反')+(st.lastClear&&st.lastClear.b===cur&&st.time<st.lastClear.end?`　剩 ${Math.ceil(st.lastClear.end-st.time)} 秒`:'')||'下一批線堆馬上送到…'):`已接好 ${done} / ${n}`;
  $('prog').style.width=(n?done/n*100:0)+'%';
  {const t=st.bt[cur]||0,stars=t<=B.par[0]?3:t<=B.par[1]?2:1,left=stars===3?B.par[0]-t:stars===2?B.par[1]-t:0;
    E('timer').innerHTML=(B.state==='clear'?'':`⏱ ${Math.floor(t/60)}:${String(Math.floor(t%60)).padStart(2,'0')}　<span style="color:#ffd166">${'★'.repeat(stars)}${'☆'.repeat(3-stars)}</span>`+(t===0?'　拿起第一條線才開始計時':left>0?`　${Math.ceil(left)} 秒後少一顆星`:''))
      +`<br><span style="color:#cfe0f5">規則：${PHELP[B.proto]||''}</span>`+(B.proto==='shift'&&B.rk>0?`　<b style="color:${B.rk<=6?'#ff5d6c':'#ff9f43'}">${Math.ceil(B.rk)} 秒後更換</b>`:'')
      +(MODS[B.mod]?`<br>狀況：${MODS[B.mod]}`:'')+(B.con==='timed'&&B.state!=='clear'?`<br><b style="color:${B.par[1]-t<20?'#ff5d6c':'#ff9f43'}">限時合約：${Math.max(0,Math.ceil(B.par[1]-t))} 秒內清完才有完成獎金</b>`:'')+(st.lastClear&&st.time<st.lastClear.end&&st.lastClear.b!==cur?`<br><b style="color:#ffd166">📜 ${BN[st.lastClear.b]} 區完成：按 1／2 選合約${st.bays[st.lastClear.b].gambled?'':'、G／V 猜正反賭獎金'}（${Math.ceil(st.lastClear.end-st.time)} 秒）</b>`:'')+(()=>{const gb=openBet();if(gb<0)return'';const s=st.bays[gb].gs,hf=Math.floor(myTips()/2);return`<br><b style="color:#ffd166;font-size:15px">🎲 ${s.nm||who(s.by)} 賭 ${BN[gb]} 區獎金：${hf>=1?`[G] 跟注　[V] 唱衰（押小費 $${fmt(hf)}）`:'你還沒有小費可以押'}　${Math.max(0,Math.ceil(s.end-st.time))} 秒</b>`})()+(st.offer?(st.pv&&st.time<st.pv.end?`<br><b style="color:#ffd166;font-size:15px">🔧 改造投票中：按 Tab 投票（${Math.ceil(st.pv.end-st.time)} 秒）</b>`:'<br><b style="color:#ffd166">🔧 有機房改造可以選：按 Tab 開商店</b>'):'')+(st.mis&&st.time<st.mis.end?`<br><b style="color:#7ae5ff;font-size:15px">🎯 ${MIS[st.mis.k][0]} ${st.mis.got}/${st.mis.need}　${Math.ceil(st.mis.end-st.time)} 秒　$${fmt(st.mis.reward)}</b><br><span style="color:#7ae5ff">${MIS[st.mis.k][1]}</span>`:'')+(st.crowd?'<br><b style="color:#ff9f43">🤝 太擠了：一區超過 2 人收益會被稀釋。兩人一組分頭去別區，收益 x1.3</b>':'')+(st.chaos?`<br><b style="color:#ff9f43">🌀 ${CHAOS[st.chaos.k][0]} ${Math.ceil(st.chaos.t)} 秒</b>`:'');
    let z='',g3=0;for(let b=0;b<BAYS;b++){const X=st.bays[b];if(X.open&&X.lvl>=4)g3++}
    for(let b=0;b<BAYS;b++){const X=st.bays[b];if(X.open){const[nn,dd]=bayCount(b);z+=`<span style="white-space:nowrap"><span style="color:${ACC[b]};${b===cur?'font-weight:800;text-decoration:underline':''}">${BN[b]}</span>${st.hot===b?'🔥':''} Lv${X.lvl} ${X.state==='clear'?'✔':dd+'/'+nn}${st.players.size>=3?(k=>k?` <span style="color:${k>2?'#ff9f43':'#8fa3c4'}">👤${k}</span>`:'')(st.inBay?st.inBay(b):0):''}</span>　`}
      else{z+=`<span style="color:${st.money>=BAY_COST[b]?'#7ae582':'#8fa3c4'}">🔒 ${BN[b]} 區 $${fmt(BAY_COST[b])}</span>`;break}}
    E('zones').innerHTML=z+`<br>${st.won?'🌐 全球連線已恢復（無盡模式）':`目標：六區都升到等級 4（${g3}/6）`}`;
    const u=$('urgent'),ur=st.urgent&&st.rows[st.urgent[0]],jb=st.bays[bayAt(me.z)],jr=jb&&jb.jackR>=0&&st.rows[jb.jackR],ps=[];if(ur)ps.push(`⚡ 急件 x${UX()}：${BN[bayOf(st.urgent[0])]} 區「${labText(ur.labL)}」插孔　剩 ${Math.ceil(st.urgent[1])} 秒`);if(jr&&!jr.done)ps.push(`💰 大獎插孔（閃爍的粗光柱）：「${labText(jr.labL)}${jr.labR!==jr.labL?' → '+labText(jr.labR):''}」先接上的人收益 x${JX()+Math.min(8,Math.max(5,8-Math.floor(Math.max(0,performance.now()-(jb.jackT0||0)-6000)/4000)))}（拖越久越少），插錯就爆掉`);if(ps.length){const t=ps.join('\n');u.style.display='block';if(u.textContent!==t)u.textContent=t}else u.style.display='none'
    E('power').textContent=st.pow[0]>0?`⚡ 已斷電 ${Math.ceil(st.pow[0])} 秒：帶電線可以安全搬運`:'';}
  const cb=$('combo');if(st.combo>1){cb.style.display='block';const mult=Math.min(1+(.1+.015*lv('ccap'))*st.combo,comboCap());E('comboTxt').textContent=`連擊 ${st.combo}　x${mult.toFixed(1)}`;$('comboBar').style.width=clamp(st.comboT/(9+lv('ctime')+(st.players.size<=1?5:0)+(has('tempo')?4:0)),0,1)*100+'%'}else cb.style.display='none';
  E('scan').textContent=st.scanT>0?`掃描中 ${st.scanT.toFixed(0)}s`:st.scanCd>0?`掃描器冷卻 ${st.scanCd.toFixed(0)}s`:'掃描器就緒 [Q]';
  if(overlay==='shop')$('shopMoney').textContent='$ '+fmt(st.money);
  let p='',w=false;
  if(st.stun>0){p='⚡ 被電到了…';w=true}
  else if(warn&&!st.hold){p='✖ '+warn;w=true}
  else if(aim&&aim.k==='bug')p='[左鍵] 拍掉咬線蟲';
  else if(aim&&aim.k==='breaker')p=st.pow[1]>0?`斷路器冷卻中 ${Math.ceil(st.pow[1])} 秒`:'[左鍵] 拉下斷路器（10 秒內帶電線可以安全搬運）';
  else if(aim&&aim.k==='slot')p=st.money<10?'拉霸機：錢太少了，先去賺一點':st.time<(st.slotT||0)?`拉霸機冷卻中 ${Math.ceil(st.slotT-st.time)} 秒`:`[左鍵] 拉霸：花全隊錢包的 10%（$${fmt(st.money*.1)}）。約六成拿不回來，其餘 x2／x3／x10；其中一成會引發混亂事件，還扣你 20% 小費`;
  else if(st.hold){const c=st.hold.c,tg=c.rev?`〔${tagText(c.tagS)}〕`:'〔？〕';
    if(c.blocked){p='✖ 這條線被閃白光的線壓住了：先把上面那幾條拿起來一次，就不再壓住';w=true}else if(warn){p='✖ '+warn;w=true}
    else if(aim&&aim.k==='port'){const row=st.rows[aim.r],x=row['m'+aim.s];if(x&&x.lockT>st.time){p='這個插孔短路了，等幾秒';w=true}else p=`[左鍵] 把 ${tg} 插進「${labText(row['lab'+aim.s])}」插孔　（插錯會罰錢、連擊歸零）`}
    else if(aim&&aim.k==='bin')p=`[左鍵] 把 ${tg} 丟進回收桶（只有對不上任何插孔的壞線才能丟，丟錯算失誤）`;
    else p=`拿著 ${tg}${c.type==='heavy'?'（重型線）':''}${c.type==='dud'&&myRole()==='scan'?'（⚠ 壞線：丟回收桶）':''}　→ 找到對應的插孔，對準它按左鍵　·　[左鍵] 放下　[右鍵] 拋出`+(st.scanT>0?(st.scanSet&&st.scanSet.length?'　掃描中：亮起的插孔不一定對，還是要核對標籤':'　掃描結果：沒有任何插孔對得上這條線'):'')}
  else if(aim&&aim.k==='gate'){const k=BAY_COST[aim.b];p=st.money>=k?`[左鍵] 花 $${fmt(k)} 解鎖 ${BN[aim.b]} 區`:`解鎖 ${BN[aim.b]} 區需要 $${fmt(k)}（還差 $${fmt(k-st.money)}）`;w=st.money<k}
  else if(aim){if(aim.k==='pkt')p='[左鍵] 領取幸運封包';else if(aim.k==='knot')p=`[左鍵] 解開繩結（還剩 ${aim.c.knot} 下）`;
    else if(aim.k==='end'){const c=aim.c,nm=c.rev?`〔${tagText(c.tagS)}〕`:'灰塵',tp={gold:'（黃金線 x5）',heavy:'（重型線 x3，一個人拿會走很慢）',live:st.pow[0]>0?'（帶電線 x3，已斷電）':myRole()==='fix'?'（帶電線 x3，維修員可以直接拿）':'（帶電線 x3！先去拉斷路器）',dud:myRole()==='scan'?'（⚠ 壞線：拿去丟回收桶）':'',knot:'（打結線 x2）'}[c.type]||'';
      p=typeof c.held[aim.e]==='string'?'[左鍵] 從無人機手上接過來':c.plug[aim.e]?'[左鍵] 拔下這個插頭':c.blocked?`${nm}線被壓住了，先把壓在上面（閃白光）的線拿起來一次${tp}`:`[左鍵] 拿起${nm}線${tp}`}}
  {const ch=$('chip');if(st.hold){const c=st.hold.c,t=c.tagS;ch.style.display='block';ch.textContent='手上：'+(c.rev?tagText(t):'？（拉出線堆才看得到）');ch.style.borderColor=c.rev&&(t[0]==='c'||t[0]==='t')?COLORS[+t.slice(1)]:'#8fa3c4'}else ch.style.display='none'}
  E('prompt').textContent=p;$('prompt').classList.toggle('warn',w);$('cross').classList.toggle('hot',!!aim&&(!st.hold||aim.k==='port'||aim.k==='bin'));
  const nx=deepest()+1,sc=st.stats.cables||0;
  E('hint').textContent=st.hold?(st.hold.t!==undefined&&st.time-st.hold.t>15?'找不到對應的插孔？它可能是壞線：拿去丟進這一區的「♻ 壞線回收桶」':''):aim?'':sc<1?'走到線堆旁，對準帶標籤的插頭按左鍵拿起來':sc<3?'看清楚標籤，找到對應的插孔，對準它按左鍵；另一端接同一排的另一側':nx<BAYS&&st.money>=BAY_COST[nx]?`錢夠了！往機房深處走，打開 ${BN[nx]} 區的閘門`:sc<8?'按 Tab 開商店買升級；大門旁邊有拉霸機可以賭一把':'';
}
const bayI=[0,0,0,0,0,0];
function ambient(dt){
  const cur=bayAt(me.z),off=st.joined&&st.pow[0]>0,cdark=!!(st.joined&&st.chaos&&st.chaos.k==='dark');
  // 只有所在的區的線需要投影
  if(cur!==curBay){curBay=cur;shDirty=true;for(const c of st.cables)if(c){const on=c.bay===cur;c.mesh.castShadow=c.knotM.castShadow=c.plugM[0].castShadow=c.plugM[1].castShadow=on}}
  for(let b=0;b<BAYS;b++){const B=st.bays[b],cn=bayCount(b),n=cn[0],d=cn[1],lit=st.joined?B.open:b===0;
    const p=st.joined?(n?d/n:1):.6,dark=(B.mod==='blackout'&&B.open)||cdark,lm=(lit?1:0)*(dark?.05:off?.3:1);
    bayI[b]+=((6.5+p*4)*lm-bayI[b])*dt*3;
    lightMats[b].emissiveIntensity+=((.15+p*2.2)*lm-lightMats[b].emissiveIntensity)*dt*3;
    // 太遠的區（霧裡看不清楚）整個從場景拿掉，走近再放回來
    if(B.g){const near=Math.abs(me.z-zc(b))<38;if(near!==B.att){B.att=near;if(near)scene.add(B.g);else scene.remove(B.g)}}
    if(gates[b]){const g=gates[b];g.sh.position.y+=((B.open?HH+1.6:(HH-.4)/2)-g.sh.position.y)*Math.min(1,dt*2.5);g.sign.visible=!B.open}}
  // 三盞區域燈跟著玩家：照最近的三個位置（-1 是大廳），離得越遠越暗，換位置時剛好是全暗所以看不出跳動
  {const f=-me.z/BAY_LEN,base=clamp(Math.round(f)-1,-1,BAYS-3);
    for(let i=base;i<base+3;i++){const L=bayLights[(i+3)%3];
      if(L.bi!==i){L.bi=i;L.position.z=i<0?8.8:zc(i);L.color.setHex(i<0?0xffe2b8:THEMES[i][1])}
      L.intensity=(i<0?(cdark?.4:7):bayI[i])*clamp((1.5-Math.abs(f-i))/.36,0,1)}}
  const CB=st.bays[cur],dark=st.joined&&((CB.open&&CB.mod==='blackout')||cdark);
  hemi.intensity+=((dark?.15:off?.7:1.5)-hemi.intensity)*dt*3;headlamp.intensity=dark?22:0;
  const H=CB.heaps[0];spot.position.set(H[0],3.5,H[1]);spot.target.position.set(H[0],0,H[1]);spot.intensity=dark?8:55;
  breakerMat.color.setHex(st.pow[0]>0?0xffd166:st.pow[1]>0?0xff3030:0x39ff7a);
  for(const f of fans)f.rotateY(dt*6);
  if(st.slotKnob){const k=clamp((st.time-(st.leverT===undefined?-9:st.leverT))/.7,0,1);st.slotKnob.position.y=1.66-.46*Math.sin(k*Math.PI)}
  ledT-=dt;if(ledT<=0&&ledMesh){ledT=.1;for(let i=0;i<40;i++){const j=Math.floor(Math.random()*ledCount),on=Math.random()<.6;
    ledMesh.setColorAt(j,tmpC.setHex(on?(Math.random()<.85?0x39ff7a:0xffc94a):(Math.random()<.5?0x5a0d0d:0x0c1a12)))}ledMesh.instanceColor.needsUpdate=true}
  if(shDirty||(shT-=dt)<=0){renderer.shadowMap.needsUpdate=true;shDirty=false;shT=.5}
}
requestAnimationFrame(tick);
// 效能量測：連跑 n 幀，回傳每幀繪製次數、三角形數、耗時（含等 GPU 畫完）
function perf(n=60){const gl=renderer.getContext(),I=renderer.info;I.autoReset=false;I.reset();const t0=performance.now();let tu=0;
  for(let i=0;i<n;i++){const a=performance.now();st.time+=1/60;if(st.joined)update(1/60);ambient(1/60);tu+=performance.now()-a;if(lowfx)renderer.render(scene,camera);else composer.render()}
  gl.finish();const ms=(performance.now()-t0)/n,r={calls:Math.round(I.render.calls/n),tris:Math.round(I.render.triangles/n),ms:+ms.toFixed(2),updMs:+(tu/n).toFixed(3),geo:I.memory.geometries,tex:I.memory.textures,progs:I.programs.length};I.autoReset=true;return r}
if(/[?&]debug\b/.test(location.search))window.__dbg={perf,st,me,net,interact,scan,camera,get aim(){return aim},hand:_myHand,portPos};
