/* ════════════════════════════════════════════════════════════════
   auth-guard.js — حارس الدخول المشترك للصفحات الداخلية (المرحلة 1)

   الاستخدام: أول سطر جوه <head>
     <script src="auth-guard.js" data-roles="admin,supervisor"></script>
   - data-roles اختياري: لو مش موجود، أي موظف نشط في profiles يدخل.
   - admin بيدخل دايماً.

   بيعمل إيه:
   1) بيخفي محتوى الصفحة لحد ما الجلسة تتأكد.
   2) بيقرا جلسة Supabase من نفس مكان login.html (مشتركة مع ARK).
   3) بيجدد التوكن لو خلصان، وبعدين يقرا الدور من profiles.
   4) لو مفيش جلسة/مالوش صلاحية: شاشة قفل + زرار يروح login.html ويرجع هنا.

   ملحوظة: الحارس ده بيقفل الشاشة بس. طلبات الصفحة لقاعدة البيانات لسه
   بتمشي بالمفتاح العام لحد المرحلة 3 (قفل RLS) — ماتعتبروش حماية للبيانات.
   ════════════════════════════════════════════════════════════════ */
(function(){
  'use strict';
  var SB_URL = 'https://pqpowedqewjgkrzvmgyv.supabase.co';
  var SB_KEY = 'sb_publishable_EX532ME5SLrt26Gp3YkRXQ_rt9-oaRT';
  var STORE  = 'sb-pqpowedqewjgkrzvmgyv-auth-token';   // نفس مفتاح supabase-js
  var ROLE_AR = { admin:'مدير النظام', supervisor:'مشرف', accountant:'محاسب', hr:'موارد بشرية', operations:'عمليات' };

  var me = document.currentScript;
  var allowed = ((me && me.getAttribute('data-roles')) || '')
    .split(',').map(function(s){ return s.trim(); }).filter(Boolean);
  var page = decodeURIComponent(location.pathname.split('/').pop() || 'index.html');

  /* 1) إخفاء فوري — قبل ما أي حاجة من الصفحة تترسم */
  var css = document.createElement('style');
  css.id = 'ag-style';
  css.textContent =
    'html:not(.ag-ok) body>*:not(#ag-gate){visibility:hidden!important}' +
    '#ag-gate{position:fixed;inset:0;z-index:2147483000;display:flex;flex-direction:column;' +
    'align-items:center;justify-content:center;gap:16px;padding:24px;text-align:center;' +
    'background:linear-gradient(135deg,#0b2b3d,#12475f);color:#fff;font-family:Cairo,Tahoma,sans-serif;direction:rtl}' +
    '#ag-gate .ag-lg{width:64px;height:64px;border-radius:50%;background:linear-gradient(135deg,#c29449,#e6b95d);' +
    'display:flex;align-items:center;justify-content:center;font-size:28px;font-weight:900;color:#0f3a52}' +
    '#ag-gate .ag-ring{width:40px;height:40px;border:3px solid rgba(255,255,255,.2);border-top-color:#c29449;' +
    'border-radius:50%;animation:agspin .8s linear infinite}' +
    '@keyframes agspin{to{transform:rotate(360deg)}}' +
    '#ag-gate .ag-msg{font-size:14px;line-height:1.9;max-width:420px;opacity:.9}' +
    '#ag-gate button{display:none;padding:11px 26px;border:none;border-radius:12px;cursor:pointer;' +
    'background:#c29449;color:#0f3a52;font:800 14px Cairo,Tahoma,sans-serif}' +
    'html.ag-ok #ag-gate{display:none}';
  document.head.appendChild(css);

  var gate, msgEl, ringEl, btnEl;
  function buildGate(){
    if(gate) return;
    gate = document.createElement('div');
    gate.id = 'ag-gate';
    gate.innerHTML = '<div class="ag-lg">س</div><div class="ag-ring"></div>' +
      '<div class="ag-msg">بيتحقق من صلاحية الدخول…</div><button type="button">تسجيل الدخول</button>';
    msgEl = gate.querySelector('.ag-msg'); ringEl = gate.querySelector('.ag-ring'); btnEl = gate.querySelector('button');
    btnEl.onclick = goLogin;
    document.body.insertBefore(gate, document.body.firstChild);
  }
  function domReady(){
    return new Promise(function(r){
      if(document.body) return r();
      document.addEventListener('DOMContentLoaded', function(){ r(); }, { once:true });
    });
  }
  function goLogin(){ location.href = 'login.html?next=' + encodeURIComponent(page); }
  function fail(html, showBtn){
    return domReady().then(function(){
      buildGate();
      ringEl.style.display = 'none';
      msgEl.innerHTML = html;
      btnEl.style.display = showBtn === false ? 'none' : 'inline-block';
    });
  }
  function unlock(user){
    window.AUTH_GUARD.user = user;
    window.AUTH_GUARD.role = user.role;
    document.documentElement.classList.add('ag-ok');
    resolveReady(user);
    try{ window.dispatchEvent(new CustomEvent('auth-guard-ready', { detail:user })); }catch(e){}
  }

  var resolveReady;
  window.AUTH_GUARD = {
    user:null, role:null,
    ready:new Promise(function(r){ resolveReady = r; }),
    logout:function(){
      try{ localStorage.removeItem(STORE); localStorage.removeItem('ark_session_user'); }catch(e){}
      location.href = 'login.html';
    }
  };

  /* منفذ التطوير — زي ARK: ?nologin=1 على الملفات المحلية بس */
  var dev = new URLSearchParams(location.search).get('nologin') === '1' &&
            (location.protocol === 'file:' || /^(localhost|127\.)/.test(location.hostname));
  if(dev){ unlock({ name:'وضع التطوير', role:'admin', email:'—' }); return; }

  domReady().then(buildGate);

  function readSession(){
    try{ var s = JSON.parse(localStorage.getItem(STORE) || 'null'); return (s && s.access_token) ? s : null; }
    catch(e){ return null; }
  }
  function refresh(s){
    return fetch(SB_URL + '/auth/v1/token?grant_type=refresh_token', {
      method:'POST',
      headers:{ apikey:SB_KEY, 'Content-Type':'application/json' },
      body:JSON.stringify({ refresh_token:s.refresh_token })
    }).then(function(r){
      return r.json().then(function(j){
        if(!r.ok || !j.access_token) throw new Error('expired');
        if(!j.expires_at && j.expires_in) j.expires_at = Math.floor(Date.now()/1000) + j.expires_in;
        try{ localStorage.setItem(STORE, JSON.stringify(j)); }catch(e){}
        return j;
      });
    });
  }

  var s = readSession();
  if(!s){ fail('مفيش جلسة دخول.<br>سجّل دخولك الأول.'); return; }

  var now = Math.floor(Date.now()/1000);
  var p = (s.expires_at && s.expires_at - 60 > now) ? Promise.resolve(s) : refresh(s);

  p.then(function(sess){
    var uid = sess.user && sess.user.id;
    if(!uid) throw new Error('expired');
    return fetch(SB_URL + '/rest/v1/profiles?select=full_name,full_name_ar,role,is_active&id=eq.' + encodeURIComponent(uid), {
      headers:{ apikey:SB_KEY, Authorization:'Bearer ' + sess.access_token }
    }).then(function(r){
      if(r.status === 401) throw new Error('expired');
      if(!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    }).then(function(rows){
      var pr = rows && rows[0];
      if(!pr){ return fail('الحساب ده مالوش صلاحيات في النظام.<br>كلّم مدير النظام.'); }
      if(pr.is_active === false){ return fail('الحساب موقوف.<br>كلّم مدير النظام.'); }
      var role = pr.role || '';
      if(role !== 'admin' && allowed.length && allowed.indexOf(role) < 0){
        return fail('الصفحة دي مش ضمن صلاحيات دورك (' + (ROLE_AR[role] || role) + ').', false);
      }
      unlock({ id:uid, email:sess.user.email, role:role,
               name:pr.full_name_ar || pr.full_name || sess.user.email });
    });
  }).catch(function(e){
    if(String(e && e.message) === 'expired'){
      try{ localStorage.removeItem(STORE); }catch(x){}
      return fail('الجلسة انتهت.<br>سجّل دخولك تاني.');
    }
    return fail('مقدرتش أتأكد من الدخول.<br>اتأكد من النت وأعد تحميل الصفحة.<br><small style="opacity:.6">' +
                String(e && e.message || e).replace(/</g,'&lt;') + '</small>');
  });
})();
