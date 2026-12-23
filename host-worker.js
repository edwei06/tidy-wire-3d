'use strict';
// 房主的瀏覽器就是主機：在背景執行緒裡原封不動地執行 server.js 的房間邏輯。
// 網路、檔案相關的 Node 模組換成空殼；每一位玩家是一條假的連線，由主頁面轉送訊息。
const conns=new Map();let onConn=null;
class FakeWSS{constructor(){this.clients=new Set()}on(ev,cb){if(ev==='connection')onConn=cb}}
const stubs={http:{createServer:()=>({listen(){},on(){}})},fs:{},path:{},os:{networkInterfaces:()=>({})},ws:{WebSocketServer:FakeWSS}};
fetch(new URL('server.js',self.location.href)).then(r=>{if(!r.ok)throw new Error('http '+r.status);return r.text()}).then(src=>{
  new Function('require','process','__dirname',src)(n=>stubs[n]||{},{env:{}},'');
  if(!onConn)throw new Error('no handler');postMessage({k:'ready'});
}).catch(e=>postMessage({k:'fail',msg:String(e&&e.message||e)}));
self.onmessage=ev=>{
  const m=ev.data;if(!m||!onConn)return;
  if(m.k==='open'){
    if(conns.has(m.cid))return;const hs={};
    const ws={readyState:1,alive:true,send(s){postMessage({k:'send',cid:m.cid,data:s})},on(e,cb){hs[e]=cb},ping(){ws.alive=true},terminate(){ws.close()},
      close(){if(ws.readyState!==1)return;ws.readyState=3;conns.delete(m.cid);postMessage({k:'drop',cid:m.cid});if(hs.close)hs.close()}};
    conns.set(m.cid,{ws,hs});onConn(ws,null);
  }else if(m.k==='msg'){const c=conns.get(m.cid);if(c&&c.hs.message)c.hs.message(m.data)}
  else if(m.k==='close'){const c=conns.get(m.cid);if(c){c.ws.readyState=3;conns.delete(m.cid);if(c.hs.close)c.hs.close()}}
};
