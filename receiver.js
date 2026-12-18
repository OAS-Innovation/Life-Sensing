'use strict';
const $=id=>document.getElementById(id);
const cfg=window.LIFE_CONFIG||{};
const testOnly=!cfg.relayUrl;
const statusText=text=>{$('result').textContent=text};
const enable=$('enable'),disable=$('disable');
const apple=/iPad|iPhone|iPod/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
const installed=navigator.standalone||matchMedia('(display-mode: standalone)').matches;
const code=new URLSearchParams(location.hash.slice(1)).get('invite');
if(code){
  sessionStorage.setItem('life-invite',code);
  history.replaceState(null,'',location.pathname+location.search);
}
$('code').value=code||sessionStorage.getItem('life-invite')||'';
if(testOnly){
  document.querySelectorAll('label[for="name"],label[for="code"],#name,#code').forEach(el=>el.hidden=true);
  document.querySelector('article h1').textContent='اختبار إشعارات الجوال';
  document.querySelector('article p.muted').textContent='التسجيل التجريبي يتيح استقبال رسالة من لوحة OneSignal. تنبيهات البلاطات تحتاج ربط خادم الإرسال.';
  enable.textContent='تفعيل إشعارات الاختبار';
  disable.textContent='إلغاء اشتراك الاختبار';
}
async function relay(path,payload){
  const res=await fetch(cfg.relayUrl.replace(/\/$/,'')+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
  const data=await res.json();
  if(!res.ok||!data.ok)throw Error(data.error||'تعذّر الاتصال بالخادم');
}
async function setupPush(os){
  const scope=new URL('./',location.href).pathname;
  await os.init({appId:cfg.oneSignalAppId,serviceWorkerPath:scope.slice(1)+'OneSignalSDKWorker.js',serviceWorkerParam:{scope},welcomeNotification:{disable:true}});
  const sub=os.User.PushSubscription;
  const active=()=>Boolean(os.Notifications.permission&&sub.id&&sub.optedIn&&sub.token);
  function showState(){
    disable.disabled=testOnly&&!active();
    enable.disabled=testOnly&&active();
    if(testOnly&&active())statusText('تم الاشتراك في OneSignal. آخر ٨ خانات من معرّف الاشتراك هي '+sub.id.slice(-8)+' . تحقق من وصول رسالة الاختبار بعد إرسالها من اللوحة.');
    else statusText('جاهز للتسجيل');
  }
  let busy=false;
  async function perform(fn){
    if(busy)return;
    busy=true;enable.disabled=disable.disabled=true;
    try{await fn()}catch(e){statusText('تعذّر إكمال العملية. '+e.message)}
    finally{busy=false;enable.disabled=testOnly&&active();disable.disabled=testOnly&&!active()}
  }
  enable.onclick=()=>perform(async()=>{
    const invitation=$('code').value.trim(),name=$('name').value.trim();
    if(!testOnly&&(!invitation||!name))throw Error('أدخل رمز الدعوة واسم الجهاز.');
    statusText('بانتظار إذن الإشعارات وتسجيل الجهاز…');
    if(!os.Notifications.permission)await os.Notifications.requestPermission();
    if(!os.Notifications.permission)throw Error('اسمح بالإشعارات من إعدادات الجهاز ثم أعد المحاولة.');
    if(!active())await sub.optIn();
    for(let i=0;i<50&&!active();i++)await new Promise(resolve=>setTimeout(resolve,300));
    if(!active())throw Error('لم يكتمل الاشتراك. أعد فتح الصفحة وتأكد من اتصال الإنترنت.');
    if(testOnly){showState();return}
    await relay('/register',{code:invitation,id:sub.id,name});
    sessionStorage.setItem('life-invite',invitation);
    statusText('تم تسجيل الجوال. أرسل إشعارًا تجريبيًا من واجهة المراقبة.');
  });
  disable.onclick=()=>perform(async()=>{
    const id=sub.id,invitation=$('code').value.trim();
    await sub.optOut();
    if(!testOnly&&id&&invitation)await relay('/unregister',{code:invitation,id});
    statusText('تم إيقاف استقبال الإشعارات على هذا الجهاز.');
  });
  if(testOnly)sub.addEventListener('change',()=>{if(!busy)showState()});
  showState();
}
if(!cfg.oneSignalAppId)statusText('تحقق من إعداد معرّف التطبيق في ملف الإعدادات.');
else if(apple&&!installed)statusText('من قائمة المشاركة في Safari اختر إضافة إلى الشاشة الرئيسية، ثم افتح الأيقونة الجديدة.');
else if(!window.isSecureContext||!('serviceWorker' in navigator)||!('Notification' in window))statusText('افتح الموقع عبر HTTPS على متصفح يدعم الإشعارات.');
else{
  const timer=setTimeout(()=>statusText('تأخر تحميل OneSignal. تحقّق من الشبكة وأعد فتح الصفحة.'),15000);
  window.OneSignalDeferred=window.OneSignalDeferred||[];
  window.OneSignalDeferred.push(async os=>{
    try{await setupPush(os)}catch(e){statusText('تعذرت تهيئة الإشعارات. '+e.message)}finally{clearTimeout(timer)}
  });
}
