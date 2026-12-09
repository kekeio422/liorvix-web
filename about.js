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

/* ================= 关于页动效：数字累计 + 滚动入场 + 链路点亮 ================= */
(function(){
  var reduce=false;
  try{ reduce = matchMedia('(prefers-reduced-motion: reduce)').matches; }catch(e){}
  if(reduce) return;

  /* 纸张抬起来（#about 拿到 .in）之后再开始：否则用户在首页看岗位时数字已经跑完了。
     章节转场的脚本负责加 .in；这里再挂一个 IntersectionObserver 兜底。 */
  function whenAboutIn(fn){
    var host = document.getElementById('about');
    if(!host || host.classList.contains('in')){ fn(); return; }
    var done = false;
    function fire(){ if(done) return; done = true; fn(); }
    if(!('MutationObserver' in window)){ fire(); return; }
    var mo = new MutationObserver(function(){
      if(host.classList.contains('in')){ mo.disconnect(); fire(); }
    });
    mo.observe(host, {attributes:true, attributeFilter:['class']});
    if('IntersectionObserver' in window){
      var io = new IntersectionObserver(function(es){
        if(es.some(function(e){ return e.isIntersecting; })){ io.disconnect(); mo.disconnect(); fire(); }
      }, {threshold:0, rootMargin:'-40% 0px 0px 0px'});
      io.observe(host.querySelector('.about-sheet') || host);
    }
  }

  /* 1) Hero 数据累计 */
  [].slice.call(document.querySelectorAll('.hero-stats b')).forEach(function(el, idx){
    var txt = el.textContent || '';
    var m = txt.match(/([0-9][0-9,]*)/);
    if(!m) return;
    var target = parseInt(m[1].replace(/,/g,''),10);
    if(!target) return;
    var pre = txt.slice(0, m.index);
    var suf = txt.slice(m.index + m[1].length);
    var comma = m[1].indexOf(',') > -1;
    var dur = 1000 + idx*140, t0 = 0;
    function fmt(v){ return comma ? v.toLocaleString('en-US') : String(v); }
    el.textContent = pre + '0' + suf;
    whenAboutIn(function(){
      setTimeout(function(){
        requestAnimationFrame(function step(ts){
          if(!t0) t0 = ts;
          var p = Math.min(1, (ts - t0) / dur);
          var e = 1 - Math.pow(1 - p, 3);
          el.textContent = pre + fmt(Math.round(target * e)) + suf;
          if(p < 1) requestAnimationFrame(step);
        });
      }, 120 + idx*110);
    });
  });

  /* 2) 区块逐项入场 */
  var groups = [
    ['#why', ['.kick','h2','.note p','.sig','.prin']],
    ['#chain', ['.kick','h2','.sec-sub']],
    ['#bounds', ['.kick','h2','.bd']],
    ['#sources', ['.kick','h2','.sec-sub','.src','.src-note']],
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
      el.style.setProperty('--d', Math.min(i,6)*70 + 'ms');
      items.push(el);
    });
  });

  function show(el){ el.classList.add('in'); }
  if(!('IntersectionObserver' in window)){
    items.forEach(show);
    var ch0 = document.getElementById('chain'); if(ch0) ch0.classList.add('in');
    return;
  }
  var io = new IntersectionObserver(function(es){
    es.forEach(function(e){ if(e.isIntersecting){ show(e.target); io.unobserve(e.target); } });
  }, {threshold:.12, rootMargin:'0px 0px -6% 0px'});
  items.forEach(function(el){ io.observe(el); });

  /* 3) 链路：进入视口后整条点亮 */
  var chain = document.getElementById('chain');
  if(chain){
    if(chain.getBoundingClientRect().top < window.innerHeight*0.9){ chain.classList.add('in'); }
    else{
      var io2 = new IntersectionObserver(function(es){
        es.forEach(function(e){ if(e.isIntersecting){ chain.classList.add('in'); io2.disconnect(); } });
      }, {threshold:.2});
      io2.observe(chain);
    }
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

  var CAPS=[
    '01 · 地区、职能、届别三层过滤，签证与薪资直接标在卡片上。',
    '02 · 一次收藏，同时生成 ATS 与 AI Mock 两条待办。',
    '03 · 按 JD 对齐关键词，给命中率与可直接采纳的改法。',
    '04 · 同一份 JD 出 6 道题，答完看分项报告再决定投不投。'
  ];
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
      cap.textContent=CAPS[i];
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
      /* 前面章节收起会改变文档流：切换后把被点章节拉回原位（滚动补偿），避免视觉跳动 */
      var before=s.getBoundingClientRect().top;
      go(j);
      function settle(){ var d=s.getBoundingClientRect().top-before; if(Math.abs(d)>0.5) document.documentElement.scrollTop += d; }
      settle();
      requestAnimationFrame(function(){ settle(); requestAnimationFrame(settle); });
    });
  });
  paint(0);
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
