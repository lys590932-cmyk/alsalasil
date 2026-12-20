/* ════════════════════════════════════════════════════════════════
   sb-auth-fetch.js — المرحلة 3 / خطوة 2
   بيخلّي صفحات الموظفين تكلم قاعدة البيانات بحساب الموظف بدل المفتاح العام.

   الاستخدام: في <head> قبل أي سكربت تاني (وبعد auth-guard.js لو موجود)
     <script src="sb-auth-fetch.js"></script>

   بيعمل إيه: أي طلب لـ /rest/v1/ رايح بالمفتاح العام → بيبدّل الـ Authorization
   بتوكن الموظف المسجّل دخوله (نفس جلسة login.html / ARK، أو جلسة تطبيق المدير).
   - مفيش جلسة؟ الطلب بيمشي زي ما هو بالمفتاح العام (مفيش حاجة بتقف).
   - التوكن قرّب يخلص؟ بيتجدد لوحده.
   - السيرفر رفض التوكن (401/403)؟ بيعيد نفس الطلب بالمفتاح العام ويكتب تحذير
     في الكونسول — ده أمان الفترة الانتقالية، وهيتشال بعد قفل الجداول.
   - مابيلمسش: طلبات الدخول /auth، الدوال /functions، التخزين، ولا أي طلب
     رايح أصلاً بتوكن مستخدم.
   إيقاف سريع من غير رفع: localStorage.setItem('sb_auth_fetch_off','1')
   ════════════════════════════════════════════════════════════════ */
(function(){
  'use strict';
  if (window.SB_AUTH_FETCH || typeof window.fetch !== 'function') return;

  var SB_URL = 'https://pqpowedqewjgkrzvmgyv.supabase.co';
  var SB_KEY = 'sb_publishable_EX532ME5SLrt26Gp3YkRXQ_rt9-oaRT';
  var STORE  = 'sb-pqpowedqewjgkrzvmgyv-auth-token';   // نفس مفتاح supabase-js و auth-guard
  var REST   = SB_URL + '/rest/v1/';

  var origFetch = window.fetch.bind(window);
  var refreshing = null;
  var api = window.SB_AUTH_FETCH = {
    stats: { user:0, anon:0, fallback:0 },
    lastFallback: null,
    enabled: function(){ try{ return localStorage.getItem('sb_auth_fetch_off') !== '1'; }catch(e){ return true; } }
  };

  function nowSec(){ return Math.floor(Date.now()/1000); }
  function readSession(){
    try{ var s = JSON.parse(localStorage.getItem(STORE) || 'null'); return (s && s.access_token) ? s : null; }
    catch(e){ return null; }
  }
  function fresh(s){ return !!(s && s.access_token && s.expires_at && s.expires_at - 60 > nowSec()); }

  function refresh(s){
    return origFetch(SB_URL + '/auth/v1/token?grant_type=refresh_token', {
      method:'POST',
      headers:{ apikey:SB_KEY, 'Content-Type':'application/json' },
      body:JSON.stringify({ refresh_token:s.refresh_token })
    }).then(function(r){
      return r.json().then(function(j){
        if(!r.ok || !j.access_token) throw new Error('refresh');
        if(!j.expires_at && j.expires_in) j.expires_at = nowSec() + j.expires_in;
        try{ localStorage.setItem(STORE, JSON.stringify(j)); }catch(e){}
        return j.access_token;
      });
    });
  }

  /* توكن الموظف الحالي، أو null لو مفيش (→ الطلب يمشي بالمفتاح العام) */
  function userToken(){
    var s = readSession();
    if(fresh(s)) return Promise.resolve(s.access_token);
    if(s && s.refresh_token){
      if(!refreshing){
        refreshing = refresh(s).catch(function(){
          var again = readSession();            // يمكن صفحة/مكتبة تانية جددته في نفس اللحظة
          return fresh(again) ? again.access_token : null;
        }).then(function(t){ refreshing = null; return t; });
      }
      return refreshing;
    }
    /* تطبيق المدير بيخزّن جلسته في مكان تاني */
    var m = window.MGRAUTH;
    return Promise.resolve(m && m.token ? m.token : null);
  }

  function urlOf(input){
    if(typeof input === 'string') return input;
    if(input && typeof input.href === 'string') return input.href;   // URL
    if(input && typeof input.url === 'string') return input.url;     // Request
    return '';
  }
  function isRequest(x){ return typeof Request !== 'undefined' && x instanceof Request; }

  window.fetch = function(input, init){
    var url = urlOf(input);
    if(url.indexOf(REST) !== 0 || !api.enabled()) return origFetch(input, init);

    var headers;
    try{ headers = new Headers((init && init.headers) || (isRequest(input) ? input.headers : undefined)); }
    catch(e){ return origFetch(input, init); }

    var auth = headers.get('Authorization') || '';
    var key  = headers.get('apikey') || '';
    /* نبدّل بس لو الطلب رايح بالمفتاح العام نفسه (أو من غير Authorization خالص) */
    var isAnon = auth ? (auth === 'Bearer ' + key || auth === 'Bearer ' + SB_KEY) : !!key;
    if(!isAnon) return origFetch(input, init);

    var spare = isRequest(input) ? input.clone() : null;   // للإعادة لو السيرفر رفض

    return userToken().then(function(tok){
      if(!tok){ api.stats.anon++; return origFetch(spare || input, init); }
      headers.set('Authorization', 'Bearer ' + tok);
      var p = isRequest(input)
        ? origFetch(new Request(input, { headers:headers }))
        : origFetch(input, Object.assign({}, init, { headers:headers }));
      return p.then(function(res){
        if(res.status !== 401 && res.status !== 403){ api.stats.user++; return res; }
        /* أمان انتقالي: نفس الطلب بالمفتاح العام زي الأول */
        api.stats.fallback++;
        api.lastFallback = { url:url.slice(REST.length).split('?')[0], status:res.status, at:new Date().toISOString() };
        try{ console.warn('[sb-auth-fetch] حساب الموظف اترفض (' + res.status + ') — رجعت للمفتاح العام:', api.lastFallback.url); }catch(e){}
        return origFetch(spare || input, init);
      });
    });
  };
})();
