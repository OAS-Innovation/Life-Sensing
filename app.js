'use strict';
const $=id=>document.getElementById(id), letters=[...'ABCDEFGH'], defaults={A:[-1,13823],B:[-1,56042],C:[-1,13951],D:[-1,56374],E:[1,13935],F:[1,52572],G:[1,14860],H:[1,56535]}, orderDefault='GHFECDAB';
const english={connect:'Connect device',disconnect:'Disconnect',dashboard:'Monitor',calibration:'Calibration',alerts:'Alerts',system:'System',live:'LIVE MONITOR',overview:'Your pool perimeter, in view.',intro:'Follow tile pressure and system status in real time.',map:'Pool layout',maphint:'Top view of the physical model',idle:'Unloaded',pressure:'Pressure',alert:'Alarm',offline:'Offline',total:'Total measured weight',localalarm:'Local alarm',arm:'Arm monitoring',ack:'Acknowledge / reset',bootnote:'After power-up, confirm every tile is unloaded before arming.',activity:'Recent events',noevents:'No events this session.',calhint:'Disarm and unload tiles before taring. Select a tile, apply a known weight and wait for stability.',export:'Export JSON',tare:'Tare all',resetorder:'Restore factory order',order:'Position order',orderhint:'Select a unique tile letter for each position, then save.',save:'Save',rulehint:'Any enabled rule can trigger an alarm. These are demonstration values, not validated child safety limits.',rules:'Alarm rules',individual:'One tile weight ≥ threshold',sum:'Total weight ≥ threshold',range:'Total weight within range',min:'Minimum',max:'Maximum',motion:'Pressure moves to adjacent tile',motionnote:'Tracks peak pressure movement, not entry into water.',delay:'Response delay (ms)',phones:'Phone notifications',gatewaynote:'Keep this page open with Bluetooth and internet on the monitoring device.',admin:'Sender administrator token',activate:'Activate sending',invite:'Copy phone invitation link',invitecode:'Copy invitation code',testpush:'Test notification',receiver:'Open notification receiver',iosnote:'iPhone: add the receiver page to Home Screen, then open it and enable notifications.',device:'Device',battery:'Battery',batteryunknown:'No battery level measurement circuit',sensorfault:'Missing sensor data while armed triggers a separate fault alarm.',sound:'Sound',testsound:'Test buzzer',mute:'Mute / unmute',soundnote:'Mute does not disable the visual alarm. Disarming stops weight detection until rearmed.',credit:'Designed & manufactured by OAS for Innovation',prototype:'Experimental prototype — not a substitute for a pool barrier or direct supervision.'};
const arabic={};document.querySelectorAll('[data-i]').forEach(e=>arabic[e.dataset.i]=e.textContent);let lang=localStorage.getItem('life-lang')==='en'?'en':'ar';const tr=(ar,en)=>lang==='ar'?ar:en;const txt=k=>(lang==='ar'?arabic:english)[k]||k;
const labels=()=>lang==='ar'?['أعلى 1','أعلى 2','يمين 1','يمين 2','أسفل 1','أسفل 2','يسار 1','يسار 2']:['Top 1','Top 2','Right 1','Right 2','Bottom 1','Bottom 2','Left 1','Left 2'];
// Clockwise slots from the calibration export: G,H,F,E,C,D,A,B.
// Bottom starts at right; left starts at bottom. Exact reference geometry.
const tileSlots=[
  {x:234,y:36,w:225,h:99},
  {x:459,y:36,w:225,h:99},
  {x:684,y:135,w:99,h:225},
  {x:684,y:360,w:99,h:225},
  {x:459,y:585,w:225,h:99},
  {x:234,y:585,w:225,h:99},
  {x:135,y:360,w:99,h:225},
  {x:135,y:135,w:99,h:225}
];
let order=orderDefault, tiles=Object.fromEntries(letters.map(t=>[t,{sign:defaults[t][0],factor:defaults[t][1],raw:null,delta:null,at:0,configured:false}]));let device,rx,connected=false,armed=false,muted=false,alarm=false,reason=0,acked=false,statusAt=0,setting={I:300,S:550,T:100,R:550,M:150,D:300,B:3},dirty=false,events=[],lastEvent='',busySend=false,relayActive=false,adminToken='',lastSent=new Set(),wakeLock=null;
const service='d52f0001-6c9a-4b31-ae2a-9027a5cfd001', txId='d52f0002-6c9a-4b31-ae2a-9027a5cfd001',rxId='d52f0003-6c9a-4b31-ae2a-9027a5cfd001';
// The board owns the sample timeout. The browser only guards BLE delivery.
// J masks are in logical A..H order regardless of the SVG slot arrangement.
let health=null, orderReceived=false;
const GRACE_MS=1000, bit=t=>1<<(t.charCodeAt(0)-65);
const statusLive=()=>connected&&statusAt>0&&Date.now()-statusAt<1250+GRACE_MS;
const boardLive=()=>statusLive()&&health!==null&&Date.now()-health.at<750+GRACE_MS;
const received=t=>connected&&tiles[t].at>0&&Date.now()-tiles[t].at<750+GRACE_MS&&tiles[t].delta!==null;
const fresh=t=>boardLive()&&orderReceived&&tiles[t].configured&&!!(health.ready&bit(t))&&received(t);
const kg=t=>fresh(t)&&tiles[t].factor?tiles[t].delta*tiles[t].sign/tiles[t].factor:null;
function slotNames(mask){
  return [...order].map((t,p)=>mask&bit(t)?labels()[p]:'').filter(Boolean).join(tr('، ',', '));
}
function readinessMessage(){
  if(!connected)return '';
  if(!statusLive())return tr('بانتظار حالة المتحكم','Waiting for controller status');
  if(!health)return tr('بانتظار حالة البلاطات. تأكد من رفع إصدار المتحكم v3.','Waiting for tile status. Check controller firmware v3.');
  if(!boardLive())return tr('تأخر وصول حالة البلاطات عبر البلوتوث','Tile status delayed over Bluetooth');
  if(!orderReceived||letters.some(t=>!tiles[t].configured))return tr('جارٍ مزامنة إعدادات الجهاز','Syncing device configuration');
  const h=health, missing=255&~(h.ready|h.warm|h.cal);
  const parts=[];
  if(h.warm)parts.push(tr('جارٍ التصفير أو تثبيت القراءة في ','Zeroing or stabilizing ')+slotNames(h.warm));
  if(h.cal)parts.push(tr('تحتاج معايرة في ','Calibration required at ')+slotNames(h.cal));
  if(missing)parts.push(tr('لا توجد قراءة حديثة من ','No recent sample from ')+slotNames(missing));
  if(!parts.length&&letters.some(t=>!fresh(t)))parts.push(tr('بانتظار اكتمال القراءات عبر البلوتوث','Waiting for Bluetooth readings'));
  return parts.join(' · ');
}
function resetStream(){
  health=null;orderReceived=false;statusAt=0;
  for(const t of letters)Object.assign(tiles[t],{at:0,configured:false,delta:null,raw:null});
}
const fmt=n=>n===null?'—':n.toFixed(2);const sleep=ms=>new Promise(r=>setTimeout(r,ms));
function notice(s,error=false){$('notice').textContent=s;$('notice').hidden=false;$('notice').className='notice'+(error?' error':'');clearTimeout(notice.timer);notice.timer=setTimeout(()=>$('notice').hidden=true,7000)}
function event(s){events.unshift({s,at:new Date()});events=events.slice(0,12);renderEvents()}
function renderEvents(){const el=$('events');el.replaceChildren();if(!events.length){el.textContent=txt('noevents');return}for(const e of events){const r=document.createElement('div');r.className='event';const t=document.createElement('span');t.textContent=e.s;const tm=document.createElement('time');tm.textContent=e.at.toLocaleTimeString();r.append(t,tm);el.append(r)}}
const NS='http://www.w3.org/2000/svg';function svg(tag,attrs){const x=document.createElementNS(NS,tag);for(const [k,v] of Object.entries(attrs))x.setAttribute(k,v);return x}
const groups=tileSlots.map(({x,y,w,h},p)=>{
  const g=svg('g',{class:'tile offline','data-slot':p});
  const r=svg('rect',{x,y,width:w,height:h,class:'tile-body'});
  const cx=x+w/2,cy=y+h/2;
  const lbl=svg('text',{x:cx,y:cy-11,'text-anchor':'middle',class:'label'});
  const b=svg('text',{x:cx,y:cy+18,'text-anchor':'middle',class:'weight',direction:'ltr'});
  g.append(r,lbl,b);$('tilesSvg').append(g);return {g,lbl,b};
});
for(const t of letters){const el=document.createElement('div');el.className='calcard';el.innerHTML=`<strong>${t}</strong><div class="small muted" id="loc${t}"></div><div id="kg${t}" class="calvalue">—</div><div class="small muted" id="raw${t}">—</div><input id="mass${t}" type="number" min="0.05" max="150" step="0.01" value="0.55" aria-label="Reference weight kg"><div class="actions"><button class="ghost" data-action="F" data-tile="${t}"></button><button class="ghost" data-action="Z" data-tile="${t}"></button><button class="primary" data-action="K" data-tile="${t}"></button></div>`;$('calTiles').append(el)}
for(let i=0;i<8;i++){const el=document.createElement('label');el.innerHTML=`<span id="pos${i}"></span><select id="ord${i}">${letters.map(t=>`<option>${t}</option>`).join('')}</select>`;$('orderInputs').append(el)}
function orderForm(){for(let i=0;i<8;i++){$('ord'+i).value=order[i];$('pos'+i).textContent=labels()[i]}}
function settingForm(){for(const k of 'ISTRMD')$('s'+k).value=k==='D'?setting[k]:setting[k]/1000;for(const n of [1,2,4,8])$('r'+n).checked=!!(setting.B&n)}
function applyLang(){document.documentElement.lang=lang;document.documentElement.dir=lang==='ar'?'rtl':'ltr';$('language').textContent=lang==='ar'?'EN':'عربي';document.querySelectorAll('[data-i]').forEach(e=>e.textContent=txt(e.dataset.i));document.querySelectorAll('[data-action]').forEach(e=>e.textContent=({F:tr('عكس','Flip'),Z:tr('تصفير','Tare'),K:tr('معايرة','Calibrate')})[e.dataset.action]);for(let i=0;i<8;i++)$('pos'+i).textContent=labels()[i];renderEvents();render()}
function page(p){if(!['dashboard','calibration','alerts','system'].includes(p))p='dashboard';document.querySelectorAll('.page').forEach(e=>e.hidden=e.id!==p);document.querySelectorAll('[data-page]').forEach(e=>e.classList.toggle('selected',e.dataset.page===p));if(p==='alerts'&&relayActive)listPhones().catch(()=>{})}
window.addEventListener('hashchange',()=>page(location.hash.slice(1)));document.querySelectorAll('[data-page]').forEach(e=>e.onclick=()=>{location.hash=e.dataset.page;page(e.dataset.page)});$('language').onclick=()=>{lang=lang==='ar'?'en':'ar';localStorage.setItem('life-lang',lang);applyLang()};
function reasonText(r){return [[1,tr('وزن بلاطة','Tile threshold')],[2,tr('مجموع الأوزان','Total threshold')],[4,tr('نطاق الوزن','Weight range')],[8,tr('انتقال الضغط','Adjacent movement')],[16,tr('عطل حساس','Sensor fault')]].filter(([b])=>r&b).map(x=>x[1]).join(' · ')||'—'}
function render(){let n=0,total=0;groups.forEach(({g,lbl,b},p)=>{const t=order[p],v=kg(t),active=v!==null&&v>.015;const cls='tile '+(v===null?'offline':alarm&&active?'alarm':active?'active':'');
if(g.getAttribute('class')!==cls)g.setAttribute('class',cls);
const name=labels()[p],value=v===null?'—':fmt(active?v:0)+' kg';
if(lbl.textContent!==name)lbl.textContent=name;
if(b.textContent!==value)b.textContent=value;if(v!==null){n++;total+=Math.max(0,v>.015?v:0)}});$('total').innerHTML=(n===8?total.toFixed(2):'—')+' <small>kg</small>';$('count').textContent=`\u2066${n} / 8\u2069 · ${tr('بلاطات متاحة','tiles available')}`;$('bar').style.width=(n===8?Math.min(100,total*100/(setting.S/1000)):0)+'%';const live=statusLive();
const detail=readinessMessage();
$('readiness').hidden=!detail;$('readiness').textContent=detail;
$('readiness').style.color=boardLive()&&((health.ready|health.warm)!==255)?'var(--red)':'';

$('status').className='status-pill '+(live?(alarm?'bad':'ok'):'');$('statusText').textContent=!live?tr('غير متصل / لا بيانات','Offline / no data'):alarm?tr('إنذار نشط','Alarm active'):armed?tr('مراقبة مفعلة','Monitoring armed'):tr('وضع الاستعداد','Standby');$('stream').textContent=live?'LIVE':'OFFLINE';$('stream').classList.toggle('on',live);$('connect').querySelector('[data-i]').textContent=connected?tr('متصل · قطع','Connected · disconnect'):txt('connect');$('connect').classList.toggle('connected',connected);$('alarmText').textContent=!live?'—':alarm?tr('تنبيه نشط','Active alert'):armed?tr('لا يوجد إنذار','No active alarm'):tr('المراقبة متوقفة','Disarmed');$('alarmText').style.color=alarm&&live?'var(--red)':'';$('alarmReason').textContent=live?reasonText(reason)+(acked?' · '+tr('تم الإقرار','Acknowledged'):''):'—';$('poolState').textContent=!live?'OFFLINE':alarm?'ALERT':armed?'MONITORING':'STANDBY';$('poolSub').textContent=`${n}/8 TILES`;$('arm').textContent=armed?tr('إيقاف المراقبة','Disarm monitoring'):txt('arm');$('arm').disabled=!live||(!armed&&(!boardLive()||n!==8||busySend));$('ack').disabled=!live||!alarm;$('bleDetail').textContent=connected?'LifeSensing-S3':'—';$('mute').textContent=muted?tr('تشغيل الصوت','Unmute'):tr('كتم الصوت','Mute');
for(const t of letters){const x=tiles[t];$('loc'+t).textContent=labels()[order.indexOf(t)];$('kg'+t).textContent=fmt(kg(t))+' kg';$('raw'+t).textContent=`Δ ${received(t)?x.delta:'—'} · ×${x.sign} · ${x.factor}`}
for(const e of document.querySelectorAll('[data-action],#tare,#saveorder,#resetorder,#saveRules'))e.disabled=!boardLive()||armed||busySend;for(const id of ['testSound','mute','disconnect'])$(id).disabled=!connected;
$('pushState').textContent=!window.LIFE_CONFIG.relayUrl?tr('الخدمة تحتاج إعدادًا أوليًا','Relay setup required'):relayActive?tr('الإرسال مفعّل لهذه الجلسة','Relay active for this session'):tr('الإرسال غير مفعّل','Relay inactive');$('pushState').className='status-pill '+(relayActive?'ok':'');}
let queue=Promise.resolve();function send(cmd){const task=async()=>{if(!connected||!rx)throw Error(tr('اتصل بالجهاز أولًا','Connect the device first'));const bytes=new TextEncoder().encode(cmd);if(rx.writeValueWithResponse)await rx.writeValueWithResponse(bytes);else await rx.writeValue(bytes);await sleep(130)};const p=queue.then(task);queue=p.catch(()=>{});return p}
async function action(fn){try{await fn()}catch(e){notice(e.message||String(e),true)}}
function line(s){
  const p=s.trim().split(',');
  if(letters.includes(p[0])&&p.length===3&&p.slice(1).every(v=>/^-?\d+$/.test(v))){
    const x=tiles[p[0]];x.raw=+p[1];x.delta=+p[2];x.at=Date.now();return;
  }
  if(p[0]==='J'&&p.length===4&&p.slice(1).every(v=>/^\d{1,3}$/.test(v)&&+v<=255)){
    health={ready:+p[1],warm:+p[2],cal:+p[3],at:Date.now()};
    for(const t of letters)if(!((health.ready|health.cal)&bit(t)))tiles[t].at=0;
    return;
  }
  if(p[0]==='C'&&p.length===4&&letters.includes(p[1])&&['1','-1'].includes(p[2])&&/^\d+$/.test(p[3])){
    Object.assign(tiles[p[1]],{sign:+p[2],factor:+p[3],configured:true});return;
  }
  if(p[0]==='P'&&p[1]?.length===8&&new Set(p[1]).size===8&&[...p[1]].every(t=>letters.includes(t))){
    order=p[1];orderReceived=true;orderForm();return;
  }
  if(p[0]==='S'&&Object.hasOwn(setting,p[1])){setting[p[1]]=+p[2];if(!dirty)settingForm();return}
  if(p[0]==='V'&&p.length===6){
    armed=p[1]==='1';muted=p[2]==='1';alarm=p[3]==='1';reason=+p[4];acked=p[5]==='1';statusAt=Date.now();return;
  }
  if(p[0]==='L'&&/^[a-f0-9]{8}$/i.test(p[1])){
    if(lastEvent!==p[1]){lastEvent=p[1];event(reasonText(+p[2]))}forward(p[1],+p[2]);return;
  }
  if(p[0]==='E'){
    if(p[1]==='SENSOR'){
      const slots=slotNames(+p[2]||0);
      notice(tr('تعذّر التفعيل. البلاطات غير الجاهزة ','Cannot arm. Tiles not ready ')+(slots||readinessMessage()),true);return;
    }
    notice(tr('رفض الجهاز الأمر: ','Device rejected command: ')+p.slice(1).join(' '),true);return;
  }
  if(p[0]==='O'){
    if(p[1]==='T')for(const t of letters)tiles[t].at=0;
    if(p[1]==='Z'&&tiles[p[2]])tiles[p[2]].at=0;
    notice(tr('استجاب الجهاز: ','Device acknowledged: ')+p.slice(1).join(' '));
  }
}
function disconnected(){connected=false;rx=null;statusAt=0;armed=false;alarm=false;resetStream();event(tr('انقطع البلوتوث','Bluetooth disconnected'));render()}
$('connect').onclick=()=>action(async()=>{if(connected){device.gatt.disconnect();return}if(!navigator.bluetooth)throw Error(tr('استخدم Chrome أو Edge على جهاز يدعم Web Bluetooth عبر HTTPS.','Use a Web Bluetooth-capable Chrome or Edge browser over HTTPS.'));device=await navigator.bluetooth.requestDevice({filters:[{services:[service]}]});device.addEventListener('gattserverdisconnected',disconnected,{once:true});const g=await device.gatt.connect(),s=await g.getPrimaryService(service);rx=await s.getCharacteristic(rxId);const tx=await s.getCharacteristic(txId);tx.addEventListener('characteristicvaluechanged',e=>line(new TextDecoder().decode(e.target.value)));resetStream();await tx.startNotifications();connected=true;await send('Q');event(tr('تم اتصال البلوتوث','Bluetooth connected'));if(navigator.wakeLock)navigator.wakeLock.request('screen').then(w=>wakeLock=w).catch(()=>{});render()});
$('disconnect').onclick=()=>device?.gatt.disconnect();$('arm').onclick=()=>action(async()=>{if(armed){await send('OFF');return}
if(!confirm(tr('هل البلاطات خالية وتم التصفير والمعايرة؟','Are all tiles unloaded, tared and calibrated?')))return;
// A native confirmation dialog can temporarily suspend BLE callbacks.
for(let i=0;i<12&&connected&&(!boardLive()||letters.some(t=>!fresh(t)));i++)await sleep(80);
if(!boardLive()||letters.some(t=>!fresh(t)))throw Error(readinessMessage()||tr('انتظر تحديث القراءات','Wait for fresh readings'));
await send('ARM')});$('ack').onclick=()=>action(()=>send('ACK'));$('testSound').onclick=()=>action(()=>send('TEST'));$('mute').onclick=()=>action(()=>send('U,'+(muted?0:1)));$('tare').onclick=()=>action(async()=>{if(confirm(tr('تأكد من خلو جميع البلاطات من الوزن.','Confirm all tiles are unloaded.')))await send('T')});
$('calTiles').onclick=e=>{const b=e.target.closest('[data-action]');if(!b)return;action(async()=>{const t=b.dataset.tile,a=b.dataset.action;if(a==='Z'&&!confirm(tr('هل البلاطة خالية؟','Is this tile unloaded?')))return;if(a==='K'){const mass=+$('mass'+t).value;if(!Number.isFinite(mass)||mass<.05||mass>150)throw Error('Invalid reference mass');await send(`K,${t},${mass}`)}else await send(`${a},${t}`)})};
$('saveorder').onclick=()=>action(async()=>{let s='';for(let i=0;i<8;i++)s+=$('ord'+i).value;if(new Set(s).size!==8)throw Error(tr('لا يمكن تكرار بلاطة.','Duplicate tile.'));await send('P,'+s)});$('resetorder').onclick=()=>action(()=>send('P,'+orderDefault));document.querySelectorAll('.rule input,#sD').forEach(e=>e.addEventListener('input',()=>dirty=true));$('saveRules').onclick=()=>action(async()=>{let next={};for(const k of 'ISTRMD'){const el=$('s'+k),v=Number(el.value);if(el.value===''||!el.checkValidity()||!Number.isFinite(v))throw Error(tr('راجع قيم العتبات.','Check threshold values.'));next[k]=Math.round(v*(k==='D'?1:1000))}next.B=[1,2,4,8].reduce((s,n)=>s+($('r'+n).checked?n:0),0);if(!next.B||next.T>next.R)throw Error(tr('فعّل شرطًا واحدًا على الأقل وتحقق من نطاق الوزن.','Enable at least one rule and check the range.'));busySend=true;try{for(const [k,v] of Object.entries(next))await send(`S,${k},${v}`);dirty=false;await send('Q');notice(tr('تم إرسال الإعدادات للجهاز.','Settings sent to device.'))}finally{busySend=false}});
$('export').onclick=()=>{const payload={schema:'life-sensing-v1',positionOrder:order,settings:setting,tiles:Object.fromEntries(letters.map(t=>[t,{sign:tiles[t].sign,countsPerKg:tiles[t].factor,raw:tiles[t].raw,delta:tiles[t].delta,weightKg:kg(t),confirmed:tiles[t].configured}])),exportedAt:new Date().toISOString()};const u=URL.createObjectURL(new Blob([JSON.stringify(payload,null,2)],{type:'application/json'})),a=document.createElement('a');a.href=u;a.download='life-sensing-calibration.json';a.click();setTimeout(()=>URL.revokeObjectURL(u),1000)};
async function api(path,body){const base=window.LIFE_CONFIG.relayUrl;if(!base)throw Error(tr('لم تُضبط خدمة الإشعارات بعد.','Notification relay not configured.'));const r=await fetch(base.replace(/\/$/,'')+path,{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+adminToken},body:JSON.stringify(body||{})});const d=await r.json();if(!r.ok||d.ok===false)throw Error(d.error||'Relay error');return d}
async function listPhones(){const d=await api('/devices');const el=$('phoneList');el.replaceChildren();for(const ph of d.devices){const row=document.createElement('div');row.className='phone';const name=document.createElement('span');name.textContent=ph.name;const b=document.createElement('button');b.textContent=tr('حذف','Remove');b.onclick=()=>action(async()=>{await api('/remove',{id:ph.id});await listPhones()});row.append(name,b);el.append(row)}if(!d.devices.length)el.textContent=tr('لا توجد أجهزة مسجلة.','No registered devices.')}
$('activateRelay').onclick=()=>action(async()=>{adminToken=$('adminToken').value.trim();if(!adminToken)throw Error(tr('أدخل رمز المسؤول.','Enter administrator token.'));await listPhones();relayActive=true;$('adminToken').value='';notice(tr('تم تفعيل خدمة الإرسال.','Notification relay activated.'));render()});$('invite').onclick=()=>action(async()=>{const d=await api('/invite');const u=new URL('receiver.html',location.href);u.hash='invite='+encodeURIComponent(d.code);try{await navigator.clipboard.writeText(u.href);notice(tr('تم نسخ رابط الإضافة.','Invitation link copied.'))}catch{notice(u.href)}});$('inviteCode').onclick=()=>action(async()=>{const d=await api('/invite');try{await navigator.clipboard.writeText(d.code);notice(tr('تم نسخ رمز الدعوة.','Invitation code copied.'))}catch{notice(d.code)}});$('testPush').onclick=()=>action(async()=>{await api('/send',{eventId:crypto.randomUUID().replace(/-/g,'').slice(0,8),test:true,reason:0});notice(tr('قبلت خدمة الإشعارات الطلب التجريبي؛ تحقق من الجوال.','Push service accepted the test; check phone.'))});
let forwarding=false,lastAttempt=0;async function forward(id,reason){if(!relayActive||lastSent.has(id)||forwarding||Date.now()-lastAttempt<5000)return;forwarding=true;lastAttempt=Date.now();try{await api('/send',{eventId:id,reason});lastSent.add(id);event(tr('أرسلت الخدمة طلب إشعار','Push request accepted'))}catch(e){notice(tr('تعذر إرسال إشعار: ','Push failed: ')+e.message,true)}finally{forwarding=false}}
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&connected&&navigator.wakeLock)navigator.wakeLock.request('screen').then(w=>wakeLock=w).catch(()=>{})});
orderForm();settingForm();applyLang();page(location.hash.slice(1));setInterval(render,350);
// Recover configuration packets lost while the BLE subscription was starting.
setInterval(()=>{
  if(connected&&!busySend&&(!orderReceived||letters.some(t=>!tiles[t].configured)))send('Q').catch(()=>{});
},3500);
