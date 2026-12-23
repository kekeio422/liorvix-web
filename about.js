/* =====================================================================
   Liorvix · 首页 #about 区块交互（从 about.html 迁移）

   只搬这个区块自己的行为：FAQ 手风琴 / 数字累计 / 滚动入场 /
   链路点亮 / 05 使用演示播放器。
   主题切换、导航菜单、主题启动脚本留在 home.html 里，不重复绑定。
   ===================================================================== */
/* ================= FAQ：割缝标题 + 手风琴 ================= */
(function(){
  var sec=document.getElementById('faq'); if(!sec) return;

  var title=document.getElementById('faqTitle');
  if(title&&title.dataset.text){
    var n=0, lines=title.dataset.text.split('|');
    lines.forEach(function(line){
      var ln=document.createElement('span'); ln.className='stf-line'; ln.setAttribute('aria-hidden','true');
      var words=line.split(' ');
      words.forEach(function(word,wi){
        var w=document.createElement('span'); w.className='stf-word';
        for(var k=0;k<word.length;k++){
          var ch=document.createElement('span'); ch.className='stf-ch';
          ch.style.setProperty('--i', n++);
          ch.textContent=word.charAt(k);
          w.appendChild(ch);
        }
        ln.appendChild(w);
        if(wi<words.length-1) ln.appendChild(document.createTextNode(' '));
      });
      title.appendChild(ln);
    });
    title.setAttribute('aria-label', lines.join(' '));
  }

  var revealed=false;
  function reveal(){ if(revealed) return; revealed=true; sec.setAttribute('data-intro','done'); }
  if('IntersectionObserver' in window){
    var io=new IntersectionObserver(function(es){
      if(es.some(function(e){return e.isIntersecting;})){ requestAnimationFrame(reveal); io.disconnect(); }
    },{threshold:.15});
    io.observe(sec);
    setTimeout(reveal,2500);
  } else { reveal(); }

  var items=[].slice.call(sec.querySelectorAll('.stf-item'));
  var openId=null, timers={};
  items.forEach(function(it){
    var btn=it.querySelector('.stf-btn');
    if(btn&&!btn.id) btn.id='b-'+it.id.replace(/^q-/,'');
    btn.addEventListener('click',function(){ toggle(it); });
  });
  function close(it){
    if(!it) return;
    if(openId===it.id) openId=null;
    it.dataset.state='closing';
    it.querySelector('.stf-btn').setAttribute('aria-expanded','false');
    clearTimeout(timers[it.id]);
    timers[it.id]=setTimeout(function(){ if(it.dataset.state==='closing') it.dataset.state='closed'; },300);
  }
  function openItem(it){
    if(!it) return;
    if(openId&&openId!==it.id){ close(document.getElementById(openId)); }
    openId=it.id;
    clearTimeout(timers[it.id]);
    it.dataset.state='open';
    it.querySelector('.stf-btn').setAttribute('aria-expanded','true');
  }
  function toggle(it){ if(it.dataset.state==='open') close(it); else openItem(it); }

  function fromHash(){
    var h=decodeURIComponent(location.hash.replace(/^#/,''));
    if(!h) return;
    var it=document.getElementById(h);
    if(!it||!it.classList.contains('stf-item')) return;
    openItem(it);
    setTimeout(function(){ it.scrollIntoView({block:'center',behavior:'smooth'}); },80);
  }
  fromHash();
  window.addEventListener('hashchange',fromHash);
})();

/* ================= 关于页动效：滚动入场 + 链路点亮 + 章节目录联动 ================= */
(function(){
  /* 章节目录高亮联动（不依赖动效偏好） */
  var tocLinks = [].slice.call(document.querySelectorAll('#about .about-toc a[href^="#"]'));
  if(tocLinks.length){
    var targets = tocLinks.map(function(a){
      var id = a.getAttribute('href').slice(1);
      return { link: a, el: document.getElementById(id) };
    }).filter(function(item){ return !!item.el; });

    function setActive(link){
      tocLinks.forEach(function(a){ a.classList.toggle('on', a === link); });
    }
    tocLinks.forEach(function(a){
      a.addEventListener('click', function(){ setActive(a); });
    });
    if(targets.length){
      var syncToc = function(){
        var y = window.scrollY + 140;
        var current = targets[0].link;
        for(var i = 0; i < targets.length; i++){
          var top = targets[i].el.getBoundingClientRect().top + window.scrollY;
          if(top <= y) current = targets[i].link;
        }
        setActive(current);
      };
      window.addEventListener('scroll', syncToc, { passive: true });
      syncToc();
    }
  }

  var reduce=false;
  try{ reduce = matchMedia('(prefers-reduced-motion: reduce)').matches; }catch(e){}
  if(reduce){
    var chR = document.getElementById('chain'); if(chR) chR.classList.add('in');
    return;
  }

  /* 1) 首屏下方的区块逐项入场（#chain 位于首屏直接展示，不加隐藏态） */
  var groups = [
    ['#bounds', ['.kick','h2','.bd']],
    ['#sources', ['.kick','h2','.sec-sub','.src','.src-note']],
    ['#demo', ['.kick','h2','.sec-sub']],
    ['.cta', ['.kick','h2','p','.cta-acts']]
  ];
  var items = [];
  groups.forEach(function(g){
    var sec = document.querySelector(g[0]); if(!sec) return;
    var found = [];
    g[1].forEach(function(sel){
      [].slice.call(sec.querySelectorAll(sel)).forEach(function(el){
        if(el.closest('.rv')) return;
        if(el.classList.contains('cstep')) return;
        found.push(el);
      });
    });
    found.forEach(function(el, i){
      el.classList.add('rv');
      el.style.setProperty('--d', Math.min(i,6)*60 + 'ms');
      items.push(el);
    });
  });

  function show(el){ el.classList.add('in'); }
  var vh = window.innerHeight || 900;
  var pending = [];
  items.forEach(function(el){
    if(el.getBoundingClientRect().top < vh * 0.96){ show(el); }
    else{ pending.push(el); }
  });

  if(!('IntersectionObserver' in window)){
    pending.forEach(show);
    var ch0 = document.getElementById('chain'); if(ch0) ch0.classList.add('in');
    return;
  }
  var io = new IntersectionObserver(function(es){
    es.forEach(function(e){ if(e.isIntersecting){ show(e.target); io.unobserve(e.target); } });
  }, {threshold:.08, rootMargin:'0px 0px -4% 0px'});
  pending.forEach(function(el){ io.observe(el); });

  /* 2) 链路：首屏直接点亮 */
  var chain = document.getElementById('chain');
  if(chain){
    chain.classList.add('in');
  }
})();

/* ================= 关于页 05 使用演示播放器 ================= */
(function(){
  var player=document.getElementById('demoPlayer'); if(!player) return;
  var scenes=[].slice.call(player.querySelectorAll('.p-scene'));
  var navs=[].slice.call(player.querySelectorAll('.p-nv'));
  var flows=[].slice.call(player.querySelectorAll('.p-flow span'));
  var steps=[].slice.call(player.querySelectorAll('.p-step'));
  var cap=document.getElementById('demoCap');
  var prog=document.getElementById('demoProg');
  var num=document.getElementById('atsDemoNum'), ring=document.getElementById('atsDemoRing');
  var timer=document.getElementById('mockDemoTimer');
  var timeEl=document.getElementById('demoTime');
  var countEl=document.getElementById('demoCount');
  var bigEl=document.getElementById('demoBig');
  var flowCur=document.getElementById('demoFlowCur');
  var cursors=[].slice.call(player.querySelectorAll('.p-cursor'));
  var CURS=[
    {sx:-108,sy:-42,delay:70,dur:330},
    {sx:118,sy:-38,delay:70,dur:330},
    {sx:-122,sy:-66,delay:70,dur:350},
    {sx:116,sy:-58,delay:70,dur:370}
  ];

  var CAP_KEYS=[
    'about.demo.cap1',
    'about.demo.cap2',
    'about.demo.cap3',
    'about.demo.cap4'
  ];
  var CAP_FALLBACK=[
    '01 · Filter by region, function, and class year with visa & pay shown upfront.',
    '02 · One click to save queues both ATS tailoring and AI Mock prep.',
    '03 · Match keywords against the JD with hit rates and actionable edits.',
    '04 · Six JD-specific questions with a detailed scorecard before applying.'
  ];
  function getCap(i){
    var key = CAP_KEYS[i] || CAP_KEYS[0];
    var fb = CAP_FALLBACK[i] || CAP_FALLBACK[0];
    return (window.LXR_I18N && typeof window.LXR_I18N.t === 'function') ? window.LXR_I18N.t(key, null, fb) : fb;
  }
  var DUR=[1850,1950,2050,2250], HOLD=[900,900,900,900];
  var locked=false;   /* 用户点过章节后停止自动轮转 */
  var hovered=false;  /* 鼠标停在演示上时暂停，避免一直动 */
  var CLICK=[280,280,320,340];
  var STARTS=[], TOTAL=0, lastSec=-1;
  for(var si=0;si<DUR.length;si++){ STARTS[si]=TOTAL; TOTAL+=DUR[si]+HOLD[si]; }
  var idx=0, elapsed=0, last=0, playing=false, raf=0;

  function pad(n){ return (n<10?'0':'')+n; }
  function fmt(ms){ var s=Math.max(0,Math.floor(ms/1000)); return pad(Math.floor(s/60))+':'+pad(s%60); }
  function showTime(ms){ if(timeEl) timeEl.textContent=fmt(ms)+' / '+fmt(TOTAL); }
  function resetCursors(){
    cursors.forEach(function(c,j){
      var s=CURS[j]; if(!s) return;
      c.style.opacity='0';
      c.style.transform='translate('+s.sx+'px,'+s.sy+'px)';
    });
  }
  function moveCursor(){
    var c=scenes[idx] && scenes[idx].querySelector('.p-cursor');
    var s=CURS[idx]; if(!c||!s) return;
    var t=(elapsed-s.delay)/s.dur;
    if(t<0){ c.style.opacity='0'; return; }
    t=Math.min(1,t);
    var e=t*t*(3-2*t);
    c.style.opacity='1';
    c.style.transform='translate('+(s.sx*(1-e)).toFixed(1)+'px,'+(s.sy*(1-e)).toFixed(1)+'px)';
  }
  function markFlow(i){
    var f=flows[i]; if(!f||!flowCur) return;
    flowCur.style.left=f.offsetLeft+'px';
    flowCur.style.width=f.offsetWidth+'px';
  }
  function paint(i){
    var NM=[0,0,1,2];
    scenes.forEach(function(s,j){ s.classList.toggle('on', j===i); });
    navs.forEach(function(n,j){ n.classList.toggle('on', j===NM[i]); });
    flows.forEach(function(f,j){
      f.classList.toggle('on', j===i);
      f.classList.toggle('past', j<i);
    });
    markFlow(i);
    steps.forEach(function(s,j){ s.classList.toggle('on', j===i); });
    if(cap){
      cap.textContent=getCap(i);
      if(player.classList.contains('run')){ cap.classList.remove('in'); void cap.offsetWidth; cap.classList.add('in'); }
    }
    if(countEl) countEl.textContent=pad(i+1)+' / 04';
    if(bigEl) bigEl.textContent=pad(i+1);
    if(i===2 && num){ num.textContent='68%'; if(ring) ring.style.setProperty('--pc',68); }
    if(i===3 && timer){ timer.textContent='25:00'; }
    showTime(STARTS[i]); lastSec=Math.floor(STARTS[i]/1000);
    resetCursors();
  }
  function frame(){
    if(!playing) return;
    var now=Date.now();
    if(hovered){ last=now; raf=requestAnimationFrame(frame); return; }
    if(!last) last=now;
    elapsed += Math.min(120, now-last);
    last=now;
    var dur=DUR[idx], hold=HOLD[idx], p=Math.min(1, elapsed/dur);
    if(idx===2 && num){
      var q=Math.max(0,(elapsed-CLICK[2]))/Math.min(780,DUR[2]-CLICK[2]);
      q=Math.min(1,q);
      var e=1-Math.pow(1-q,3), v=Math.round(68+21*e);
      num.textContent=v+'%';
      if(ring) ring.style.setProperty('--pc', v);
    }
    if(idx===3 && timer){
      var q4=Math.max(0,(elapsed-CLICK[3]))/Math.min(1100,DUR[3]-CLICK[3]);
      q4=Math.min(1,q4);
      var left=25*60-Math.floor(17*(1-Math.pow(1-q4,2)));
      timer.textContent=pad(Math.floor(left/60))+':'+pad(left%60);
    }
    moveCursor();
    var abs=STARTS[idx]+Math.min(elapsed, dur+hold);
    var sec=Math.floor(abs/1000);
    if(sec!==lastSec){ lastSec=sec; showTime(abs); }
    if(prog) prog.style.width=(((idx+Math.min(1, elapsed/(dur+hold)))/4)*100).toFixed(2)+'%';
    if(elapsed>=dur+hold){
      if(locked){ playing=false; if(prog) prog.style.width='100%'; return; }
      idx=(idx+1)%4; elapsed=0; paint(idx); last=0;
    }
    raf=requestAnimationFrame(frame);
  }
  function start(){
    if(playing||locked) return;
    playing=true; elapsed=0; last=0;
    player.classList.add('run');
    cancelAnimationFrame(raf); raf=requestAnimationFrame(frame);
  }
  function go(i){
    player.classList.remove('run');
    scenes.forEach(function(s){ s.classList.remove('on'); });
    idx=i; elapsed=0; last=0;
    void player.offsetWidth;
    player.classList.add('run');
    paint(idx); start();
  }
  player.addEventListener('mouseenter', function(){ hovered=true; });
  player.addEventListener('mouseleave', function(){ hovered=false; last=0; });
  steps.forEach(function(b){
    b.addEventListener('click', function(){ go(parseInt(b.dataset.step,10)||0); });
  });
  scenes.forEach(function(s,j){
    s.addEventListener('click', function(){
      locked=true;   /* 只要用户点过，就不再自动轮转 */
      if(j===idx) return;
      /* 折叠板的总高度是恒定的（展开的那一章 + 另外三章的标题行），换章不会改变文档高度，
         所以这里不需要任何滚动补偿。以前那条「把被点章节拉回原位」的补偿，在
         html{scroll-behavior:smooth} 下变成一次平滑滚动，看起来就是点一下页面往下溜一格。 */
      go(j);
    });
  });
  paint(0);
  if(window.LXR_I18N && typeof window.LXR_I18N.onChange === 'function'){
    window.LXR_I18N.onChange(function(){
      if(cap) cap.textContent = getCap(idx);
      markFlow(idx);
    });
  }
  if(prog) prog.style.width='0%';
  window.addEventListener('resize', function(){ markFlow(idx); });
  window.addEventListener('load', function(){ markFlow(idx); });
  try{ if(document.fonts && document.fonts.ready) document.fonts.ready.then(function(){ markFlow(idx); }); }catch(e){}

  var reduce=false;
  try{ reduce=matchMedia('(prefers-reduced-motion: reduce)').matches; }catch(e){}
  if(reduce) return;

  if('IntersectionObserver' in window){
    var io=new IntersectionObserver(function(es){
      if(es.some(function(e){return e.isIntersecting;})){ start(); io.disconnect(); }
    },{threshold:.35});
    io.observe(player);
  } else { start(); }
})();
