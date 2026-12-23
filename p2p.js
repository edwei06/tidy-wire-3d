// 點對點連線：房主的瀏覽器當主機（host-worker.js），其他玩家用 WebRTC 直接連到房主。
// HostLink / JoinLink 的介面和 WebSocket 一樣（readyState、send、close、onopen、onmessage、onclose、onerror），
// 所以遊戲本體不需要知道自己連的是專用伺服器還是房主。
const PEER_SRC='https://cdn.jsdelivr.net/npm/peerjs@1.5.4/dist/peerjs.min.js';
const PFX='tidywire3d-v1-',CHUNK=12000,MAXMSG=65536;
let lib=null;
function loadPeer(){
  return lib||(lib=new Promise((res,rej)=>{
    if(window.Peer)return res(window.Peer);
    const s=document.createElement('script');s.src=PEER_SRC;s.crossOrigin='anonymous';
    s.onload=()=>window.Peer?res(window.Peer):(lib=null,rej(new Error('peer')));
    s.onerror=()=>{lib=null;s.remove();rej(new Error('load'))};
    document.head.appendChild(s);
  }));
}
// 資料通道單則訊息有大小上限：長訊息切成幾段（C…C…E），短訊息一段（F）
function sendFramed(c,s){
  try{
    if(s.length<=CHUNK)return c.send('F'+s);
    for(let i=0;i<s.length;i+=CHUNK)c.send((i+CHUNK>=s.length?'E':'C')+s.slice(i,i+CHUNK));
  }catch(e){}
}
function reader(max,cb){
  let buf='';
  return d=>{
    if(typeof d!=='string'||!d)return;
    const k=d[0],body=d.slice(1);
    if(k==='F'){buf='';cb(body)}
    else if(k==='C'||k==='E'){buf+=body;if(buf.length>max){buf='';return}if(k==='E'){const s=buf;buf='';cb(s)}}
  };
}
class Link{
  constructor(){this.readyState=0;this.onopen=this.onmessage=this.onclose=this.onerror=null}
  _open(){if(this.readyState!==0)return;this.readyState=1;if(this.onopen)this.onopen()}
  _msg(d){if(this.readyState===1&&this.onmessage)this.onmessage({data:d})}
  _err(msg){if(this.onerror)this.onerror({msg})}
  _close(){if(this.readyState===3)return;this.readyState=3;this._clean();if(this.onclose)this.onclose()}
  close(){this._close()}
  _clean(){}
}

export class HostLink extends Link{
  // note(kind)：'ok' 朋友可以加入了、'lost' 連不上配對服務、'taken' 房號被占用
  constructor(note){
    super();this.note=note||(()=>{});this.next=1;this.peers=new Map();this.peer=null;this.code='';
    const w=this.w=new Worker(new URL('host-worker.js',import.meta.url));
    w.onerror=()=>{this._err('房間啟動失敗，請重新整理後再試。');this._close()};
    w.onmessage=ev=>{
      const m=ev.data;
      if(m.k==='ready'){w.postMessage({k:'open',cid:0});this._open()}
      else if(m.k==='fail'){this._err('房間啟動失敗：讀不到遊戲檔案（'+m.msg+'）。');this._close()}
      else if(m.k==='send'){
        if(m.cid===0){if(!this.code)this._sniff(m.data);this._msg(m.data)}
        else{const c=this.peers.get(m.cid);if(c&&c.conn.open)sendFramed(c.conn,m.data)}
      }else if(m.k==='drop'){
        if(m.cid===0)return this._close();
        const c=this.peers.get(m.cid);if(c){this.peers.delete(m.cid);setTimeout(()=>{try{c.conn.close()}catch(e){}},400)}
      }
    };
    this._bye=()=>{try{if(this.peer)this.peer.destroy()}catch(e){}};
    addEventListener('pagehide',this._bye);
  }
  send(s){if(this.readyState===1)this.w.postMessage({k:'msg',cid:0,data:s})}
  _sniff(d){try{const m=JSON.parse(d);if(m.t==='init'&&m.world&&m.world.code){this.code=String(m.world.code);this._listen()}}catch(e){}}
  _drop(cid,c){if(this.peers.get(cid)===c){this.peers.delete(cid);this.w.postMessage({k:'close',cid})}}
  _listen(){
    loadPeer().then(Peer=>{
      if(this.readyState!==1)return;
      const p=this.peer=new Peer(PFX+this.code);
      p.on('open',()=>this.note('ok'));
      p.on('connection',conn=>{
        const cid=this.next++,c={conn,last:Date.now()};
        const rd=reader(MAXMSG,s=>{if(this.peers.get(cid)===c)this.w.postMessage({k:'msg',cid,data:s})});
        conn.on('open',()=>{if(this.readyState!==1)return;c.last=Date.now();this.peers.set(cid,c);this.w.postMessage({k:'open',cid})});
        conn.on('data',d=>{c.last=Date.now();rd(d)});
        conn.on('close',()=>this._drop(cid,c));conn.on('error',()=>this._drop(cid,c));
      });
      p.on('error',e=>{const t=e&&e.type;if(t==='unavailable-id')this.note('taken');else if(t==='network'||t==='server-error'||t==='socket-error'||t==='socket-closed')this.note('lost')});
      p.on('disconnected',()=>{if(this.readyState===1&&!p.destroyed)this.note('lost')});
      // 配對服務斷線不影響已經連上的人；定時重試，讓新朋友之後還能加入。太久沒動靜的連線當作已離開。
      this.iv=setInterval(()=>{
        try{if(!p.destroyed&&p.disconnected)p.reconnect()}catch(e){}
        const now=Date.now();for(const[cid,c]of this.peers)if(now-c.last>20000){try{c.conn.close()}catch(e){}this._drop(cid,c)}
      },5000);
    }).catch(()=>this.note('lost'));
  }
  _clean(){
    removeEventListener('pagehide',this._bye);clearInterval(this.iv);
    try{if(this.peer)this.peer.destroy()}catch(e){}
    try{this.w.terminate()}catch(e){}
  }
}

export class JoinLink extends Link{
  constructor(code){
    super();this.last=0;
    const fail=msg=>{if(this.readyState===0)this._err(msg);this._close()};
    this.to=setTimeout(()=>fail('連不上房主：對方可能已經離開，或其中一方的網路擋住了點對點連線。'),20000);
    loadPeer().then(Peer=>{
      if(this.readyState!==0)return;
      const p=this.peer=new Peer();
      p.on('open',()=>{
        if(this.readyState!==0)return;
        const c=this.c=p.connect(PFX+String(code).toUpperCase(),{reliable:true,serialization:'raw'});
        const rd=reader(1<<20,s=>this._msg(s));
        c.on('open',()=>{clearTimeout(this.to);this.last=Date.now();this.wd=setInterval(()=>{if(Date.now()-this.last>15000)this._close()},3000);this._open()});
        c.on('data',d=>{this.last=Date.now();rd(d)});
        c.on('close',()=>fail('與房主的連線中斷了。'));c.on('error',()=>fail('與房主的連線中斷了。'));
      });
      // 連上房主之後，配對服務斷線不影響遊戲
      p.on('error',e=>{if(this.readyState!==0)return;fail(e&&e.type==='peer-unavailable'?'找不到這個房間代碼：請確認有沒有打錯，或房主是不是已經關掉遊戲。':'連不上配對服務，請檢查網路後再試。')});
    }).catch(()=>fail('載入連線元件失敗，請檢查網路後再試。'));
  }
  send(s){if(this.readyState===1&&this.c&&this.c.open)sendFramed(this.c,s)}
  _clean(){clearTimeout(this.to);clearInterval(this.wd);try{if(this.peer)this.peer.destroy()}catch(e){}}
}
