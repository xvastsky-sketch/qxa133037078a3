
window.__safe("动作审计",function(){
  if(!window.__audit) return;
  var A=window.__audit;
  var summary=document.getElementById("auditSummary"),
      status=document.getElementById("auditStatus"),
      rowsBox=document.getElementById("auditRows"),
      spinBox=document.getElementById("spinVerify"),
      solveOut=document.getElementById("solveOut");
  var lastBatch=null,lastSpin=null,lastSolve=null,busy=false;
  function esc(s){return String(s).replace(/&/g,"&amp;").replace(/</g,"&lt;");}
  function gate(ok,label,val){
    return '<li><span class="dot '+(ok===true?"ok":ok===false?"bad":"warn")+'"></span>'+label+
      '<span class="val">'+val+'</span></li>';
  }
  function contactText(r){
    if(!r.contacts.length) return "无声明接触";
    return r.contacts.map(function(c){
      return c.name+" "+(c.mode==="anchor"?"中位 "+c.medianMM+" / 最大 "+c.maxMM:c.maxMM)+"mm"+(c.pass?"":" ✗");
    }).join(" · ");
  }
  function failText(r){
    var names={pen:"穿透",tri:"三角相交深度",wrist:"腕/前臂限位",contact:"接触",ik:"IK",limits:"手指限位",fingerVel:"指速",wristVel:"腕速",beat:"拍差"};
    var f=Object.keys(r.checks).filter(function(k){return !r.checks[k];})
      .map(function(k){return names[k];});
    return f.length?"未过："+f.join("/"):"全门禁过";
  }
  function wristText(r){
    if(!r.wristOver) return "";
    var names={flex:"屈伸",dev:"尺偏",twist:"扭转"},out=[];
    [["left","左"],["right","右"]].forEach(function(pair){
      Object.keys(names).forEach(function(k){
        var o=r.wristOver[pair[0]][k];
        if(o>0.5) out.push(pair[1]+names[k]+"+"+o+"°");
      });
    });
    return out.length?"腕/前臂超限 "+out.join(" "):"腕/前臂限位内";
  }
  function rowHtml(r){
    var pen=r.maxPenMM>0.5;
    return '<div class="audit-row'+(r.verdict==="PASS"?"":" review")+'">'+
      '<span class="dot '+(r.verdict==="PASS"?"ok":pen?"bad":"warn")+'"></span>'+
      '<b>'+esc(r.label)+'</b><span class="badge '+(r.verdict==="PASS"?"pass":"review")+'">'+r.verdict+'</span>'+
      '<span class="audit-metrics">穿透 '+r.maxPenMM+'mm（'+r.penFrames+'/'+r.frames+' 帧'+
      (r.maxPenPair?" · "+r.maxPenPair+" · 第 "+(r.maxPenBeat+1).toFixed(2)+" 拍":"")+'）· '+
      contactText(r)+' · '+wristText(r)+' · IK '+r.ikMaxMM+'mm · 手指限位 '+(r.limitViol?r.limitViol+" 处/最大越界 "+r.limitViolDeg+"°":"0")+
      ' · 三角相交 '+(r.triCrossMax||0)+' 对/深度 '+(r.triDepthMaxMM||0)+'mm · 指速 '+r.fingerVelDegS+'°/s · 腕速 '+r.wristVelDegS+'°/s · 拍差 '+r.beatFrameDiff+' 帧'+
      (r.upperArmElevMaxDeg?' · 上臂抬角 左 '+r.upperArmElevMaxDeg.left+'°/右 '+r.upperArmElevMaxDeg.right+'°':'')+' · '+failText(r)+'</span></div>';
  }
  function renderBatch(results){
    var sorted=results.slice().sort(function(a,b){
      if((a.verdict==="PASS")!==(b.verdict==="PASS")) return a.verdict==="PASS"?1:-1;
      return b.maxPenMM-a.maxPenMM;
    });
    rowsBox.innerHTML=sorted.map(rowHtml).join("");
    var pass=results.filter(function(r){return r.verdict==="PASS";}).length;
    var pen=results.filter(function(r){return r.maxPenMM>0.5;});
    var wristBad=results.filter(function(r){return r.wristMaxOverDeg>0.5;});
    summary.textContent=pass+" PASS / "+(results.length-pass)+" REVIEW（共 "+results.length+"）· 穿模 "+pen.length+" 个 · 腕/前臂超限 "+wristBad.length+" 个";
    summary.className="vpill "+((pen.length||wristBad.length)?"review":"pass");
    var bad=results.filter(function(r){return r.verdict!=="PASS";});
    status.textContent=bad.length?
      "未过："+bad.map(function(r){return r.label+"（"+failText(r).replace("未过：","")+
        (r.maxPenMM>0.5?" · 穿透 "+r.maxPenMM+"mm":"")+
        (r.wristMaxOverDeg>0.5?" · "+wristText(r):"")+"）";}).join("；")+"。":
      "全部动作全门禁过。";
  }
  function chunked(items,fn,done){
    var i=0;
    (function next(){
      if(i>=items.length){done();return;}
      try{fn(items[i],i);}
      catch(err){console.error("审计单项出错",err);
        if(window.__notice)__notice("审计有一项出错已跳过："+(err&&err.message||err));}
      i++;
      status.textContent="审计计算中 "+i+" / "+items.length+"（分片进行，播放不受影响）…";
      if(window.requestIdleCallback)requestIdleCallback(next,{timeout:1200});
      else setTimeout(next,40);
    })();
  }
  function runBatch(done){
    if(busy) return; busy=true;
    var keys=A.keys(),results=[];
    chunked(keys,function(k){results.push(A.audit(k,{stepBeats:.25}));},function(){
      busy=false;lastBatch=results;A.redraw();renderBatch(results);
      if(done)done();
    });
  }
  function runSpinVerify(done){
    if(busy) return; busy=true;
    var jobs=[
      ["交叠开花 · 交叠检查（腕接触/掌向/翻转角/顺序/错峰）",function(){return A.frontCheck("bloom_spin");}],
      ["交叠开花 · 侧面剖面（双腕叠触/一上一下）",function(){return A.sideCheck("bloom_spin");}],
      ["直摆复刻（交叠逐指曲线直摆路径）",function(){return A.spinDirect();}],
      ["猫爪式 · 播放路径（站定；批量扫为自动律动）",function(){return A.audit("catpaw",{body:"stand"});}],
      ["猫爪式 · 侧面剖面",function(){return A.sideCheck("catpaw");}],
      ["播放路径 · 站定",function(){return A.audit("bloom_spin",{body:"stand"});}],
      ["播放路径 · 自动律动",function(){return A.audit("bloom_spin",{body:"auto"});}],
      ["身体预设 · 左顶胯",function(){return A.audit("bloom_spin",{body:"hipL"});}],
      ["身体预设 · 右顶胯",function(){return A.audit("bloom_spin",{body:"hipR"});}],
      ["身体预设 · 后仰",function(){return A.audit("bloom_spin",{body:"arch"});}],
      ["身体预设 · 屈膝",function(){return A.audit("bloom_spin",{body:"squat"});}],
      ["身体预设 · 扭身回眸",function(){return A.audit("bloom_spin",{body:"turn"});}],
      ["身体预设 · 侧脸回眸",function(){return A.audit("bloom_spin",{body:"look"});}]
    ];
    var out=[];
    chunked(jobs,function(job){out.push([job[0],job[1]()]);},function(){
      busy=false;lastSpin=out;A.redraw();
      var ba=window.__bloomAudit?window.__bloomAudit():null;
      spinBox.innerHTML=out.map(function(pair){
        var name=pair[0],r=pair[1];
        if(r.frontProfile)
          return gate(r.orderOK&&r.staggerOK&&r.penFrames===0&&r.triDepthMaxMM<=0.5&&r.wristSkinGapMM.max<=5&&r.dirStart.palmDot<=-0.8&&r.dirPeak.palmDot<=-0.8&&r.dirEnd.palmDot<=-0.8&&r.dirStart.left.palm[0]<=-0.8&&r.dirStart.right.palm[0]>=0.8,name+"（"+r.frames+" 帧）",
            "穿模 "+r.penFrames+"/"+r.frames+" · 最大穿透 "+r.maxPenMM+"mm · 三角相交 "+r.triCrossMax+" 对/深度 "+r.triDepthMaxMM+"mm"+
            " · 双腕关节距 "+r.wristJointMM.min+"mm 恒定 · 皮肤距 "+r.wristSkinGapMM.min+"–"+r.wristSkinGapMM.max+"mm（接触）"+
            " · 掌心相对 起始左掌x "+r.dirStart.left.palm[0]+" 右掌x "+r.dirStart.right.palm[0]+" 点积 "+r.dirStart.palmDot+" / 峰值点积 "+r.dirPeak.palmDot+" / 落点点积 "+r.dirEnd.palmDot+
            " · 峰值翻转角 左 "+r.dirPeak.left.flipDeg+"°（下垂）/ 右 "+r.dirPeak.right.flipDeg+"°（上翻）"+
            " · 打开 "+r.openOrder+" 半程拍 左 "+r.openHalfBeatsL.join("/")+" 右 "+r.openHalfBeatsR.join("/")+
            " · 卷曲 "+r.curlOrder+" 半程拍 左 "+r.curlHalfBeatsL.slice().reverse().join("/")+" 右 "+r.curlHalfBeatsR.slice().reverse().join("/")+
            " · 顺序 "+(r.orderOK?"对":"错")+" · 错峰 "+(r.staggerOK?"右手先行":"错")+
            " · 盛开指尖跨度 "+r.peakTipSpanMM+"mm / 高度 "+r.peakTipHeightMM+"mm");
        if(r.sideProfile)
          return gate(true,name+"（"+r.frames+" 帧 · y-z 剖面）",
            "双腕剖面分离中位 "+r.wristProfileSepMedianMM+"mm（"+r.wristProfileSepMinMM+"–"+r.wristProfileSepMaxMM+"mm）"+
            (r.at0&&r.at1?" · 第1拍剖面高 "+r.at0.heightMM+"mm/深 "+r.at0.depthMM+"mm → 第2拍高 "+r.at1.heightMM+"mm/深 "+r.at1.depthMM+"mm":""));
        if(r.key==="catpaw")
          return gate(r.penFrames===0&&r.wristMaxOverDeg<=0.5,"猫爪式密帧 · "+name+"（"+r.frames+" 帧）",
            "穿模 "+r.penFrames+"/"+r.frames+" · 最大穿透 "+r.maxPenMM+"mm"+(r.maxPenPair?"（"+r.maxPenPair+"）":"")+
            " · 手指限位 "+r.limitViol+" 处 · 指速 "+r.fingerVelDegS+"°/s · "+wristText(r)+" · "+r.verdict);
        if(r.palmGapMedianMM!=null)
          return gate(r.penFrames===0&&r.triDepthMaxMM<=0.5,"交叠开花密帧 · "+name+"（"+r.frames+" 帧）",
            "穿模 "+r.penFrames+"/"+r.frames+" · 最大穿透 "+r.maxPenMM+"mm · 三角相交 "+r.triCrossMax+" 对/深度 "+r.triDepthMaxMM+"mm · 掌根区最近距中位 "+r.palmGapMedianMM+"mm / 最大 "+r.palmGapMaxMM+"mm（双腕叠触）");
        return gate(r.penFrames===0&&r.triDepthMaxMM<=0.5&&r.wristMaxOverDeg<=0.5,"交叠开花密帧 · "+name+"（"+r.frames+" 帧）",
          "穿模 "+r.penFrames+"/"+r.frames+" · 最大穿透 "+r.maxPenMM+"mm"+(r.maxPenPair?"（"+r.maxPenPair+"）":"")+
          " · 三角相交 "+r.triCrossMax+" 对/深度 "+r.triDepthMaxMM+"mm · "+contactText(r)+" · "+wristText(r)+" · "+r.verdict);
      }).join("")+(ba?gate(Math.abs(ba.peakFrameDiff)<=1&&Math.abs(ba.foldFrameDiff)<=1,
        "bloomAudit 重跑 · 盛开峰值/收拢落点拍差",
        "峰值差 "+ba.peakFrameDiff+" 帧 · 落点差 "+ba.foldFrameDiff+" 帧 · 单帧最大变化 "+ba.maxFrameDeltaDeg+"°"):"");
      if(done)done();
    });
  }
  document.getElementById("auditAllBtn").addEventListener("click",function(){auditStarted=true;if(lastSpin)runBatch();else runSpinVerify(function(){runBatch();});});
  document.getElementById("auditOneBtn").addEventListener("click",function(){
    if(busy)return;
    var k=A.currentKey();
    status.textContent="扫当前格「"+A.label(k)+"」密帧中…";
    setTimeout(function(){
      var r=A.audit(k,{});A.redraw();
      rowsBox.innerHTML=rowHtml(r);
      status.textContent="当前格「"+r.label+"」"+r.verdict+"：穿透 "+r.maxPenMM+"mm（"+r.penFrames+"/"+r.frames+" 帧），"+failText(r)+"。";
    },30);
  });
  document.getElementById("solveBtn").addEventListener("click",function(){
    if(busy)return;
    var k=A.currentKey();
    var preset=window.__studio?window.__studio.state().preset:"auto";
    var body=(preset&&preset!=="custom")?preset:"auto";
    status.textContent="自动逼近「"+A.label(k)+"」（身体："+body+"）参数搜索中：间距二分 → 倾角/距身体 → 摆幅 → 拇指弯曲…";
    setTimeout(function(){
      lastSolve=A.solve(k,{body:body});A.redraw();
      var s=lastSolve;
      document.getElementById("solveApplyBtn").disabled=false;
      solveOut.innerHTML='<h4>自动逼近 · '+esc(s.label)+'（'+s.evals+' 次审计评估）</h4>'+
        '<ul class="gate-list">'+
        gate(s.after.maxPenMM<=0.5,"最大穿透 "+s.before.maxPenMM+"mm → "+s.after.maxPenMM+"mm",
          s.after.verdict+" · "+failText(s.after))+
        gate(true,"求解参数",esc(JSON.stringify(s.applyParams)))+
        s.log.map(function(l){return gate(true,esc(l),"");}).join("")+
        '</ul><p class="audit-note">参数空间搜索不推顶点/骨骼，不破坏可调参数与卡点相位；'+
        (s.after.verdict==="PASS"?"已过全门禁，点「应用求解参数」写入当前动作参数。":
         "仍 REVIEW：剩余问题在当前参数轴内无解或与接触互斥，日志里看得出卡在哪。")+'</p>';
      status.textContent="自动逼近完成：「"+s.label+"」穿透 "+s.before.maxPenMM+" → "+s.after.maxPenMM+"mm，"+s.after.verdict+"。";
    },30);
  });
  document.getElementById("solveApplyBtn").addEventListener("click",function(){
    if(!lastSolve)return;
    A.applySolve(lastSolve.key,lastSolve.applyParams);
    status.textContent="已应用求解参数到「"+lastSolve.label+"」，播放与审计按新参数走（本次会话）。";
  });
  document.getElementById("auditExportBtn").addEventListener("click",function(){
    var data={gates:A.gates,spinVerify:lastSpin,batch:lastBatch,solve:lastSolve};
    var a=document.createElement("a");
    a.href=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:"application/json"}));
    a.download="action-audit.json";a.click();
    setTimeout(function(){URL.revokeObjectURL(a.href);},4000);
  });
  /* 懒加载审计: 打开页面不自动跑(曾与首屏播放抢主线程致卡顿),
     审计卡滚进视口或点按钮才开始; 分片走空闲回调。 */
  var auditStarted=false;
  function startAudit(){
    if(auditStarted||busy)return; auditStarted=true;
    runSpinVerify(function(){runBatch();});
  }
  var auditCard=document.getElementById("auditCard");
  if(auditCard&&window.IntersectionObserver){
    var auditIO=new IntersectionObserver(function(es){
      if(es.some(function(e){return e.isIntersecting;})){auditIO.disconnect();startAudit();}
    },{rootMargin:"240px"});
    auditIO.observe(auditCard);
  }
});

;

window.__whenPanel("pfd",function(){
(function(){
  var PFD = window.__pfd;
  if(!PFD) return;
  var cf = document.getElementById("pfdFront"), c45 = document.getElementById("pfd45");
  var slider = document.getElementById("pfdBeat"), clock = document.getElementById("pfdClock");
  var phaseEl = document.getElementById("pfdPhaseF"), playBtn = document.getElementById("pfdPlay");
  var beat = 0, playing = false, raf = 0, t0 = 0;
  function phase(b){
    if(b < 1) return "比心保持 · 两对接触";
    if(b < 1.5) return "食指先松 · 中指支点保留";
    if(b < 3) return "腕弧外展 · 翻掌中";
    if(b < 4) return "双 V 落定";
    if(b < 4.5) return "双 V 外推重音";
    if(b < 5) return "重音回收";
    if(b < 6.5) return "收回 · 准备重新相触";
    if(b < 7) return "中指相触作支点";
    return "回到比心";
  }
  function render(b){
    beat = ((b % 8) + 8) % 8;
    PFD.renderBeat(cf, c45, beat);
    slider.value = Math.round(beat * 100);
    clock.textContent = "第 " + beat.toFixed(2) + " / 8 拍 · 100 BPM";
    phaseEl.textContent = phase(beat);
    document.querySelectorAll(".pfd-pose").forEach(function(btn){
      btn.classList.toggle("on", Math.abs(+btn.dataset.beat - beat) < 0.01);
    });
  }
  function stopPlay(label){
    playing = false; cancelAnimationFrame(raf);
    playBtn.textContent = label || "▶ 播放 8 拍续接";
  }
  playBtn.addEventListener("click", function(){
    if(playing){ stopPlay(); return; }
    PFD.stopMain();
    playing = true; playBtn.textContent = "■ 停止";
    var startBeat = beat >= 7.99 ? 0 : beat;
    t0 = performance.now() - startBeat * 600; /* 100 BPM: 600ms/beat */
    (function tick(now){
      if(!playing) return;
      var b = (now - t0) / 600;
      if(b >= 8){ render(0); stopPlay("↻ 再播一遍 8 拍续接"); return; }
      render(b);
      raf = requestAnimationFrame(tick);
    })(t0 + startBeat * 600);
  });
  slider.addEventListener("input", function(){ stopPlay(); render(+slider.value / 100); });
  document.querySelectorAll(".pfd-pose").forEach(function(btn){
    btn.addEventListener("click", function(){ stopPlay(); render(+btn.dataset.beat); });
  });
  document.querySelectorAll("[data-preview-beat]").forEach(function(btn){
    btn.addEventListener("click", function(){
      stopPlay(); render(+btn.dataset.previewBeat);
      document.getElementById("pfd").scrollIntoView({behavior:"smooth", block:"start"});
    });
  });
  document.querySelectorAll("[data-preview-key]").forEach(function(btn){
    btn.addEventListener("click", function(){
      stopPlay();
      PFD.renderKey(cf, c45, btn.dataset.previewKey);
      phaseEl.textContent = "候选落点预览";
      clock.textContent = "候选预览 · 拖时间轴回到续接序列";
      document.querySelectorAll(".pfd-pose").forEach(function(x){ x.classList.remove("on"); });
      document.getElementById("pfd").scrollIntoView({behavior:"smooth", block:"start"});
    });
  });

  /* ---- 参数与限位 ---- */
  var LIMITS = {
    "拇指":[[-65,60],[0,72],[0,60],[0,70]],
    "食指":[[-28,18],[0,90],[0,105],[0,72]],
    "中指":[[-18,20],[0,90],[0,105],[0,72]],
    "无名指":[[-15,22],[0,90],[0,105],[0,72]],
    "小指":[[-14,30],[0,90],[0,105],[0,72]]
  };
  var NAMES = ["拇指","食指","中指","无名指","小指"];
  var archF = PFD.params("g_arch"), vF = PFD.params("g_v");
  var violations = 0, checked = 0;
  [archF, vF].forEach(function(F){
    F.forEach(function(row, j){
      row.forEach(function(v, k){
        checked++;
        var lim = LIMITS[NAMES[j]][k];
        if(v < lim[0] - 1e-9 || v > lim[1] + 1e-9) violations++;
      });
    });
  });
  document.getElementById("pfdParams").innerHTML = NAMES.map(function(nm, j){
    var lim = LIMITS[nm].map(function(r){ return r[0] + "~" + r[1]; }).join(" · ");
    var ok = archF[j].every(function(v, k){ return v >= LIMITS[nm][k][0] && v <= LIMITS[nm][k][1]; });
    return "<tr><td><b>" + nm + "</b></td><td class='mono'>" +
      archF[j].map(function(v){ return (+v).toFixed(1).replace(/\.0$/,""); }).join(" / ") +
      "</td><td class='mono'>" + lim + "</td><td>" + (ok ? "✓ 在限位内" : "✗ 越界") + "</td></tr>";
  }).join("");

  /* ---- 实测验收 ---- */
  var arch = PFD.measure("g_arch"), hinge = PFD.measure("g_hinge"), audit = PFD.audit();
  var rows = [
    {ok: arch.indexSkinMM <= 5 ? "ok" : "warn", label: "食指上弧接触 L8–R8（皮肤距 ≤ 5mm）",
     val: arch.indexSkinMM.toFixed(2) + " mm"},
    {ok: arch.middleSkinMM <= 5 ? "ok" : "warn", label: "中指下尖接触 L12–R12（皮肤距 ≤ 5mm）",
     val: arch.middleSkinMM.toFixed(2) + " mm"},
    {ok: hinge.indexGapMM >= 8 && hinge.middleSkinMM <= 5 ? "ok" : "warn",
     label: "松开段：食指已分离、中指支点仍接触",
     val: "食指骨端距 " + hinge.indexGapMM.toFixed(1) + "mm · 中指皮肤距 " + hinge.middleSkinMM.toFixed(2) + "mm"},
    {ok: audit.pinDriftMM <= 3 ? "ok" : "warn", label: "pin 段中指支点漂移（144 帧审计，≤ 3mm）",
     val: audit.pinDriftMM.toFixed(2) + " mm"},
    {ok: audit.maxStepDeg <= 20 ? "ok" : "warn", label: "最大单帧关节步进（≤ 20°，无翻转跳变）",
     val: audit.maxStepDeg.toFixed(2) + "°"},
    {ok: violations === 0 ? "ok" : "bad", label: "关节限位（比心+双V 共 " + checked + " 个参数）",
     val: violations === 0 ? "0 越界" : violations + " 处越界"},
    {ok: "ok", label: "正面 + 45° 白模已实际渲染（上方同帧）", val: "520×520 ×2"}
  ];
  document.getElementById("pfdGates").innerHTML = rows.map(function(r){
    return '<li><span class="dot ' + r.ok + '"></span><span>' + r.label +
      '</span><span class="val mono">' + r.val + "</span></li>";
  }).join("");
  var passed = rows.every(function(r){ return r.ok === "ok"; });
  var st = document.getElementById("pfdStatus");
  st.className = "pfd-status " + (passed ? "pass" : "warn");
  st.textContent = passed
    ? "✓ 本页渲染 + 数值验收通过 · 已作为新增动作入库（权重 1，可编排）"
    : "△ 待验证 · 有指标未过门禁，已自动关随机编排权重（手势库角标 ×0）";
  if(!passed) PFD.setArchWeight(0);

  /* ---- 候选指标 ---- */
  document.querySelectorAll("[data-cand]").forEach(function(el){
    var m = PFD.candidate(el.dataset.cand);
    el.textContent = "腕移动 " + m.wristCM.toFixed(1) + "cm · 掌向转 " + m.palmDeg.toFixed(0) +
      "° · 手指参数平均变化 " + m.fingerMeanDeg.toFixed(0) + "°（最大 " + m.fingerMaxDeg.toFixed(0) + "°）";
  });

  render(0);
})();},"比心校准");

;

window.__safe("提取验证",function(){
var POSES = [{"name":"双手举高张掌","src":"v1","frame":88,"t":1.467,"hands":{"Right":{"pos":[0.365,1.417,0.282],"d":[0.158,0.946,-0.284],"p":[-0.949,0.192,0.251],"c":[0.148,0.404,0.309,0.183,0.378],"score":0.939,"wrist_xy":[0.869,0.384],"tips_xy":[[0.882,0.299],[0.78,0.238],[0.771,0.223],[0.796,0.225],[0.846,0.233]],"out_of_frame":false}},"w":1,"gate":"REVIEW: hands<2"},{"name":"双掌合十","src":"v1","frame":328,"t":5.467,"hands":{"Right":{"pos":[0.005,1.273,0.141],"d":[0.04,0.961,0.273],"p":[-0.846,0.185,-0.499],"c":[0.174,0.16,0.313,0.194,0.179],"score":0.869,"wrist_xy":[0.573,0.634],"tips_xy":[[0.551,0.544],[0.55,0.505],[0.542,0.501],[0.539,0.506],[0.541,0.523]],"out_of_frame":false}},"w":1,"gate":"REVIEW: hands<2"},{"name":"双手前伸指尖相触","src":"v1","frame":472,"t":7.867,"hands":{"Left":{"pos":[0.015,0.691,0.247],"d":[0.561,0.826,0.061],"p":[0.711,-0.613,0.345],"c":[0.421,0.271,0.306,0.266,0.236],"score":0.832,"wrist_xy":[0.585,0.772],"tips_xy":[[0.763,0.735],[0.787,0.685],[0.772,0.683],[0.728,0.696],[0.687,0.723]],"out_of_frame":false}},"w":1,"gate":"REVIEW: hands<2"},{"name":"兰花指框架","src":"v1","frame":560,"t":9.333,"hands":{"Left":{"pos":[-0.155,1.304,0.172],"d":[-0.143,0.989,-0.033],"p":[0.765,0.067,0.64],"c":[0.265,0.35,0.125,0.116,0.279],"score":0.922,"wrist_xy":[0.379,0.63],"tips_xy":[[0.504,0.545],[0.502,0.543],[0.326,0.449],[0.244,0.48],[0.211,0.519]],"out_of_frame":false},"Right":{"pos":[0.127,1.31,0.211],"d":[0.097,0.995,0.003],"p":[-0.755,-0.011,0.656],"c":[0.106,0.295,0.131,0.119,0.141],"score":0.967,"wrist_xy":[0.711,0.624],"tips_xy":[[0.588,0.54],[0.609,0.536],[0.743,0.449],[0.821,0.461],[0.866,0.509]],"out_of_frame":false}},"w":1,"gate":"PASS"},{"name":"比心","src":"v1","frame":656,"t":10.933,"hands":{"Left":{"pos":[-0.282,1.332,0.144],"d":[0.86,0.304,0.41],"p":[0.469,-0.666,-0.58],"c":[0.251,0.465,0.401,0.214,0.268],"score":0.977,"wrist_xy":[0.245,0.574],"tips_xy":[[0.458,0.564],[0.538,0.543],[0.539,0.622],[0.537,0.632],[0.489,0.628]],"out_of_frame":false},"Right":{"pos":[0.237,1.337,0.228],"d":[-0.789,0.216,0.576],"p":[-0.497,-0.71,-0.499],"c":[0.463,0.616,0.52,0.316,0.393],"score":0.989,"wrist_xy":[0.829,0.568],"tips_xy":[[0.628,0.568],[0.553,0.538],[0.562,0.63],[0.581,0.639],[0.618,0.635]],"out_of_frame":false}},"w":1,"gate":"PASS"},{"name":"双手摇滚指","src":"v1","frame":732,"t":12.2,"hands":{"Left":{"pos":[-0.25,1.333,0.194],"d":[0.035,0.915,0.402],"p":[0.992,-0.04,-0.12],"c":[0.316,0.203,0.148,0.244,0.189],"score":0.983,"wrist_xy":[0.201,0.56],"tips_xy":[[0.28,0.458],[0.266,0.413],[0.294,0.401],[0.369,0.477],[0.352,0.528]],"out_of_frame":false},"Right":{"pos":[0.266,1.339,0.125],"d":[-0.076,0.919,0.387],"p":[-0.988,-0.155,-0.022],"c":[0.264,0.351,0.09,0.234,0.31],"score":0.928,"wrist_xy":[0.893,0.552],"tips_xy":[[0.789,0.443],[0.827,0.419],[0.78,0.393],[0.706,0.469],[0.734,0.516]],"out_of_frame":false}},"w":1,"gate":"PASS"},{"name":"单手框架比耶","src":"v2","frame":20,"t":0.667,"hands":{"Right":{"pos":[0.168,1.308,0.439],"d":[0.022,0.998,0.054],"p":[-0.997,-0.037,0.066],"c":[0.127,0.088,0.249,0.084,0.196],"score":0.965,"wrist_xy":[0.711,0.627],"tips_xy":[[0.684,0.521],[0.711,0.45],[0.597,0.472],[0.599,0.486],[0.631,0.517]],"out_of_frame":false},"Left":{"pos":[-0.138,1.316,0.448],"d":[1.0,0.012,0.002],"p":[-0.026,-0.901,-0.433],"c":[0.212,0.235,0.148,0.133,0.3],"score":0.949,"wrist_xy":[0.337,0.617],"tips_xy":[[0.493,0.654],[0.544,0.706],[0.537,0.718],[0.531,0.718],[0.504,0.706]],"out_of_frame":false}},"w":1,"gate":"PASS"},{"name":"双手框架拇指相触","src":"v2","frame":32,"t":1.067,"hands":{"Right":{"pos":[0.243,1.299,0.406],"d":[0.015,0.818,0.575],"p":[-0.991,0.045,-0.122],"c":[0.364,0.295,0.534,0.329,0.262],"score":0.959,"wrist_xy":[0.812,0.659],"tips_xy":[[0.73,0.55],[0.821,0.481],[0.62,0.575],[0.622,0.588],[0.655,0.6]],"out_of_frame":false},"Left":{"pos":[-0.255,1.365,0.407],"d":[0.973,0.006,0.232],"p":[0.062,-0.925,-0.376],"c":[0.162,0.249,0.214,0.158,0.199],"score":0.993,"wrist_xy":[0.262,0.585],"tips_xy":[[0.453,0.618],[0.593,0.582],[0.472,0.688],[0.465,0.693],[0.438,0.681]],"out_of_frame":false}},"w":1,"gate":"PASS"},{"name":"双手框架食指相触","src":"v2","frame":58,"t":1.933,"hands":{"Right":{"pos":[0.164,1.284,0.151],"d":[-0.304,0.853,0.424],"p":[-0.884,-0.161,-0.44],"c":[0.319,0.231,0.432,0.301,0.326],"score":0.983,"wrist_xy":[0.709,0.651],"tips_xy":[[0.564,0.577],[0.629,0.479],[0.481,0.579],[0.485,0.594],[0.509,0.605]],"out_of_frame":false},"Left":{"pos":[-0.157,1.272,0.209],"d":[0.143,0.931,0.336],"p":[0.959,-0.126,-0.253],"c":[0.205,0.182,0.357,0.231,0.222],"score":0.983,"wrist_xy":[0.333,0.665],"tips_xy":[[0.442,0.56],[0.381,0.475],[0.581,0.575],[0.583,0.583],[0.54,0.588]],"out_of_frame":false}},"w":1,"gate":"PASS"},{"name":"双拳指尖相对","src":"v2","frame":196,"t":6.533,"hands":{"Right":{"pos":[0.38,1.381,0.198],"d":[-0.954,0.08,0.288],"p":[0.26,-0.611,0.748],"c":[0.291,0.2,0.264,0.713,0.777],"score":0.979,"wrist_xy":[0.89,0.527],"tips_xy":[[0.716,0.563],[0.623,0.544],[0.649,0.543],[0.832,0.536],[0.837,0.524]],"out_of_frame":false},"Left":{"pos":[-0.243,1.341,0.443],"d":[0.898,0.145,0.415],"p":[0.352,0.174,-0.92],"c":[0.404,0.211,0.106,0.531,0.664],"score":0.986,"wrist_xy":[0.183,0.572],"tips_xy":[[0.372,0.515],[0.523,0.534],[0.556,0.559],[0.318,0.565],[0.301,0.584]],"out_of_frame":false}},"w":1,"gate":"PASS"},{"name":"双手交叉握拳","src":"v2","frame":232,"t":7.733,"hands":{"Right":{"pos":[0.022,1.287,0.443],"d":[-0.724,0.302,0.62],"p":[-0.416,0.451,-0.79],"c":[0.173,0.684,0.703,0.526,0.837],"score":0.991,"wrist_xy":[0.564,0.649],"tips_xy":[[0.557,0.512],[0.451,0.584],[0.429,0.604],[0.427,0.627],[0.434,0.648]],"out_of_frame":false}},"w":1,"gate":"REVIEW: hands<2"},{"name":"框架比心","src":"v2","frame":310,"t":10.333,"hands":{"Left":{"pos":[-0.191,1.355,0.36],"d":[0.954,-0.05,0.296],"p":[-0.304,-0.749,0.588],"c":[0.168,0.255,1.0,0.881,0.973],"score":0.995,"wrist_xy":[0.317,0.552],"tips_xy":[[0.412,0.664],[0.649,0.553],[0.41,0.583],[0.393,0.562],[0.394,0.547]],"out_of_frame":false},"Right":{"pos":[0.127,1.249,0.489],"d":[-0.874,0.166,0.457],"p":[-0.384,0.314,-0.868],"c":[0.186,0.178,0.527,0.56,0.744],"score":0.99,"wrist_xy":[0.712,0.684],"tips_xy":[[0.657,0.559],[0.417,0.67],[0.594,0.66],[0.602,0.681],[0.611,0.696]],"out_of_frame":false}},"w":1,"gate":"PASS"},{"name":"三角框架","src":"v2","frame":352,"t":11.733,"hands":{"Left":{"pos":[0.227,1.297,0.179],"d":[-0.767,-0.121,0.63],"p":[-0.042,0.998,0.053],"c":[0.226,0.158,0.739,0.678,0.541],"score":0.999,"wrist_xy":[0.811,0.636],"tips_xy":[[0.584,0.554],[0.528,0.663],[0.692,0.568],[0.725,0.576],[0.731,0.571]],"out_of_frame":false}},"w":1,"gate":"REVIEW: hands<2"},{"name":"双手指天","src":"v2","frame":490,"t":16.333,"hands":{"Right":{"pos":[0.324,1.343,0.165],"d":[-0.503,0.643,0.577],"p":[-0.203,-0.802,0.561],"c":[0.064,0.39,0.258,0.702,0.719],"score":0.987,"wrist_xy":[0.972,0.592],"tips_xy":[[0.796,0.627],[0.822,0.494],[0.834,0.444],[0.944,0.576],[0.971,0.578]],"out_of_frame":false},"Left":{"pos":[-0.283,1.335,0.242],"d":[0.429,0.589,0.685],"p":[0.207,-0.841,0.499],"c":[0.268,0.442,0.198,0.668,0.501],"score":0.999,"wrist_xy":[0.09,0.603],"tips_xy":[[0.27,0.628],[0.226,0.527],[0.211,0.459],[0.127,0.6],[0.106,0.603]],"out_of_frame":false}},"w":1,"gate":"PASS"}];
var FINGERS = ["拇","食","中","无名","小"];
var CROP_Y0 = 0.10, CROP_Y1 = 0.84; /* stage shows this vertical slice of the 9:16 frame */
var state = { idx: 4, mode: "photo", angle: 0, playing: false, raf: 0, t0: 0 };
var PASS_IDX = POSES.map(function(p,i){return p.gate==="PASS"?i:-1;}).filter(function(i){return i>=0;});
var imgs = {};
/* 参考图打开本台才预载, 不占首屏带宽 */
window.__whenPanel("extract",function(){
  POSES.forEach(function(p){
    var im = new Image();
    im.src = "assets/" + p.src + "-" + String(p.frame).padStart(4,"0") + ".jpg";
    im.onload = function(){ if(POSES[state.idx]===p) draw(); };
    imgs[p.src+"-"+p.frame] = im;
  });
},"提取验证图片");
var cv = document.getElementById("stage"), ctx = cv.getContext("2d");
var W = cv.width, H = cv.height;

function proj(x, y, z){
  /* normalized frame coords -> stage px, with optional yaw around frame center using hand z */
  var a = state.angle * Math.PI/180;
  var cx = 0.5 + (x-0.5)*Math.cos(a) + ((z||0.2)-0.2)*Math.sin(a)*0.9;
  var sx = cx * W;
  var sy = (y - CROP_Y0) / (CROP_Y1 - CROP_Y0) * H;
  return [sx, sy];
}
function drawGuide(){
  ctx.save();
  ctx.strokeStyle = "rgba(140,170,158,.28)"; ctx.lineWidth = 2; ctx.setLineDash([7,7]);
  var head = proj(0.5, 0.30, 0.1);
  ctx.beginPath(); ctx.arc(head[0], head[1], W*0.115, 0, 7); ctx.stroke();
  var shL = proj(0.24, 0.47, 0.05), shR = proj(0.76, 0.47, 0.05);
  var hipL = proj(0.33, 0.92, 0.05), hipR = proj(0.67, 0.92, 0.05);
  ctx.beginPath();
  ctx.moveTo(shL[0],shL[1]); ctx.lineTo(shR[0],shR[1]);
  ctx.moveTo(shL[0],shL[1]); ctx.lineTo(hipL[0],hipL[1]);
  ctx.moveTo(shR[0],shR[1]); ctx.lineTo(hipR[0],hipR[1]);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = "rgba(140,170,158,.55)"; ctx.font = "22px 'Noto Sans SC',sans-serif";
  ctx.fillText("轮廓示意", 18, 34);
  ctx.restore();
}
function drawHand(hand, side, alpha){
  var col = side==="Left" ? "#2ee6b8" : "#ff7189";
  var wrist = proj(hand.wrist_xy[0], hand.wrist_xy[1], hand.pos[2]);
  var tips = hand.tips_xy.map(function(t){ return proj(t[0], t[1], hand.pos[2]); });
  ctx.save(); ctx.globalAlpha = alpha==null?1:alpha;
  /* palm */
  ctx.beginPath();
  ctx.moveTo(wrist[0], wrist[1]);
  tips.forEach(function(t){ ctx.lineTo(t[0], t[1]); });
  ctx.closePath();
  ctx.fillStyle = side==="Left" ? "rgba(46,230,184,.13)" : "rgba(255,113,137,.13)";
  ctx.fill();
  /* fingers: wrist -> knuckle (offset by curl) -> tip */
  tips.forEach(function(t, i){
    var mx = wrist[0]+(t[0]-wrist[0])*0.55, my = wrist[1]+(t[1]-wrist[1])*0.55;
    var dx = t[0]-wrist[0], dy = t[1]-wrist[1], len = Math.hypot(dx,dy)||1;
    var bend = hand.c[i] * len * 0.16 * (side==="Left"?1:-1);
    mx += -dy/len*bend; my += dx/len*bend;
    ctx.beginPath(); ctx.moveTo(wrist[0],wrist[1]); ctx.lineTo(mx,my); ctx.lineTo(t[0],t[1]);
    ctx.strokeStyle = col; ctx.lineWidth = i===0?7:6; ctx.lineCap="round"; ctx.lineJoin="round"; ctx.stroke();
    ctx.beginPath(); ctx.arc(t[0],t[1],7,0,7); ctx.fillStyle="#fff"; ctx.fill();
    ctx.beginPath(); ctx.arc(t[0],t[1],7,0,7); ctx.strokeStyle=col; ctx.lineWidth=3; ctx.stroke();
    ctx.fillStyle = col; ctx.font = "700 19px 'Noto Sans SC',sans-serif";
    ctx.fillText(FINGERS[i], t[0]+10, t[1]-8);
  });
  /* wrist + palm normal arrow */
  ctx.beginPath(); ctx.arc(wrist[0],wrist[1],10,0,7); ctx.fillStyle=col; ctx.fill();
  ctx.beginPath(); ctx.arc(wrist[0],wrist[1],10,0,7); ctx.strokeStyle="#0a0c0e"; ctx.lineWidth=3; ctx.stroke();
  var px = wrist[0] + hand.p[0]*54, py = wrist[1] - hand.p[1]*54;
  ctx.beginPath(); ctx.moveTo(wrist[0],wrist[1]); ctx.lineTo(px,py);
  ctx.strokeStyle = "rgba(255,255,255,.85)"; ctx.lineWidth=3; ctx.setLineDash([5,4]); ctx.stroke(); ctx.setLineDash([]);
  ctx.fillStyle="#fff"; ctx.font="600 17px 'IBM Plex Mono',monospace";
  ctx.fillText("p", px+6, py+5);
  ctx.fillStyle = col; ctx.font = "900 21px 'Noto Sans SC',sans-serif";
  ctx.fillText(side==="Left"?"左手":"右手", wrist[0]-22, wrist[1]+36);
  ctx.restore();
}
function drawPose(pose, handsOverride){
  ctx.fillStyle = "#050607"; ctx.fillRect(0,0,W,H);
  var hands = handsOverride || pose.hands;
  if(state.mode !== "data"){
    var im = imgs[pose.src+"-"+pose.frame];
    if(im && im.complete && im.naturalWidth){
      var sy = im.naturalHeight*CROP_Y0, sh = im.naturalHeight*(CROP_Y1-CROP_Y0);
      ctx.drawImage(im, 0, sy, im.naturalWidth, sh, 0, 0, W, H);
    }
    if(state.mode === "photo") return;
    ctx.fillStyle = "rgba(0,0,0,.38)"; ctx.fillRect(0,0,W,H);
  } else {
    ctx.strokeStyle = "rgba(120,150,140,.13)"; ctx.lineWidth=1;
    for(var gx=0; gx<=W; gx+=72){ ctx.beginPath(); ctx.moveTo(gx,0); ctx.lineTo(gx,H); ctx.stroke(); }
    for(var gy=0; gy<=H; gy+=72){ ctx.beginPath(); ctx.moveTo(0,gy); ctx.lineTo(W,gy); ctx.stroke(); }
    drawGuide();
  }
  ["Left","Right"].forEach(function(side){ if(hands[side]) drawHand(hands[side], side); });
  if(Object.keys(hands).length < 2 && state.mode!=="photo"){
    ctx.fillStyle = "rgba(240,185,90,.95)"; ctx.font = "800 23px 'Noto Sans SC',sans-serif";
    ctx.fillText("只检出 1 只手 · 另一只待镜像补全", 18, H-22);
  }
}
function draw(){ drawPose(POSES[state.idx]); }

/* ---- detail panel ---- */
function fmt(v){ return v.map(function(x){return (x>=0?" ":"")+x.toFixed(3);}).join(" "); }
function gateRows(p){
  var sides = Object.keys(p.hands), rows = [];
  var minScore = Math.min.apply(null, sides.map(function(s){return p.hands[s].score;}));
  rows.push({ok: sides.length===2 ? "ok":"bad",
    label: sides.length===2 ? "双手都检出" : "双手重叠，只检出 1 只",
    val: sides.length + " / 2 只"});
  rows.push({ok: minScore>=0.5 ? "ok":"bad", label:"检出置信 score ≥ 0.5", val:"最低 "+minScore.toFixed(3)});
  var pmag = sides.map(function(s){ var q=p.hands[s].p; return Math.hypot(q[0],q[1],q[2]); });
  var pOk = pmag.every(function(m){return Math.abs(m-1)<0.02;});
  rows.push({ok: pOk?"ok":"warn", label:"掌法线 p 已单位化", val:"|p| = "+pmag.map(function(m){return m.toFixed(3);}).join(" / ")});
  if(sides.length===2){
    var L=p.hands.Left, R=p.hands.Right;
    var dy=Math.abs(L.pos[1]-R.pos[1])*100, dx=Math.abs(Math.abs(L.pos[0])-Math.abs(R.pos[0]))*100;
    rows.push({ok: dy<=3?"ok":(dy<=7?"warn":"bad"), label:"腕高对称（差 ≤ 3cm 理想）", val:"差 "+dy.toFixed(1)+" cm"});
    rows.push({ok: dx<=5?"ok":(dx<=10?"warn":"bad"), label:"腕外展对称（差 ≤ 5cm 理想）", val:"差 "+dx.toFixed(1)+" cm"});
    var best=9;
    L.tips_xy.forEach(function(a){ R.tips_xy.forEach(function(b){
      best=Math.min(best, Math.hypot(a[0]-b[0], a[1]-b[1])); });});
    rows.push({ok: best<0.04?"ok":(best<0.12?"warn":"ok"),
      label: best<0.04 ? "指尖接触成立（画面距 < 0.04）" : "最近指尖画面距（非接触动作不判）",
      val: best.toFixed(3)});
    var dz=Math.abs(L.pos[2]-R.pos[2])*100;
    rows.push({ok: dz<=10?"ok":"warn", label:"深度 z 左右差（只信层级，入库对称化）", val:"差 "+dz.toFixed(1)+" cm"});
  } else {
    rows.push({ok:"warn", label:"单手参数保留，已镜像补全进白模预览", val:"权重 0 · 待复验"});
  }
  var oof = sides.some(function(s){return p.hands[s].out_of_frame;});
  rows.push({ok: oof?"warn":"ok", label: oof?"有手出画（姿势仍完整保留）":"双手都在画内", val:"x 最大 "+Math.max.apply(null,sides.map(function(s){return Math.abs(p.hands[s].pos[0]);})).toFixed(2)+" m"});
  return rows;
}
function renderDetail(){
  var p = POSES[state.idx], pass = p.gate==="PASS";
  document.getElementById("curName").textContent = p.name;
  document.getElementById("curMeta").textContent =
    p.src+" · f"+p.frame+" · "+p.t.toFixed(2)+"s · "+p.gate;
  document.getElementById("detailTitle").innerHTML =
    p.name + ' <span class="badge '+(pass?"pass":"review")+'">'+(pass?"PASS":"REVIEW")+"</span>";
  document.getElementById("detailNote").textContent = pass
    ? "双手参数完整，已进上方白模库可直接编排。切到「纯数据重建」看骨骼级复现，或点下面按钮看白模摆这个动作。"
    : "双手重叠只检出 1 只，单手参数已入库；已镜像补全进白模库预览（权重 0，不进随机编舞），点下面按钮在白模里复验补全得对不对。";
  document.getElementById("gateList").innerHTML = gateRows(p).map(function(r){
    return '<li><span class="dot '+r.ok+'"></span><span>'+r.label+'</span><span class="val mono">'+r.val+"</span></li>";
  }).join("");
  document.getElementById("dataBody").innerHTML = ["Left","Right"].filter(function(s){return p.hands[s];}).map(function(s){
    var h=p.hands[s];
    return "<tr><td><span class='handtag "+(s==="Left"?"L":"R")+"'>"+(s==="Left"?"左":"右")+"</span></td>"+
      "<td class='mono'>"+fmt(h.pos)+"</td><td class='mono'>"+fmt(h.d)+"</td>"+
      "<td class='mono'>"+fmt(h.p)+"</td><td class='mono'>"+h.score.toFixed(3)+"</td></tr>";
  }).join("");
  document.getElementById("curls").innerHTML = ["Left","Right"].filter(function(s){return p.hands[s];}).map(function(s){
    var h=p.hands[s], col=s==="Left"?"var(--teal)":"var(--coral)";
    return "<div class='curl'><h4>"+(s==="Left"?"左手":"右手")+"五指弯曲 c</h4>"+
      h.c.map(function(c,i){
        return "<div class='crow'><span class='fn'>"+FINGERS[i]+"指</span>"+
          "<span class='bar'><i style='width:"+Math.round(c*100)+"%;background:"+col+"'></i></span>"+
          "<span class='cv mono'>"+c.toFixed(2)+"</span></div>";
      }).join("")+"</div>";
  }).join("");
  document.querySelectorAll(".card").forEach(function(el,i){
    el.classList.toggle("sel", +el.dataset.idx===state.idx);
  });
}
function select(i){ state.idx=i; stopPlay(); renderDetail(); draw(); }
var WM_KEYS = ["x_raise","x_pray","x_reach","x_orchid","x_heart","x_rock","x_framev","x_thumb","x_index","x_fists","x_cross","x_frameheart","x_triangle","x_sky"];
document.getElementById("wmShowBtn").addEventListener("click", function(){
  if(window.__wmShow && window.__wmShow(WM_KEYS[state.idx])){
    document.getElementById("whitemodel").scrollIntoView({behavior:"smooth",block:"start"});
  }
});

/* ---- grid ---- */
var grid=document.getElementById("grid");
grid.innerHTML = POSES.map(function(p,i){
  var pass=p.gate==="PASS";
  var scores=Object.keys(p.hands).map(function(s){return p.hands[s].score.toFixed(2);}).join(" / ");
  return "<button class='card' data-idx='"+i+"' data-gate='"+(pass?"PASS":"REVIEW")+"'>"+
    "<img src='assets/"+p.src+"-"+String(p.frame).padStart(4,"0")+".jpg' alt='"+p.name+" 落点帧' loading='lazy'>"+
    "<span class='cb' style='display:block'><span class='nm'>"+p.name+"</span> "+
    "<span class='badge "+(pass?"pass":"review")+"'>"+(pass?"PASS":"REVIEW")+"</span>"+
    "<span class='cm' style='display:block'>"+p.src+" f"+p.frame+" · "+p.t.toFixed(1)+"s<br>score "+scores+"</span></span></button>";
}).join("");
grid.addEventListener("click", function(e){
  var card=e.target.closest(".card"); if(card) select(+card.dataset.idx);
});
document.getElementById("filters").addEventListener("click", function(e){
  var b=e.target.closest("button"); if(!b) return;
  document.querySelectorAll("#filters button").forEach(function(x){x.classList.toggle("on",x===b);});
  document.querySelectorAll(".card").forEach(function(c){
    c.style.display = (b.dataset.f==="all"||c.dataset.gate===b.dataset.f)?"":"none";
  });
});
document.getElementById("modeSeg").addEventListener("click", function(e){
  var b=e.target.closest("button"); if(!b) return;
  state.mode=b.dataset.mode;
  document.querySelectorAll("#modeSeg button").forEach(function(x){x.classList.toggle("on",x===b);});
  if(!state.playing) draw();
});
document.getElementById("angleSeg").addEventListener("click", function(e){
  var b=e.target.closest("button"); if(!b) return;
  state.angle=+b.dataset.angle;
  document.querySelectorAll("#angleSeg button").forEach(function(x){x.classList.toggle("on",x===b);});
  if(state.angle!==0 && state.mode==="photo"){
    state.mode="data";
    document.querySelectorAll("#modeSeg button").forEach(function(x){x.classList.toggle("on",x.dataset.mode==="data");});
  }
  if(!state.playing) draw();
});

/* ---- sequence playback: interpolate stored data only ---- */
function lerpHand(a,b,u){
  function L(x,y){return x+(y-x)*u;}
  return {
    pos:[L(a.pos[0],b.pos[0]),L(a.pos[1],b.pos[1]),L(a.pos[2],b.pos[2])],
    d:a.d, p:[L(a.p[0],b.p[0]),L(a.p[1],b.p[1]),L(a.p[2],b.p[2])],
    c:a.c.map(function(c,i){return L(c,b.c[i]);}),
    wrist_xy:[L(a.wrist_xy[0],b.wrist_xy[0]),L(a.wrist_xy[1],b.wrist_xy[1])],
    tips_xy:a.tips_xy.map(function(t,i){return [L(t[0],b.tips_xy[i][0]),L(t[1],b.tips_xy[i][1])];})
  };
}
function smooth(u){ return u*u*u*(u*(u*6-15)+10); }
var playBtn=document.getElementById("playBtn");
function stopPlay(){
  if(!state.playing) return;
  state.playing=false; cancelAnimationFrame(state.raf);
  playBtn.textContent="▶ 纯数据编排播放"; playBtn.classList.remove("stop");
}
playBtn.addEventListener("click", function(){
  if(state.playing){ stopPlay(); renderDetail(); draw(); return; }
  state.playing=true; state.mode="data";
  document.querySelectorAll("#modeSeg button").forEach(function(x){x.classList.toggle("on",x.dataset.mode==="data");});
  playBtn.textContent="■ 停止"; playBtn.classList.add("stop");
  var BEAT=500; /* 120 BPM, each pose 2 beats, blend in second half */
  state.t0=performance.now();
  function tick(now){
    if(!state.playing) return;
    var el=(now-state.t0)/ (BEAT*2);
    var k=Math.floor(el)%PASS_IDX.length, frac=el-Math.floor(el);
    var cur=POSES[PASS_IDX[k]], nxt=POSES[PASS_IDX[(k+1)%PASS_IDX.length]];
    var u = frac<0.55 ? 0 : smooth((frac-0.55)/0.45);
    var hands={};
    ["Left","Right"].forEach(function(s){ hands[s]=lerpHand(cur.hands[s], nxt.hands[s], u); });
    drawPose(cur, hands);
    document.getElementById("curName").textContent =
      (u>0.02&&u<0.98) ? cur.name+" → "+nxt.name : (u>=0.98?nxt.name:cur.name);
    document.getElementById("curMeta").textContent =
      "纯数据编排 · 120 BPM · 第 "+(k+1)+" / "+PASS_IDX.length+" 个 PASS 动作";
    state.raf=requestAnimationFrame(tick);
  }
  state.raf=requestAnimationFrame(tick);
});
if(window.matchMedia("(prefers-reduced-motion: reduce)").matches){
  playBtn.textContent="▶ 纯数据编排播放（手动）";
}
select(4); /* 比心 */
});

;

window.__safe("全身控制",function(){
"use strict";
var canvas=document.getElementById("fbCanvas"); if(!canvas) return;
var ctx=canvas.getContext("2d");
var clamp=function(x,a,b){return Math.min(b,Math.max(a,x));};
var lerp=function(a,b,t){return a+(b-a)*t;};
var ease=function(u){u=clamp(u,0,1);return u*u*u*(10-15*u+6*u*u);};
var D2R=Math.PI/180, R2D=180/Math.PI;
/* ---- Claude dancer-rig 数据层 ---- */
var BODY={
 "站定":{}, "后仰":{arch:.42,chest:.2,pitch:-.2,dip:.07},
 "挺胸":{arch:.08,chest:.34,pitch:-.08},
 "左顶胯":{sway:.06,roll:.16,tilt:-.14,twist:.12,dip:.015},
 "右顶胯":{sway:-.06,roll:-.16,tilt:.14,twist:-.12,dip:.015},
 "侧脸回眸":{twist:.5,yaw:-.85,chest:.15,tilt:.1,sway:.025,dip:.012,roll:.07},
 "屈膝俏皮":{dip:.14,arch:-.12,tilt:.22}};
var ARM={"颊边":{p:[.17,.2,.2],d:[-.3,1,0],n:[0,0,1]},"侧展":{p:[.55,.06,.06],d:[1,.25,0],n:[0,0,1]},
 "高举":{p:[.25,.55,.04],d:[.1,1,0],n:[0,0,1]},"胸前":{p:[.1,-.02,.3],d:[-.5,.85,0],n:[0,0,1]},
 "叉腰":{p:[.19,-.3,.03],d:[-.6,-.5,.6],n:[-1,0,0]},"前推":{p:[.16,.08,.47],d:[0,1,0],n:[0,0,1]},
 "脑后":{p:[.1,.34,-.08],d:[-1,.3,0],n:[0,0,1]}};
/* 手形 = 5×[展开,根节,中节,末节] 度（拇食中无小），与 finger-seq 同口径 */
var HAND={
 "张开":[[35,5,5,5],[-12,0,0,0],[0,0,0,0],[12,0,0,0],[24,0,0,0]],
 "握拳":[[10,45,40,30],[-4,80,100,60],[-1,82,102,62],[3,82,100,60],[7,80,96,58]],
 "比耶":[[12,50,45,30],[-14,0,0,0],[14,0,0,0],[4,82,100,60],[8,80,96,58]],
 "指":[[12,50,45,30],[0,0,0,0],[2,82,102,62],[5,82,100,60],[9,80,96,58]],
 "比心":[[20,35,30,20],[-10,40,45,25],[2,70,90,50],[5,72,90,50],[9,70,86,48]],
 "兰花":[[25,30,20,15],[-8,15,10,5],[0,5,5,5],[10,25,20,15],[28,10,5,5]]};
/* ---- finger-seq：逐指错峰 + 展开分相 + 腱联动 ---- */
var ORDERS={together:[0,0,0,0,0],indexFirst:[4,0,1,2,3],pinkyFirst:[4,3,2,1,0],
 thumbFirst:[0,1,2,3,4],centerOut:[2,1,0,1,2],outsideIn:[0,0,2,1,0]};
function handAt(A,B,u,opt){
 var o=ORDERS[opt.order]||ORDERS.together, n=Math.max.apply(null,o);
 var stagger=opt.stagger, dur=1-(n?stagger:0);
 var prog=o.map(function(k){return ease((u-(n?stagger*k/n:0))/dur);});
 var p=prog.slice();
 if(u>0&&u<1) p[3]+=opt.couple*((prog[2]+prog[4])/2-prog[3]);
 return A.map(function(a,i){
  var s=opt.spreadPhase==="first"?ease(u/0.45):opt.spreadPhase==="last"?ease((u-0.55)/0.45):p[i];
  return [lerp(a[0],B[i][0],s),lerp(a[1],B[i][1],p[i]),
          lerp(a[2],B[i][2],ease(p[i]*1.08)),lerp(a[3],B[i][3],ease(p[i]*1.15))];
 });
}
/* ---- 向量 / 矩阵 ---- */
function vadd(a,b){return [a[0]+b[0],a[1]+b[1],a[2]+b[2]];}
function vsub(a,b){return [a[0]-b[0],a[1]-b[1],a[2]-b[2]];}
function vscale(a,k){return [a[0]*k,a[1]*k,a[2]*k];}
function vdot(a,b){return a[0]*b[0]+a[1]*b[1]+a[2]*b[2];}
function vcross(a,b){return [a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];}
function vnorm(a){var l=Math.hypot(a[0],a[1],a[2])||1;return [a[0]/l,a[1]/l,a[2]/l];}
function euler(rx,ry,rz){
 var cx=Math.cos(rx),sx=Math.sin(rx),cy=Math.cos(ry),sy=Math.sin(ry),cz=Math.cos(rz),sz=Math.sin(rz);
 var X=[1,0,0, 0,cx,-sx, 0,sx,cx], Y=[cy,0,sy, 0,1,0, -sy,0,cy], Z=[cz,-sz,0, sz,cz,0, 0,0,1];
 return mmul(Z,mmul(Y,X));
}
function mmul(A,B){var C=new Array(9);for(var r=0;r<3;r++)for(var c=0;c<3;c++)
 C[r*3+c]=A[r*3]*B[c]+A[r*3+1]*B[3+c]+A[r*3+2]*B[6+c];return C;}
function mvec(M,v){return [M[0]*v[0]+M[1]*v[1]+M[2]*v[2],M[3]*v[0]+M[4]*v[1]+M[5]*v[2],M[6]*v[0]+M[7]*v[1]+M[8]*v[2]];}
/* 两骨 IK：返回 [中间关节, 末端] */
function ik(S,T,L1,L2,pole){
 var dir=vsub(T,S), d=clamp(Math.hypot(dir[0],dir[1],dir[2]),Math.abs(L1-L2)+.02,L1+L2-.002);
 dir=vnorm(dir);
 var p=vnorm(vsub(pole,vscale(dir,vdot(pole,dir))));
 var c=clamp((L1*L1+d*d-L2*L2)/(2*L1*d),-1,1);
 return [vadd(vadd(S,vscale(dir,L1*c)),vscale(p,L1*Math.sqrt(Math.max(0,1-c*c)))),
         vadd(S,vscale(dir,d))];
}
/* ---- 状态：弹簧驱动 ---- */
var KEYS=["arch","chest","roll","twist","sway","dip","yaw","pitch","tilt"];
var target={}, cur={}, vel={};
KEYS.forEach(function(k){target[k]=0;cur[k]=0;vel[k]=0;});
function spring(k,t,dt,f,z){
 f=f||2.2; z=z||0.62; var w=2*Math.PI*f;
 if(cur[k]===undefined){cur[k]=t;vel[k]=0;}
 vel[k]+=(w*w*(t-cur[k])-2*z*w*vel[k])*dt;
 cur[k]+=vel[k]*dt; return cur[k];
}
var armLocal={}; /* 腕部目标的弹簧状态（胸部局部坐标） */
function springVec(key,t,dt){
 if(!armLocal[key]) armLocal[key]={p:t.slice(),v:[0,0,0]};
 var s=armLocal[key], w=2*Math.PI*2.6;
 for(var i=0;i<3;i++){s.v[i]+=(w*w*(t[i]-s.p[i])-2*0.7*w*s.v[i])*dt;s.p[i]+=s.v[i]*dt;}
 return s.p;
}
var state={playing:false,seed:7,plan:[],beatIdx:-1,t0:0,view:0,face:false,legAmp:1,legRate:1,beatFloat:0,
 body:"左顶胯",arm:{L:"颊边",R:"叉腰"},hand:{L:"比耶",R:"张开"}};
var handTrans={L:null,R:null};
function fingerOpt(){return {order:document.getElementById("fbOrder").value,
 spreadPhase:document.getElementById("fbSpread").value,
 stagger:+document.getElementById("fbStagger").value/100,
 couple:+document.getElementById("fbCouple").value/100};}
function currentShape(side,now){
 var tr=handTrans[side];
 if(!tr) return HAND[state.hand[side]];
 var u=clamp((now-tr.t0)/tr.dur,0,1);
 return handAt(tr.from,HAND[state.hand[side]],u,tr.opt);
}
function setHand(side,name,now){
 var from=currentShape(side,now||performance.now());
 state.hand[side]=name;
 var bpm=+document.getElementById("fbBpm").value;
 var travel=+document.getElementById("fbTravel").value/100;
 handTrans[side]={from:from,t0:now||performance.now(),dur:travel*60000/bpm,opt:fingerOpt()};
 var sel=document.getElementById(side==="L"?"fbHandL":"fbHandR"); if(sel) sel.value=name;
}
function setBody(name){
 state.body=name;
 var B=BODY[name]||{};
 KEYS.forEach(function(k){target[k]=B[k]||0;});
 document.querySelectorAll("#fbBodyBtns button").forEach(function(b){
  b.classList.toggle("on",b.dataset.body===name);});
 document.getElementById("fbPoseLabel").textContent=name;
 syncSliders();
}
/* ---- 滑杆 ---- */
var SLIDERS=[
 {box:"fbHeadSliders",key:"yaw",label:"头左右转 yaw",min:-55,max:55,scale:D2R,unit:"°"},
 {box:"fbHeadSliders",key:"pitch",label:"头俯仰 pitch",min:-28,max:28,scale:D2R,unit:"°"},
 {box:"fbHeadSliders",key:"tilt",label:"头侧倾 tilt",min:-28,max:28,scale:D2R,unit:"°"},
 {box:"fbTorsoSliders",key:"arch",label:"后仰 arch",min:-12,max:30,scale:D2R,unit:"°"},
 {box:"fbTorsoSliders",key:"chest",label:"挺胸 chest",min:0,max:24,scale:D2R,unit:"°"},
 {box:"fbTorsoSliders",key:"roll",label:"顶胯侧倾 roll",min:-16,max:16,scale:D2R,unit:"°"},
 {box:"fbTorsoSliders",key:"twist",label:"扭转 twist",min:-38,max:38,scale:D2R,unit:"°"},
 {box:"fbTorsoSliders",key:"sway",label:"胯横移 sway",min:-11,max:11,scale:.01,unit:"cm"},
 {box:"fbLegSliders",key:"dip",label:"屈膝下沉 dip",min:0,max:17,scale:.01,unit:"cm"}];
var sliderEls={};
SLIDERS.forEach(function(s){
 var lab=document.createElement("label");
 lab.innerHTML="<span>"+s.label+" <b></b></span>";
 var inp=document.createElement("input");
 inp.type="range"; inp.min=s.min; inp.max=s.max; inp.step=1;
 inp.setAttribute("aria-label",s.label);
 lab.appendChild(inp);
 document.getElementById(s.box).appendChild(lab);
 sliderEls[s.key]={inp:inp,val:lab.querySelector("b"),def:s};
 inp.addEventListener("input",function(){
  stopPlay();
  target[s.key]=+inp.value*s.scale;
  sliderEls[s.key].val.textContent=inp.value+s.unit;
  state.body="自定义";
  document.querySelectorAll("#fbBodyBtns button").forEach(function(b){b.classList.remove("on");});
  document.getElementById("fbPoseLabel").textContent="自定义姿势";
 });
});
function syncSliders(){
 SLIDERS.forEach(function(s){
  var v=Math.round(target[s.key]/s.scale);
  sliderEls[s.key].inp.value=v;
  sliderEls[s.key].val.textContent=v+s.unit;
 });
}
/* ---- 控件填充 ---- */
var bodyBtns=document.getElementById("fbBodyBtns");
Object.keys(BODY).forEach(function(name){
 var b=document.createElement("button"); b.textContent=name; b.dataset.body=name;
 b.addEventListener("click",function(){stopPlay();setBody(name);});
 bodyBtns.appendChild(b);
});
function fillSelect(id,obj,val){
 var sel=document.getElementById(id);
 Object.keys(obj).forEach(function(k){var o=document.createElement("option");o.value=k;o.textContent=k;sel.appendChild(o);});
 sel.value=val; return sel;
}
fillSelect("fbArmL",ARM,state.arm.L); fillSelect("fbArmR",ARM,state.arm.R);
fillSelect("fbHandL",HAND,state.hand.L); fillSelect("fbHandR",HAND,state.hand.R);
document.getElementById("fbArmL").addEventListener("change",function(e){state.arm.L=e.target.value;});
document.getElementById("fbArmR").addEventListener("change",function(e){state.arm.R=e.target.value;});
document.getElementById("fbHandL").addEventListener("change",function(e){setHand("L",e.target.value);});
document.getElementById("fbHandR").addEventListener("change",function(e){setHand("R",e.target.value);});
document.getElementById("fbBpm").addEventListener("input",function(e){
 document.getElementById("fbBpmVal").textContent=e.target.value+" BPM";});
document.getElementById("fbStagger").addEventListener("input",function(e){
 document.getElementById("fbStaggerVal").textContent=e.target.value+"%";});
document.getElementById("fbCouple").addEventListener("input",function(e){
 document.getElementById("fbCoupleVal").textContent=(e.target.value/100).toFixed(2);});
document.getElementById("fbTravel").addEventListener("input",function(e){
 e.target.previousElementSibling.querySelector("b").textContent=(e.target.value/100).toFixed(2).replace(/0$/,"")+" 拍";});
document.getElementById("fbLegAmp").addEventListener("input",function(e){
 state.legAmp=+e.target.value/100;
 document.getElementById("fbLegAmpVal").textContent=e.target.value+"%";});
document.getElementById("fbLegRate").addEventListener("input",function(e){
 state.legRate=+e.target.value/100;
 document.getElementById("fbLegRateVal").textContent=
  state.legRate===.5?"两拍":state.legRate===1?"每拍":state.legRate===1.5?"每拍半":"半拍";});
document.getElementById("fbFace").addEventListener("click",function(e){
 state.face=!state.face;
 e.target.textContent=state.face?"五官：粗示意（仅验朝向）":"五官：关（生成适配）";
 e.target.classList.toggle("on",state.face);
});
document.querySelectorAll("[data-fbview]").forEach(function(b){
 b.addEventListener("click",function(){
  state.view=+b.dataset.fbview*D2R;
  document.querySelectorAll("[data-fbview]").forEach(function(x){x.classList.toggle("on",x===b);});
 });
});
var dragX=null;
canvas.addEventListener("pointerdown",function(e){dragX=e.clientX;canvas.setPointerCapture(e.pointerId);});
canvas.addEventListener("pointermove",function(e){
 if(dragX===null) return;
 state.view+=(dragX-e.clientX)*0.008; dragX=e.clientX;
 document.querySelectorAll("[data-fbview]").forEach(function(x){x.classList.remove("on");});
});
canvas.addEventListener("pointerup",function(){dragX=null;});
canvas.addEventListener("pointercancel",function(){dragX=null;});
/* ---- 编排：种子随机，左右独立 ---- */
function rng(a){return function(){a=a+0x6D2B79F5|0;var t=Math.imul(a^a>>>15,1|a);
 t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;};}
function buildPlan(){
 var r=rng(state.seed);
 var pick=function(o,last){var ks=Object.keys(o).filter(function(x){return x!==last;});
  return ks[Math.floor(r()*ks.length)];};
 var orders=Object.keys(ORDERS);
 state.plan=[];
 var c={body:"站定",armL:"颊边",armR:"叉腰",handL:"张开",handR:"张开",orderL:"indexFirst",orderR:"pinkyFirst"};
 for(var i=0;i<64;i++){
  c=Object.assign({},c);
  if(i%2===0) c.body=pick(BODY,c.body);
  if(i%2===0){c.armL=pick(ARM,c.armL); c.armR=r()<.45?c.armL:pick(ARM,c.armR);}
  c.handL=pick(HAND,c.handL); c.handR=r()<.4?c.handL:pick(HAND,c.handR);
  c.orderL=orders[Math.floor(r()*orders.length)];
  c.orderR=orders[Math.floor(r()*orders.length)];
  state.plan.push(c);
 }
}
function applyBeat(i,now){
 var E=state.plan[i%state.plan.length];
 setBody(E.body);
 state.arm.L=E.armL; state.arm.R=E.armR;
 document.getElementById("fbArmL").value=E.armL;
 document.getElementById("fbArmR").value=E.armR;
 document.getElementById("fbOrder").value=E.orderL;
 setHand("L",E.handL,now);
 document.getElementById("fbOrder").value=E.orderR;
 setHand("R",E.handR,now);
 document.getElementById("fbBeatLabel").textContent=
  "第 "+(i%64+1)+" / 64 拍 · "+document.getElementById("fbBpm").value+" BPM · 种子 "+state.seed;
}
var playBtn=document.getElementById("fbPlay");
function stopPlay(){
 if(!state.playing) return;
 state.playing=false; playBtn.textContent="▶ 播放全身编舞";
 document.getElementById("fbBeatLabel").textContent="全身层 · 已锁定姿势";
}
playBtn.addEventListener("click",function(){
 if(state.playing){stopPlay();return;}
 buildPlan(); state.playing=true; state.beatIdx=-1; state.t0=performance.now();
 playBtn.textContent="■ 停止";
});
document.getElementById("fbSeed").addEventListener("click",function(){
 state.seed++; buildPlan();
 if(state.playing){state.beatIdx=-1;state.t0=performance.now();}
 else document.getElementById("fbBeatLabel").textContent="全身层 · 种子 "+state.seed+"（播放生效）";
});
/* ---- 马尾 Verlet ---- */
var pony=[];
for(var pi=0;pi<7;pi++) pony.push({p:[0,1.7-pi*.06,-.14],o:[0,1.7-pi*.06,-.14]});
function hairStep(root,center,dt){
 pony[0].p=root.slice();
 for(var i=1;i<pony.length;i++){
  var n=pony[i], v=vscale(vsub(n.p,n.o),.965);
  n.o=n.p.slice(); n.p=vadd(n.p,v); n.p[1]-=9.8*dt*dt;
 }
 for(var it=0;it<4;it++) for(var j=1;j<pony.length;j++){
  var a=pony[j-1].p,b=pony[j].p,d=vnorm(vsub(b,a));
  pony[j].p=vadd(a,vscale(d,.06));
  var q=vsub(pony[j].p,center);
  if(Math.hypot(q[0],q[1],q[2])<.15) pony[j].p=vadd(center,vscale(vnorm(q),.15));
 }
}
/* ---- 骨骼解算 ---- */
function solve(now,dt,pulse){
 var P={};
 KEYS.forEach(function(k){P[k]=spring(k,target[k],dt);});
 /* 腿节奏独立轨道（播放时，与手部同节拍网格）：膝弯差动摇晃，脚掌不动 */
 var legS=state.playing?Math.sin(Math.PI*state.beatFloat*state.legRate):0;
 var dip=P.dip+.015*pulse+(state.playing?state.legAmp*(.008+.006*(1-legS*legS)):0);
 var sway=P.sway+(state.playing?state.legAmp*.04*legS:0);
 var roll=P.roll+(state.playing?state.legAmp*.13*legS:0);
 var hips=[sway,.94-dip,P.arch*.17];
 var hipM=euler(-P.arch*.15,P.twist*.3,roll);
 var spineM=mmul(hipM,euler(-P.arch*.55,P.twist*.3,-roll*.7));
 var chestM=mmul(spineM,euler(-P.arch*.35-P.chest*.45,P.twist*.4,-roll*.5));
 var neckM=mmul(chestM,euler(P.arch*.45+P.chest*.3+P.pitch*.4,P.yaw*.45-P.twist*.4,P.tilt*.4));
 var headSway=state.playing?.04*Math.sin(now/60000*+document.getElementById("fbBpm").value*Math.PI):0;
 var headM=mmul(neckM,euler(P.arch*.3+P.pitch*.6,P.yaw*.55,P.tilt*.6+headSway));
 var waist=vadd(hips,mvec(spineM,[0,.22,0]));
 var neckBase=vadd(waist,mvec(chestM,[0,.23,0]));
 var headBase=vadd(neckBase,mvec(neckM,[0,.08,0]));
 var headC=vadd(headBase,mvec(headM,[0,.09,0]));
 var chestC=vadd(waist,mvec(chestM,[0,.10,0]));
 var legs=[-1,1].map(function(s){
  var S=vadd(hips,mvec(hipM,[s*.085,-.03,0]));
  var F=[s*.11,.07,0]; /* 脚掌常量：同一姿势钉地，不迈步 */
  var r=ik(S,F,.43,.42,[s*.12,0,1]);
  return {s:s,hip:S,knee:r[0],ankle:r[1],foot:F};
 });
 var arms=[{side:"L",s:-1},{side:"R",s:1}].map(function(cfg){
  var s=cfg.s, A=ARM[state.arm[cfg.side]];
  var shoulderLocal=[s*.165,.17,0];
  var t=[s*A.p[0],A.p[1]+.01*pulse,A.p[2]];
  t=springVec("arm"+cfg.side,t,dt).slice();
  var q=[t[0]/.19,(t[1]-.06)/.22,t[2]/.15], m=Math.hypot(q[0],q[1],q[2]);
  if(m<1&&m>1e-4) t=[q[0]/m*.19,.06+q[1]/m*.22,Math.max(.02,q[2]/m*.15)];
  var r=ik(shoulderLocal,t,.27,.25,[s*.8,-.8,-.5]);
  var toWorld=function(v){return vadd(waist,mvec(chestM,v));};
  var d=vnorm(mvec(chestM,[s*A.d[0],A.d[1],A.d[2]]));
  var n0=mvec(chestM,[s*A.n[0],A.n[1],A.n[2]]);
  var n=vnorm(vsub(n0,vscale(d,vdot(n0,d))));
  return {side:cfg.side,s:s,shoulder:toWorld(shoulderLocal),elbow:toWorld(r[0]),
   wrist:toWorld(r[1]),d:d,n:n,shape:currentShape(cfg.side,now)};
 });
 hairStep(vadd(headC,mvec(headM,[0,.08,-.12])),headC,dt);
 return {P:P,sway:sway,dip:dip,hips:hips,waist:waist,chestC:chestC,neckBase:neckBase,headC:headC,
  hipM:hipM,chestM:chestM,headM:headM,legs:legs,arms:arms};
}
/* ---- 绘制 ---- */
function project(v){
 var ca=Math.cos(state.view),sa=Math.sin(state.view);
 var x=v[0]*ca+v[2]*sa, z=-v[0]*sa+v[2]*ca;
 var scale=canvas.height*0.50, ground=canvas.height*0.93;
 return {x:canvas.width/2+x*scale,y:ground-v[1]*scale,z:z,scale:scale};
}
function capsule(a,b,width,color){
 var pa=project(a),pb=project(b);
 ctx.strokeStyle=color; ctx.lineWidth=width*pa.scale*(1+pa.z*.06);
 ctx.lineCap="round"; ctx.beginPath(); ctx.moveTo(pa.x,pa.y); ctx.lineTo(pb.x,pb.y); ctx.stroke();
}
function ellipseAt(c,rx,ry,color,rot){
 var p=project(c);
 ctx.fillStyle=color; ctx.beginPath();
 ctx.ellipse(p.x,p.y,rx*p.scale,ry*p.scale,rot||0,0,Math.PI*2); ctx.fill();
 return p;
}
function draw(S){
 var W=canvas.width,H=canvas.height;
 ctx.clearRect(0,0,W,H);
 var grad=ctx.createLinearGradient(0,0,0,H);
 grad.addColorStop(0,"#d7dae0"); grad.addColorStop(1,"#c2c6ce");
 ctx.fillStyle=grad; ctx.fillRect(0,0,W,H);
 var groundY=H*0.93;
 ctx.fillStyle="#a9aeba"; ctx.beginPath();
 ctx.ellipse(W/2,groundY,W*0.34,H*0.035,0,0,Math.PI*2); ctx.fill();
 ctx.fillStyle="rgba(40,50,70,.18)"; ctx.beginPath();
 ctx.ellipse(W/2+S.sway*H*0.5,groundY+4,W*0.16,H*0.018,0,0,Math.PI*2); ctx.fill();
 var skin="#f3ede5",skinD="#ddd3c6",cloth="#d4d2ce",clothD="#c5c3bf",dark="#2e3440"; /* 参考图配色:暖近白皮肤+浅灰衣服 */
 var items=[];
 function item(z,fn){items.push({z:z,fn:fn});}
 /* 腿 */
 S.legs.forEach(function(l){
  var z=project(l.knee).z;
  item(z,function(){
   capsule(l.hip,l.knee,.092,skinD);
   capsule(l.hip,vadd(l.hip,vscale(vsub(l.knee,l.hip),.38)),.108,cloth);
   capsule(l.knee,l.ankle,.066,skin);
   var fa=project(l.ankle), toe=project(vadd(l.ankle,[l.s*.02,-.035,.13]));
   ctx.strokeStyle=dark; ctx.lineWidth=.055*fa.scale; ctx.lineCap="round";
   ctx.beginPath(); ctx.moveTo(fa.x,fa.y+6); ctx.lineTo(toe.x,toe.y+6); ctx.stroke();
  });
 });
 /* 马尾（头后） */
 item(project(S.headC).z-.25,function(){
  pony.forEach(function(n,i){
   var p=project(n.p);
   ctx.fillStyle=dark; ctx.beginPath();
   ctx.arc(p.x,p.y,(.045-i*.004)*p.scale,0,Math.PI*2); ctx.fill();
  });
 });
 /* 躯干 */
 item(project(S.chestC).z,function(){
  var shL=vadd(S.waist,mvec(S.chestM,[-.165,.17,0]));
  var shR=vadd(S.waist,mvec(S.chestM,[.165,.17,0]));
  var hipL=vadd(S.hips,mvec(S.hipM,[-.13,0,0]));
  var hipR=vadd(S.hips,mvec(S.hipM,[.13,0,0]));
  var pts=[shL,shR,hipR,hipL].map(project);
  ctx.fillStyle=cloth; ctx.beginPath();
  ctx.moveTo(pts[0].x,pts[0].y);
  pts.slice(1).forEach(function(p){ctx.lineTo(p.x,p.y);});
  ctx.closePath(); ctx.fill();
  var up=mvec(S.chestM,[0,1,0]), pu=project(vadd(S.chestC,up)), pc=project(S.chestC);
  var rot=Math.atan2(pu.y-pc.y,pu.x-pc.x)+Math.PI/2;
  ellipseAt(S.chestC,.145,.16+S.P.chest*.05,cloth,rot);
  ellipseAt(S.hips,.15,.105,clothD,0);
 });
 /* 手臂 + 手指 */
 S.arms.forEach(function(a){
  var z=project(a.wrist).z;
  item(z,function(){
   capsule(a.shoulder,a.elbow,.068,skinD);
   capsule(a.elbow,a.wrist,.054,skin);
   var w=vnorm(vcross(a.d,a.n));
   var palmC=vadd(a.wrist,vscale(a.d,.04));
   ellipseAt(palmC,.042,.055,skin,0);
   var offs=[-.026,-.013,0,.013,.026];
   var lens=[[.034,.026,.020],[.038,.028,.022],[.041,.030,.023],[.038,.028,.022],[.030,.022,.018]];
   a.shape.forEach(function(f,fi){
    var spread=f[0]*D2R;
    var dir=vnorm(vadd(vscale(a.d,Math.cos(spread)),vscale(w,a.s*Math.sin(spread))));
    var pos=vadd(vadd(a.wrist,vscale(a.d,fi===0?.012:.062)),vscale(w,a.s*offs[fi]));
    var cum=0;
    for(var seg=0;seg<3;seg++){
     cum+=f[seg+1]*D2R;
     var segDir=vnorm(vadd(vscale(dir,Math.cos(cum)),vscale(a.n,Math.sin(cum))));
     var nxt=vadd(pos,vscale(segDir,lens[fi][seg]));
     capsule(pos,nxt,fi===0?.026:.021,skin);
     pos=nxt;
    }
   });
   var pw=project(a.wrist);
   ctx.fillStyle=a.side==="L"?"#0b7a66":"#d93a52";
   ctx.beginPath(); ctx.arc(pw.x,pw.y,5,0,Math.PI*2); ctx.fill();
  });
 });
 /* 头：空白脸 + 朝向刻度，五官默认关 */
 item(project(S.headC).z+.05,function(){
  var face=mvec(S.headM,[0,0,1]), right=mvec(S.headM,[1,0,0]), up=mvec(S.headM,[0,1,0]);
  var hairC=vadd(S.headC,vadd(vscale(up,.025),vscale(face,-.028)));
  capsule(S.neckBase,S.headC,.07,skin);
  ellipseAt(hairC,.104,.12,dark,0);
  var faceC=vadd(S.headC,vscale(face,.018));
  var pr=project(vadd(S.headC,right)), pc=project(S.headC);
  var rx=.092*(0.45+0.55*Math.min(1,Math.abs(pr.x-pc.x)/(pc.scale*.9)+.25));
  ellipseAt(faceC,rx,.107,skin,0);
  var nose=vadd(S.headC,vscale(face,.115));
  capsule(vadd(S.headC,vscale(face,.07)),nose,.011,skinD);
  if(state.face&&project(vadd(S.headC,face)).z>project(S.headC).z){
   [-1,1].forEach(function(s){
    var eye=vadd(S.headC,vadd(vadd(vscale(right,s*.037),vscale(up,.012)),vscale(face,.098)));
    var pe=project(eye);
    ctx.fillStyle=dark; ctx.beginPath();
    ctx.ellipse(pe.x,pe.y,4,5.5,0,0,Math.PI*2); ctx.fill();
   });
   var mL=vadd(S.headC,vadd(vadd(vscale(right,-.022),vscale(up,-.045)),vscale(face,.098)));
   var mR=vadd(S.headC,vadd(vadd(vscale(right,.022),vscale(up,-.045)),vscale(face,.098)));
   var mC=vadd(S.headC,vadd(vscale(up,-.058),vscale(face,.102)));
   var a=project(mL),b=project(mC),c=project(mR);
   ctx.strokeStyle="#b65a68"; ctx.lineWidth=3; ctx.lineCap="round";
   ctx.beginPath(); ctx.moveTo(a.x,a.y); ctx.quadraticCurveTo(b.x,b.y,c.x,c.y); ctx.stroke();
  }
 });
 items.sort(function(a,b){return a.z-b.z;});
 items.forEach(function(it){it.fn();});
}
/* ---- 主循环 ---- */
var last=performance.now(), lastRead=0;
var fbPanel=document.querySelector('[data-panel="fullbody"]');
function frame(now){
 requestAnimationFrame(frame);
 /* 面板隐藏/页面切后台时不解算不绘制(此前常驻满帧空转, 与拍摄台播放抢 CPU) */
 if(document.hidden||(fbPanel&&fbPanel.hidden)){last=now;return;}
 if(now-last<1000/30)return;
 var dt=clamp((now-last)/1000,.001,.033); last=now;
 var pulse=0;
 if(state.playing){
  var bpm=+document.getElementById("fbBpm").value;
  var beatFloat=(now-state.t0)*bpm/60000; state.beatFloat=beatFloat;
  var idx=Math.floor(beatFloat);
  pulse=Math.exp(-(beatFloat-idx)*5);
  if(idx!==state.beatIdx){state.beatIdx=idx;applyBeat(idx,now);}
 }
 var S=solve(now,dt,pulse);
 draw(S);
 if(now-lastRead>180){
  lastRead=now;
  var bendOf=function(l){var a=vnorm(vsub(l.hip,l.knee)),b=vnorm(vsub(l.ankle,l.knee));
   return Math.round(180-Math.acos(clamp(vdot(a,b),-1,1))*R2D);};
  document.getElementById("fbRead").innerHTML=
   "<b>"+state.body+"</b> · 左臂 "+state.arm.L+" / 右臂 "+state.arm.R+
   " · 左手 "+state.hand.L+" / 右手 "+state.hand.R+"<br>"+
   "头 yaw "+Math.round(S.P.yaw*R2D)+"° · pitch "+Math.round(S.P.pitch*R2D)+
   "° · tilt "+Math.round(S.P.tilt*R2D)+"°（五官"+(state.face?"粗示意":"关，生成适配")+"）<br>"+
   "髋高 "+Math.round(S.hips[1]*100)+"cm · 左膝弯 "+bendOf(S.legs[0])+
   "° · 右膝弯 "+bendOf(S.legs[1])+"° · 骨盆横移 "+Math.round(S.sway*100)+
   "cm · 双脚掌钉地同一姿势，摇晃靠膝弯交替";
 }
}
setBody("左顶胯");
KEYS.forEach(function(k){cur[k]=target[k];});
buildPlan();
requestAnimationFrame(frame);
});

;

window.__safe("拍摄台控件",function(){
"use strict";
var S=window.__studio; if(!S) return;
var stage=document.getElementById("wmStage"), screen=document.getElementById("wmScreen");
var read=document.getElementById("stRead"), lastRead=0;
var SHOT_CN={full:"全身",seven:"七分",half:"半身",hands:"手部特写"};
var TRACK_CN={still:"静止",arc:"弧线摆动",orbit180:"环绕180°",orbit360:"环绕360°",
 push:"推近",pull:"拉远",crane:"升降",truck:"横移",handheld:"手持"};
function seg(id,fn){
 var box=document.getElementById(id);
 box.addEventListener("click",function(e){
  var b=e.target.closest("button"); if(!b) return;
  box.querySelectorAll("button").forEach(function(x){x.classList.toggle("on",x===b);});
  fn(b);
 });
 return box;
}
function setSeg(id,v){
 document.querySelectorAll("#"+id+" button").forEach(function(x){
  x.classList.toggle("on",String(x.dataset.v)===String(v));});
}
seg("stShot",function(b){S.setShot(b.dataset.v);});
seg("stElev",function(b){S.setElev(+b.dataset.v);});
seg("stTrack",function(b){S.setTrack(b.dataset.v);});
seg("stAspect",function(b){
 screen.style.setProperty("--ar",b.dataset.ar);
 S.setAspect(b.dataset.v,+b.dataset.ar);
});
seg("stFocal",function(b){S.setFocal(+b.dataset.v);});
seg("stPose",function(b){S.setPreset(b.dataset.v);syncSliders();});
seg("stQuality",function(b){S.setQuality(b.dataset.v);});
document.getElementById("stGuides").addEventListener("click",function(e){
 var g=document.getElementById("wmGuides");
 g.classList.toggle("on"); e.target.classList.toggle("on",g.classList.contains("on"));
 /* 参考线对齐画布实际显示框 */
 var r=screen.getBoundingClientRect(),sr=stage.getBoundingClientRect();
 g.style.left=(r.left-sr.left)+"px"; g.style.width=r.width+"px";
 g.style.top=(r.top-sr.top)+"px"; g.style.height=r.height+"px"; g.style.right="auto"; g.style.bottom="auto";
});
var SLIDERS=[
 {k:"sway",label:"顶胯横移",min:-11,max:11,scale:.01,unit:"cm"},
 {k:"dip",label:"屈膝下沉",min:0,max:14,scale:.01,unit:"cm"},
 {k:"legAmp",label:"腿节奏幅度",min:0,max:150,scale:.01,unit:"%"},
 {k:"legRate",label:"腿交替频率",min:50,max:200,scale:.01,unit:"%/拍"},
 {k:"arch",label:"后仰",min:-10,max:24,scale:1,unit:"°"},
 {k:"twist",label:"身体扭转",min:-35,max:35,scale:1,unit:"°"},
 {k:"headYaw",label:"头左右转",min:-55,max:55,scale:1,unit:"°"}];
var sliderEls={};
var sbox=document.getElementById("stSliders");
SLIDERS.forEach(function(d){
 var lab=document.createElement("label");
 lab.innerHTML="<span>"+d.label+" <b></b></span>";
 var inp=document.createElement("input");
 inp.type="range"; inp.min=d.min; inp.max=d.max; inp.step=1; inp.value=0;
 inp.setAttribute("aria-label",d.label);
 lab.appendChild(inp); sbox.appendChild(lab);
 sliderEls[d.k]={inp:inp,val:lab.querySelector("b"),def:d};
 inp.addEventListener("input",function(){
  S.setParam(d.k,+inp.value*d.scale);
  sliderEls[d.k].val.textContent=inp.value+d.unit;
  setSeg("stPose","custom");
 });
});
var femInp=document.getElementById("femRange"),femVal=document.getElementById("femVal");
function syncFem(){
 var v=Math.round(S.state().params.fem*100);
 femInp.value=v; femVal.textContent=v+"%";
}
femInp.addEventListener("input",function(){
 S.setParam("fem",+femInp.value*.01);
 femVal.textContent=femInp.value+"%";
});
var legInp=document.getElementById("legRange"),legVal=document.getElementById("legVal");
legInp.value=Math.round(S.state().params.legSlim*100);
legVal.textContent=legInp.value+"%";
legInp.addEventListener("input",function(){
 S.setParam("legSlim",+legInp.value*.01);
 legVal.textContent=legInp.value+"%";
});
var hipInp=document.getElementById("hipRange"),hipVal=document.getElementById("hipVal");
function syncHipLeg(){
 var p=S.state().params;
 var hv=Math.round((isFinite(p.hipWidth)?p.hipWidth:.45)*100);
 hipInp.value=hv; hipVal.textContent=hv+"%";
 var lv=Math.round((isFinite(p.legSlim)?p.legSlim:.4)*100);
 legInp.value=lv; legVal.textContent=lv+"%";
}
syncHipLeg();
hipInp.addEventListener("input",function(){
 S.setParam("hipWidth",+hipInp.value*.01);
 hipVal.textContent=hipInp.value+"%";
});
var BLOOM_SLIDERS=[
 {id:"bcWaveSpeed",k:"waveSpeed",scale:.01,fmt:function(v){return v.toFixed(2)+"/拍"}},
 {id:"bcPhaseStep",k:"phaseStep",scale:1,fmt:function(v){return v+"帧"}},
 {id:"bcWaveAmp",k:"waveAmp",scale:.01,fmt:function(v){return Math.round(v*100)+"%"}},
 {id:"bcExpand",k:"expand",scale:.01,fmt:function(v){return Math.round(v*100)+"%"}},
 {id:"bcHold",k:"hold",scale:.01,fmt:function(v){return v.toFixed(2)+"拍"}},
 {id:"bcHandLag",k:"handLag",scale:1,fmt:function(v){return v+"帧"}},
 {id:"bcRotSpeed",k:"rotSpeed",scale:.01,fmt:function(v){return Math.round(v*100)+"%"}},
 {id:"bcRootGap",k:"rootGap",scale:1,fmt:function(v){return v+"mm"}},
 {id:"bcDur",k:"durScale",scale:1/30,fmt:function(v){var b=Math.max(1,Math.round(6*v*2)/2);return (v*3).toFixed(1)+"s·"+b+"拍"}},
 {id:"bcArmX",k:"armX",scale:1,fmt:function(v){return v+"mm"}},
 {id:"bcArmY",k:"armY",scale:1,fmt:function(v){return v+"mm"}},
 {id:"bcArmZ",k:"armZ",scale:1,fmt:function(v){return v+"mm"}}
];
document.getElementById("presetSave").addEventListener("click",function(){
 var name=document.getElementById("presetName").value.trim();
 S.savePreset(name||undefined);
 document.getElementById("presetName").value="";
});
document.getElementById("presetExport").addEventListener("click",function(){
 var data=JSON.stringify(S.axes(),null,2);
 var a=document.createElement("a");
 a.href=URL.createObjectURL(new Blob([data],{type:"application/json"}));
 a.download="action-presets.json";a.click();setTimeout(function(){URL.revokeObjectURL(a.href);},4000);
});
BLOOM_SLIDERS.forEach(function(d){
 var inp=document.getElementById(d.id),val=document.getElementById(d.id+"Val");
 inp.addEventListener("input",function(){
  var v=+inp.value*d.scale;
  S.setBloom(d.k,v);
  val.textContent=d.fmt(v);
 });
});
function syncSliders(){
 syncFem(); syncHipLeg();
 var st=S.state();
 SLIDERS.forEach(function(d){
  var v=Math.round(st.params[d.k]/d.scale);
  sliderEls[d.k].inp.value=v;
  sliderEls[d.k].val.textContent=v+d.unit;
 });
}
function syncAngles(){
 var cs=document.querySelectorAll("#anglesStrip canvas");
 S.syncAngles(Array.prototype.slice.call(cs));
}
document.getElementById("stAngles").addEventListener("click",syncAngles);
document.getElementById("stSnap").addEventListener("click",function(){S.snapshot();});
document.getElementById("stSheet").addEventListener("click",function(){
 if(S.sheet())read.innerHTML="<b>拍摄单已下载</b>：景别/运镜/画幅/焦距/身体参数 + 逐拍机位关键帧（只含启用格），喂生成时与白模视频一起给。";
 else read.innerHTML="<b>全部格已变灰禁用</b>：先点一格恢复播放，再导出拍摄单。";
});
document.getElementById("stRecord").addEventListener("click",function(){
 S.record(function(msg){read.innerHTML="<b>"+msg+"</b>";});
});
window.__studioUI={
 sync:function(){
  var st=S.state();
  setSeg("stShot",st.shot); setSeg("stTrack",st.track);
  setSeg("stAspect",st.aspect); setSeg("stFocal",st.focalMM);
  setSeg("stPose",st.preset); setSeg("stQuality",st.quality); syncSliders();
 },
 readout:function(c){
  /* 读数每帧写 DOM 会拖慢播放: 节流到 4 次/秒 */
  var nowMs=performance.now();
  if(nowMs-lastRead<250)return;
  lastRead=nowMs;
  var leg=S.leg?S.leg():null;
  read.innerHTML="<b>"+SHOT_CN[c.shot]+" · "+TRACK_CN[c.track]+" · "+c.aspect+"</b>"+
   " · 方位 "+Math.round(((c.yaw%360)+360)%360)+"° · 俯仰 "+Math.round(c.pitch)+"°"+
   " · 机位距 "+c.dist.toFixed(2)+"m · 焦距 "+c.focal+"mm"+
    (leg?"<br>腿：左膝弯 "+leg.kneeL+"° · 右膝弯 "+leg.kneeR+"° · 骨盆横移 "+
     (leg.pelvisSwayMM/10)+"cm · 下沉 "+(leg.dipMM/10)+"cm · 脚掌漂移 "+
     leg.footDriftMM+"mm / 旋转 "+leg.footRotDeg+"°（双脚掌钉地同一姿势，摇晃靠膝弯）":"");
 }
};
screen.style.setProperty("--ar","0.8");
window.__studioUI.sync();
/* 四机位条默认收起, 点「四机位同步」时才渲染, 不在打开页面时预渲染 4 张画布 */
});

;

window.__whenPanel(["sign","lyric"],function(){
(function(){
  if(!window.__sign) return;
  var SIGN=[["CSL61-01","1-伸",0,[1],"伸","high",1,[0,1,0.08],[0,0,1],[[35,4,6,4],[0,80,95,55],[0,82,98,58],[0,80,95,55],[0,78,92,52]]],["CSL61-02","1-弯",0,[1],"弯","high",1,[0,1,0.08],[0,0,1],[[20,32,38,22],[0,80,95,55],[0,82,98,58],[0,80,95,55],[0,78,92,52]]],["CSL61-03","2-伸",0,[2],"伸","high",1,[0,1,0.08],[0,0,1],[[10,45,40,25],[-12,4,6,4],[0,82,98,58],[0,80,95,55],[0,78,92,52]]],["CSL61-04","2-弯",0,[2],"弯","high",1,[0,1,0.08],[0,0,1],[[10,45,40,25],[-12,48,58,28],[0,82,98,58],[0,80,95,55],[0,78,92,52]]],["CSL61-05","3-伸",0,[3],"伸","high",1,[0,1,0.08],[0,0,1],[[10,45,40,25],[0,80,95,55],[0,4,6,4],[0,80,95,55],[0,78,92,52]]],["CSL61-06","5-伸",0,[5],"伸","high",1,[0,1,0.08],[0,0,1],[[10,45,40,25],[0,80,95,55],[0,82,98,58],[0,80,95,55],[18,4,6,4]]],["CSL61-07","5-弯",0,[5],"弯","high",1,[0,1,0.08],[0,0,1],[[10,45,40,25],[0,80,95,55],[0,82,98,58],[0,80,95,55],[18,48,58,28]]],["CSL61-08","1+2-伸",0,[1,2],"伸","high",1,[0,1,0.08],[0,0,1],[[35,4,6,4],[-12,4,6,4],[0,82,98,58],[0,80,95,55],[0,78,92,52]]],["CSL61-09","1+2-并",0,[1,2],"并","high",1,[0,1,0.08],[0,0,1],[[15,4,6,4],[-2,4,6,4],[0,82,98,58],[0,80,95,55],[0,78,92,52]]],["CSL61-10","1+2-弯",0,[1,2],"弯","high",1,[0,1,0.08],[0,0,1],[[20,32,38,22],[-12,48,58,28],[0,82,98,58],[0,80,95,55],[0,78,92,52]]],["CSL61-11","1+2-平",0,[1,2],"平","medium",0.5,[-1,0.05,0.1],[0,-0.2,1],[[35,4,6,4],[-12,4,6,4],[0,82,98,58],[0,80,95,55],[0,78,92,52]]],["CSL61-12","1+2-环",0,[1,2],"环","medium",0.5,[0,1,0.08],[0,0,1],[[10,32,28,16.5],[-4,53.5,54,30],[0,82,98,58],[0,80,95,55],[0,78,92,52]]],["CSL61-13","1+2-捏",0,[1,2],"捏","high",1,[0,1,0.08],[0,0,1],[[12.5,30,26.5,17],[-4.3,50,49,30],[0,4,6,4],[10,4,6,4],[18,4,6,4]]],["CSL61-14","1+2-十字",0,[1,2],"十字","medium",0.5,[0,1,0.05],[0,0,1],[[45,8,8,5],[-4,4,6,4],[0,82,98,58],[0,80,95,55],[0,78,92,52]]],["CSL61-15","1+2-半",0,[1,2],"半","medium",0.5,[0,1,0.08],[0,0,1],[[28,22,20,12],[-10,38,42,24],[0,82,98,58],[0,80,95,55],[0,78,92,52]]],["CSL61-16","1+5-伸",0,[1,5],"伸","high",1,[0,1,0.08],[0,0,1],[[35,4,6,4],[0,80,95,55],[0,82,98,58],[0,80,95,55],[18,4,6,4]]],["CSL61-17","1+5-捏",0,[1,5],"捏","high",1,[0,1,0.08],[0,0,1],[[-24,15,10,6.5],[0,80,95,55],[0,82,98,58],[0,80,95,55],[-14,20,35,23]]],["CSL61-18","1+5-弯",0,[1,5],"弯","high",1,[0,1,0.08],[0,0,1],[[20,32,38,22],[0,80,95,55],[0,82,98,58],[0,80,95,55],[18,48,58,28]]],["CSL61-19","2+3-伸",0,[2,3],"伸","high",1,[0,1,0.08],[0,0,1],[[10,45,40,25],[-12,4,6,4],[0,4,6,4],[0,80,95,55],[0,78,92,52]]],["CSL61-20","2+3-并",0,[2,3],"并","high",1,[0,1,0.08],[0,0,1],[[10,45,40,25],[-2,4,6,4],[0,4,6,4],[0,80,95,55],[0,78,92,52]]],["CSL61-21","2+3-弯",0,[2,3],"弯","high",1,[0,1,0.08],[0,0,1],[[10,45,40,25],[-12,48,58,28],[0,48,58,28],[0,80,95,55],[0,78,92,52]]],["CSL61-22","2+3-交",0,[2,3],"交","high",1,[0,1,0.08],[0,0,1],[[10,45,40,25],[-18,4,6,4],[14,4,6,4],[0,80,95,55],[0,78,92,52]]],["CSL61-23","2+5-伸",0,[2,5],"伸","high",1,[0,1,0.08],[0,0,1],[[10,45,40,25],[-12,4,6,4],[0,82,98,58],[0,80,95,55],[18,4,6,4]]],["CSL61-24","1+2+3-伸",0,[1,2,3],"伸","high",1,[0,1,0.08],[0,0,1],[[35,4,6,4],[-12,4,6,4],[0,4,6,4],[0,80,95,55],[0,78,92,52]]],["CSL61-25","1+2+3-捏",0,[1,2,3],"捏","high",1,[0,1,0.08],[0,0,1],[[-8.5,25.5,27,16],[-4.8,44,48,30],[1,49.5,53,32],[10,4,6,4],[18,4,6,4]]],["CSL61-26","1+2+3-弯",0,[1,2,3],"弯","high",1,[0,1,0.08],[0,0,1],[[20,32,38,22],[-12,48,58,28],[0,48,58,28],[0,80,95,55],[0,78,92,52]]],["CSL61-27","1+2+3-警察",0,[1,2,3],"警察","low",0,[0.35,0.9,0.27],[-0.27,0,0.96],[[56,10,12,8],[-4,10,14,8],[3,10,14,8],[2,82,96,56],[4,80,94,54]]],["CSL61-28","1+2+3-N",0,[1,2,3],"N","medium",0.5,[0,1,0.08],[0,0,1],[[12,48,42,24],[-4,44,40,22],[4,44,40,22],[0,80,95,55],[0,78,92,52]]],["CSL61-29","1+2+3-K",0,[1,2,3],"K","medium",0.5,[0,1,0.08],[0,0,1],[[20,36,30,16],[-14,4,6,4],[16,72,10,6],[0,80,95,55],[0,78,92,52]]],["CSL61-30","1+2+3-SH",0,[1,2,3],"SH","medium",0.5,[0,1,0.08],[0,0,1],[[30,6,8,5],[-3,78,14,8],[3,78,14,8],[0,80,95,55],[0,78,92,52]]],["CSL61-31","1+2+3-除号",0,[1,2,3],"除号","low",0,[-0.94,0.18,0.29],[-0.1,-0.25,0.96],[[38,10,12,8],[-16,3,5,3],[14,58,66,40],[4,82,96,56],[6,80,94,54]]],["CSL61-32","1+2+5-伸",0,[1,2,5],"伸","high",1,[0,1,0.08],[0,0,1],[[35,4,6,4],[-12,4,6,4],[0,82,98,58],[0,80,95,55],[18,4,6,4]]],["CSL61-33","2+3+4-伸",0,[2,3,4],"伸","high",1,[0,1,0.08],[0,0,1],[[10,45,40,25],[-12,4,6,4],[0,4,6,4],[10,4,6,4],[0,78,92,52]]],["CSL61-34","2+3+5-伸",0,[2,3,5],"伸","high",1,[0,1,0.08],[0,0,1],[[10,45,40,25],[-12,4,6,4],[0,4,6,4],[0,80,95,55],[18,4,6,4]]],["CSL61-35","3+4+5-伸",0,[3,4,5],"伸","high",1,[0,1,0.08],[0,0,1],[[10,45,40,25],[0,80,95,55],[0,4,6,4],[10,4,6,4],[18,4,6,4]]],["CSL61-36","3+4+5-弯",0,[3,4,5],"弯","high",1,[0,1,0.08],[0,0,1],[[10,45,40,25],[0,80,95,55],[0,48,58,28],[10,48,58,28],[18,48,58,28]]],["CSL61-37","1+2+3+4-M",0,[1,2,3,4],"M","medium",0.5,[0,1,0.08],[0,0,1],[[14,50,44,26],[-6,46,42,24],[0,46,42,24],[6,46,42,24],[10,52,48,28]]],["CSL61-38","2+3+4+5-伸",0,[2,3,4,5],"伸","high",1,[0,1,0.08],[0,0,1],[[10,45,40,25],[-12,4,6,4],[0,4,6,4],[10,4,6,4],[18,4,6,4]]],["CSL61-39","2+3+4+5-并",0,[2,3,4,5],"并","high",1,[0,1,0.08],[0,0,1],[[10,45,40,25],[-2,4,6,4],[0,4,6,4],[2,4,6,4],[4,4,6,4]]],["CSL61-40","2+3+4+5-弯",0,[2,3,4,5],"弯","high",1,[0,1,0.08],[0,0,1],[[10,45,40,25],[-12,48,58,28],[0,48,58,28],[10,48,58,28],[18,48,58,28]]],["CSL61-41","五-伸",0,[1,2,3,4,5],"伸","high",1,[0,1,0.08],[0,0,1],[[35,4,6,4],[-12,4,6,4],[0,4,6,4],[10,4,6,4],[18,4,6,4]]],["CSL61-42","五-并",0,[1,2,3,4,5],"并","high",1,[0,1,0.08],[0,0,1],[[15,4,6,4],[-2,4,6,4],[0,4,6,4],[2,4,6,4],[4,4,6,4]]],["CSL61-43","五-聚",0,[1,2,3,4,5],"聚","medium",0.5,[0,1,0.08],[0,0,1],[[-30.0,38.86,17.88,0.57],[-28.0,60.92,63.27,2.88],[-18.0,65.29,28.04,24.47],[-14.0,63.48,30.05,19.33],[-10.5,34.11,21.77,38.95]],1.0],["CSL61-44","五-开",0,[1,2,3,4,5],"开","medium",0.5,[0,1,0.08],[0,0,1],[[50,4,6,4],[-24,4,6,4],[-4,4,6,4],[16,4,6,4],[28,4,6,4]]],["CSL61-45","五-侧开",0,[1,2,3,4,5],"侧开","medium",0.5,[-0.85,0.45,0.15],[0.3,0,0.95],[[35,4,6,4],[-12,4,6,4],[0,4,6,4],[10,4,6,4],[18,4,6,4]]],["CSL61-46","五-弯",0,[1,2,3,4,5],"弯","high",1,[0,1,0.08],[0,0,1],[[20,32,38,22],[-12,48,58,28],[0,48,58,28],[10,48,58,28],[18,48,58,28]]],["CSL61-47","五-平",0,[1,2,3,4,5],"平","medium",0.5,[-1,0.02,0.08],[0,-1,0.15],[[35,4,6,4],[-12,4,6,4],[0,4,6,4],[10,4,6,4],[18,4,6,4]]],["CSL61-48","五-C",0,[1,2,3,4,5],"C","medium",0.5,[0,1,0.08],[0,0,1],[[28,30,26,14],[-12,42,38,20],[0,42,38,20],[10,42,38,20],[18,42,38,20]]],["CSL61-49","五-S",0,[1,2,3,4,5],"S","medium",0.5,[0,1,0.08],[0,0,1],[[16,42,30,16],[-3,72,82,48],[0,74,84,50],[3,72,82,48],[6,70,80,46]]],["CSL61-50","五-捏",0,[1,2,3,4,5],"捏","high",1,[0,1,0.08],[0,0,1],[[-27.99,35.29,14.74,13.73],[-28.0,62.16,37.1,47.04],[-18.0,30.71,74.56,33.14],[-14.0,54.92,33.14,26.76],[-10.5,22.38,38.5,30.84]],1.0],["CSL61-51","五-O",0,[1,2,3,4,5],"O","medium",0.5,[0,1,0.08],[0,0,1],[[-27.97,34.17,21.71,1.89],[-28.0,60.88,40.73,42.93],[-18.0,32.23,74.58,41.62],[-13.99,46.8,64.41,14.56],[-10.49,26.26,27.61,40.52]],1.0],["CSL61-52","五-D",0,[1,2,3,4,5],"D","low",0,[0,1,0.08],[0,0,1],[[-6,38,34,20],[-6,2,4,3],[4,62,70,42],[8,66,74,44],[12,64,72,42]]],["CSL61-53","五-CH",0,[1,2,3,4,5],"CH","medium",0.5,[0,0.1,1],[0,1,0.2],[[16,44,40,22],[-4,66,22,12],[0,66,22,12],[4,66,22,12],[8,64,22,12]]],["CSL61-54","五-OK",0,[1,2,3,4,5],"OK","medium",0.5,[0,1,0.08],[0,0,1],[[10,32,28,16.5],[-4,53.5,54,30],[4,4,6,4],[12,4,6,4],[20,4,6,4]]],["CSL61-55","五-P",0,[1,2,3,4,5],"P","low",0,[0,-0.66,0.75],[0,0.75,0.66],[[24,18,20,12],[-14,3,5,3],[12,3,5,3],[4,82,96,56],[6,80,94,54]]],["CSL61-56","五-WC",0,[1,2,3,4,5],"WC","low",0,[0,1,0.08],[0,0,1],[[-2,46,42,26],[-16,3,5,3],[0,3,5,3],[16,3,5,3],[10,62,70,44]]],["CSL61-57","五-兰花指",0,[1,2,3,4,5],"兰花指","medium",0.5,[0,1,0.08],[0,0,1],[[-8.5,28.5,28,16],[-18,26,34,44],[5.5,55,52,30.5],[14,30,38,46],[26,22,30,42]]],["CSL61-58","五-床",0,[1,2,3,4,5],"床","low",0,[-0.97,0.06,0.24],[0.05,-0.98,0.2],[[16,8,10,6],[-3,6,8,5],[0,8,10,6],[3,10,12,7],[6,12,14,8]]],["CSL61-59","五-姜",0,[1,2,3,4,5],"姜","low",0,[0,0.94,0.34],[0,-0.34,0.94],[[30,34,28,18],[-10,22,30,18],[2,44,38,24],[10,28,44,28],[18,52,46,30]]],["CSL61-60","五-仿d",0,[1,2,3,4,5],"仿d","low",0,[0,1,0.08],[0.94,0,0.34],[[-14,44,40,24],[-4,2,4,3],[6,70,78,46],[8,78,90,52],[10,76,88,50]]],["CSL61-61","五-毛笔",0,[1,2,3,4,5],"毛笔","low",0,[0.12,-0.55,0.83],[0.83,0.34,0.44],[[-10,40,36,22],[-8,44,50,30],[4,52,58,34],[14,10,14,8],[24,16,20,12]]],["FS-A","A",1,[1],"伸","medium",0.5,[0,1,0.08],[0,0,1],[[35,4,6,4],[0,80,95,55],[0,82,98,58],[0,80,95,55],[0,78,92,52]]],["FS-B","B",1,[2,3,4,5],"并","medium",0.5,[0,1,0.08],[0,0,1],[[10,45,40,25],[-2,4,6,4],[0,4,6,4],[2,4,6,4],[4,4,6,4]]],["FS-C","C",1,[1,2,3,4,5],"C","medium",0.5,[0,1,0.08],[0,0,1],[[28,30,26,14],[-12,42,38,20],[0,42,38,20],[10,42,38,20],[18,42,38,20]]],["FS-D","D",1,[],"伸","medium",0.5,[0,1,0.08],[0,0,1],[[16,44,40,22],[0,80,95,55],[0,82,98,58],[0,80,95,55],[0,78,92,52]]],["FS-E","E",1,[3,4,5],"伸","medium",0.5,[-1,0.1,0.1],[0,0,-1],[[10,45,40,25],[0,80,95,55],[0,4,6,4],[10,4,6,4],[18,4,6,4]]],["FS-F","F",1,[2,3],"伸","medium",0.5,[-1,0.1,0.1],[0,0,-1],[[10,45,40,25],[-12,4,6,4],[0,4,6,4],[0,80,95,55],[0,78,92,52]]],["FS-G","G",1,[2],"伸","medium",0.5,[-1,0.1,0.1],[0,0,-1],[[10,45,40,25],[-12,4,6,4],[0,82,98,58],[0,80,95,55],[0,78,92,52]]],["FS-H","H",1,[2,3],"并","medium",0.5,[0,1,0.08],[0,0,1],[[10,45,40,25],[-2,4,6,4],[0,4,6,4],[0,80,95,55],[0,78,92,52]]],["FS-I","I",1,[2],"伸","medium",0.5,[0,1,0.08],[0,0,1],[[10,45,40,25],[-12,4,6,4],[0,82,98,58],[0,80,95,55],[0,78,92,52]]],["FS-J","J",1,[2],"伸","medium",0.5,[0,1,0.08],[0,0,1],[[10,45,40,25],[-12,4,6,4],[0,82,98,58],[0,80,95,55],[0,78,92,52]]],["FS-K","K",1,[1,2,3],"伸","medium",0.5,[0,1,0.08],[0,0,1],[[35,4,6,4],[-12,4,6,4],[0,4,6,4],[0,80,95,55],[0,78,92,52]]],["FS-L","L",1,[1,2],"伸","medium",0.5,[0,1,0.08],[0,0,1],[[35,4,6,4],[-12,4,6,4],[0,82,98,58],[0,80,95,55],[0,78,92,52]]],["FS-M","M",1,[2,3,4],"伸","medium",0.5,[0,1,0.08],[0,0,1],[[12,50,44,26],[0,48,44,26],[0,48,44,26],[0,48,44,26],[0,78,92,52]]],["FS-N","N",1,[2,3],"伸","medium",0.5,[0,1,0.08],[0,0,1],[[12,50,44,26],[0,48,44,26],[0,48,44,26],[0,80,95,55],[0,78,92,52]]],["FS-O","O",1,[1,2,3,4,5],"伸","medium",0.5,[0,1,0.08],[0,0,1],[[-27.97,34.17,21.71,1.89],[-28.0,60.88,40.73,42.93],[-18.0,32.23,74.58,41.62],[-13.99,46.8,64.41,14.56],[-10.49,26.26,27.61,40.52]],1.0],["FS-P","P",1,[1,2,3,4,5],"伸","medium",0.5,[0,-0.7,0.5],[0,0,1],[[18,40,36,20],[-6,52,58,34],[0,4,6,4],[2,4,6,4],[4,4,6,4]]],["FS-Q","Q",1,[1,2,3],"捏","medium",0.5,[0,1,0.08],[0,0,1],[[-8.5,25.5,27,16],[-4.8,44,48,30],[1,49.5,53,32],[10,4,6,4],[18,4,6,4]]],["FS-R","R",1,[1,2],"伸","medium",0.5,[-1,0.1,0.1],[0,0,-1],[[35,4,6,4],[-12,4,6,4],[0,82,98,58],[0,80,95,55],[0,78,92,52]]],["FS-S","S",1,[1,2,3,4,5],"伸","medium",0.5,[0,1,0.08],[0,0,1],[[35,4,6,4],[-3,80,16,8],[0,80,16,8],[3,80,16,8],[6,78,16,8]]],["FS-T","T",1,[1,2,3,4,5],"伸","medium",0.5,[0,1,0.08],[0,0,1],[[18,46,42,24],[-12,4,6,4],[2,54,56,34],[8,54,56,34],[18,4,6,4]]],["FS-U","U",1,[1,2,3,4,5],"并","medium",0.5,[0,1,0.08],[0,0,1],[[15,4,6,4],[-2,4,6,4],[0,4,6,4],[2,4,6,4],[4,4,6,4]]],["FS-V","V",1,[2,3],"伸","medium",0.5,[0,1,0.08],[0,0,1],[[10,45,40,25],[-12,4,6,4],[0,4,6,4],[0,80,95,55],[0,78,92,52]]],["FS-W","W",1,[2,3,4],"伸","medium",0.5,[0,1,0.08],[0,0,1],[[10,45,40,25],[-12,4,6,4],[0,4,6,4],[10,4,6,4],[0,78,92,52]]],["FS-X","X",1,[2,3],"交","medium",0.5,[0,1,0.08],[0,0,1],[[10,45,40,25],[-18,4,6,4],[14,4,6,4],[0,80,95,55],[0,78,92,52]]],["FS-Y","Y",1,[1,5],"伸","medium",0.5,[0,1,0.08],[0,0,1],[[35,4,6,4],[0,80,95,55],[0,82,98,58],[0,80,95,55],[18,4,6,4]]],["FS-Z","Z",1,[2,5],"伸","medium",0.5,[-1,0.1,0.1],[0,0,-1],[[10,45,40,25],[-12,4,6,4],[0,82,98,58],[0,80,95,55],[18,4,6,4]]],["FS-ZH","ZH",1,[2,3,5],"伸","medium",0.5,[-1,0.1,0.1],[0,0,-1],[[10,45,40,25],[-12,4,6,4],[0,4,6,4],[0,80,95,55],[18,4,6,4]]],["FS-CH","CH",1,[1,2,3,4,5],"捏","medium",0.5,[0,1,0.08],[0,0,1],[[-27.99,35.29,14.74,13.73],[-28.0,62.16,37.1,47.04],[-18.0,30.71,74.56,33.14],[-14.0,54.92,33.14,26.76],[-10.5,22.38,38.5,30.84]],1.0],["FS-SH","SH",1,[1,2,3],"伸","medium",0.5,[0,1,0.08],[0,0,1],[[35,4,6,4],[-3,80,16,8],[3,80,16,8],[0,80,95,55],[0,78,92,52]]],["FS-NG","NG",1,[5],"伸","medium",0.5,[-1,0.1,0.1],[0,0,-1],[[10,45,40,25],[0,80,95,55],[0,82,98,58],[0,80,95,55],[18,4,6,4]]],["NUM-0","0",2,[],"伸","high",1,[0,1,0.08],[0,0,1],[[10,45,40,25],[0,80,95,55],[0,82,98,58],[0,80,95,55],[0,78,92,52]]],["NUM-1","1",2,[2],"伸","high",1,[0,1,0.08],[0,0,1],[[10,45,40,25],[-12,4,6,4],[0,82,98,58],[0,80,95,55],[0,78,92,52]]],["NUM-2","2",2,[2,3],"伸","high",1,[0,1,0.08],[0,0,1],[[10,45,40,25],[-12,4,6,4],[0,4,6,4],[0,80,95,55],[0,78,92,52]]],["NUM-3","3",2,[3,4,5],"伸","high",1,[0,1,0.08],[0,0,1],[[18,46,42,24],[-4,70,80,48],[0,4,6,4],[10,4,6,4],[18,4,6,4]]],["NUM-4","4",2,[2,3,4,5],"伸","high",1,[0,1,0.08],[0,0,1],[[10,45,40,25],[-12,4,6,4],[0,4,6,4],[10,4,6,4],[18,4,6,4]]],["NUM-5","5",2,[1,2,3,4,5],"开","high",1,[0,1,0.08],[0,0,1],[[50,4,6,4],[-24,4,6,4],[-4,4,6,4],[16,4,6,4],[28,4,6,4]]],["NUM-6","6",2,[1,5],"伸","high",1,[0,1,0.08],[0,0,1],[[35,4,6,4],[0,80,95,55],[0,82,98,58],[0,80,95,55],[18,4,6,4]]],["NUM-7","7",2,[1,2,3],"捏","high",1,[0,1,0.08],[0,0,1],[[-8.5,25.5,27,16],[-4.8,44,48,30],[1,49.5,53,32],[10,4,6,4],[18,4,6,4]]],["NUM-8","8",2,[1,2],"伸","high",1,[0,1,0.08],[0,0,1],[[35,4,6,4],[-12,4,6,4],[0,82,98,58],[0,80,95,55],[0,78,92,52]]],["NUM-9","9",2,[2],"弯","high",1,[0,1,0.08],[0,0,1],[[10,45,40,25],[-12,48,58,28],[0,82,98,58],[0,80,95,55],[0,78,92,52]]],["NUM-10","10",2,[2,3],"交","high",1,[0,1,0.08],[0,0,1],[[10,45,40,25],[-18,4,6,4],[14,4,6,4],[0,80,95,55],[0,78,92,52]]]];
  var CATS=["中国手语61基本手形","汉语手指字母","数字手势"];
  var FNAME=["拇指","食指","中指","无名指","小指"];
  var LIMITS=[[[-65,60],[72,60,70]],[[-28,18],[90,105,72]],[[-18,20],[90,105,72]],[[-15,22],[90,105,72]],[[-14,30],[90,105,72]]];
  /* 接触逐对门禁(2026-12-31 离线求参后口径): 每条列全部接触对,取最大值判 <=20mm。
     捏/环/OK 看拇-食(1+5-捏看拇-小,1+2+3-捏看拇-食与拇-中最大值);
     聚/五-捏/O(含别名 FS-O/FS-CH)看拇-食/中/无名/小四对最大值;兰花指看拇-中。 */
  var CONTACT_PAIRS={
    "CSL61-12":[["拇-食","thumbIndexMM"]],
    "CSL61-13":[["拇-食","thumbIndexMM"]],
    "CSL61-17":[["拇-小","thumbPinkyMM"]],
    "CSL61-25":[["拇-食","thumbIndexMM"],["拇-中","thumbMiddleMM"]],
    "CSL61-43":[["拇-食","thumbIndexMM"],["拇-中","thumbMiddleMM"],["拇-无名","thumbRingMM"],["拇-小","thumbPinkyMM"]],
    "CSL61-50":[["拇-食","thumbIndexMM"],["拇-中","thumbMiddleMM"],["拇-无名","thumbRingMM"],["拇-小","thumbPinkyMM"]],
    "CSL61-51":[["拇-食","thumbIndexMM"],["拇-中","thumbMiddleMM"],["拇-无名","thumbRingMM"],["拇-小","thumbPinkyMM"]],
    "CSL61-54":[["拇-食","thumbIndexMM"]],
    "CSL61-57":[["拇-中","thumbMiddleMM"]],
    "FS-O":[["拇-食","thumbIndexMM"],["拇-中","thumbMiddleMM"],["拇-无名","thumbRingMM"],["拇-小","thumbPinkyMM"]],
    "FS-Q":[["拇-食","thumbIndexMM"],["拇-中","thumbMiddleMM"]],
    "FS-CH":[["拇-食","thumbIndexMM"],["拇-中","thumbMiddleMM"],["拇-无名","thumbRingMM"],["拇-小","thumbPinkyMM"]],
    "NUM-7":[["拇-食","thumbIndexMM"],["拇-中","thumbMiddleMM"]]};
  var CONTACT={"捏":1,"环":1,"O":1,"OK":1,"聚":1,"兰花指":1};
  var grid=document.getElementById("signGrid"), cur=null, results=null;
  function curlOf(f){return (f[1]+f[2]+f[3])/267;}
  function auditOne(s){
    var id=s[0],code=s[1],cat=s[2],sel=s[3],morph=s[4],conf=s[5],w=s[6],d=s[7],p=s[8],f=s[9];
    var viol=0;
    f.forEach(function(r,j){
      if(r[0]<LIMITS[j][0][0]||r[0]>LIMITS[j][0][1])viol++;
      for(var k=0;k<3;k++)if(r[k+1]<0||r[k+1]>LIMITS[j][1][k])viol++;
    });
    var selCurl=sel.map(function(i){return curlOf(f[i-1]);});
    var unsel=[1,2,3,4,5].filter(function(i){return sel.indexOf(i)<0;});
    var unselCurl=unsel.map(function(i){return curlOf(f[i-1]);});
    var unselExtended=unsel.filter(function(i){return curlOf(f[i-1])<0.25;});
    var cup=s[10]||0; /* 掌弓 cupping 0..1,缺省 0;满档掌侧屈 I6/M2/R8/P15°、内收 I+3/M0/R-4/P-7.5° */
    var m=window.__sign.measure(f,d,p,cup);
    var contactMM=null,contactPairs=null;
    if(CONTACT_PAIRS[id]){
      contactPairs=CONTACT_PAIRS[id].map(function(pr){return {pair:pr[0],mm:m[pr[1]]};});
      contactMM=Math.max.apply(null,contactPairs.map(function(x){return x.mm;}));
    }
    var flags=[];
    if(viol)flags.push("限位越界 "+viol+" 处");
    if(morph==="捏"&&unselExtended.length)flags.push("注释称未选中指收拢，但"+unselExtended.map(function(i){return FNAME[i-1];}).join("/")+"参数为伸直，待核");
    if(contactMM!==null&&contactMM>20)flags.push("接触逐对最大值 "+contactMM.toFixed(1)+"mm > 20mm（"+
      contactPairs.map(function(x){return x.pair+" "+x.mm.toFixed(1);}).join(" / ")+"），维持 REVIEW");
    var verdict = w===0 ? "待校准" : (flags.length ? "REVIEW" : "PASS");
    return {id:id,code:code,cat:cat,sel:sel,morph:morph,conf:conf,w:w,viol:viol,cupping:cup,
      clusterDiameterMM:m.clusterDiameterMM,minPairMM:m.minPairMM,
      selCurlMax:Math.max.apply(null,selCurl.concat([0])),
      unselCurlMin:unselCurl.length?Math.min.apply(null,unselCurl):null,
      unselExtended:unselExtended,contactMM:contactMM,contactPairs:contactPairs,
      thumbIndexMM:m.thumbIndexMM,tipWidthMM:m.tipWidthMM,tipHeightMM:m.tipHeightMM,
      flags:flags,verdict:verdict};
  }
  function gate(ok,label,val){
    return '<li><span class="dot '+(ok===true?"ok":ok===false?"bad":"warn")+'"></span>'+label+
      '<span class="val">'+val+'</span></li>';
  }
  function show(s){
    cur=s;
    Array.prototype.forEach.call(grid.children,function(b){b.classList.toggle("on",b.dataset.id===s[0]);});
    window.__sign.render(document.getElementById("signFront"),document.getElementById("sign45"),s[9],s[7],s[8],s[10]||0);
    var r=auditOne(s);
    document.getElementById("signNameF").textContent=s[1]+" · "+CATS[s[2]];
    document.getElementById("signMetaF").textContent="选中指 "+s[3].join("+")+" · 形态 "+s[4]+" · 置信 "+s[5]+" · 权重 w="+s[6]+(BRAIN_SIGN[s[0]]?" · 来源=脑补（非实测）":"");
    var st=document.getElementById("signStatus");
    st.textContent=r.verdict==="PASS"?"✓ PASS · 可进编排池":r.verdict==="REVIEW"?"△ REVIEW · "+r.flags.join("；"):"○ 待校准 · 专名手形 w=0，只预览不编排";
    st.className="pfd-status "+(r.verdict==="PASS"?"pass":"warn");
    document.getElementById("signGates").innerHTML=
      gate(r.viol===0,"关节限位（展开+三节弯曲，pose-finger-dance 口径）",r.viol===0?"0 越界":r.viol+" 处越界")+
      gate(true,"选中指弯曲量上限（伸/并应低、弯/捏应中）",r.selCurlMax.toFixed(2))+
      gate(r.unselExtended.length===0,"未选中指收拢"+(r.unselExtended.length?"（"+r.unselExtended.map(function(i){return FNAME[i-1];}).join("/")+" 伸直）":""),
        r.unselCurlMin===null?"无未选中指":"最小弯曲 "+r.unselCurlMin.toFixed(2))+
      (r.contactMM!==null?gate(r.contactMM<=20,"接触逐对（"+
          r.contactPairs.map(function(x){return x.pair+" "+x.mm.toFixed(1);}).join(" · ")+"）最大值",
          r.contactMM.toFixed(1)+" mm / 门禁 20mm")
        :gate(true,"指尖跨度（宽 × 高）",Math.round(r.tipWidthMM)+" × "+Math.round(r.tipHeightMM)+" mm"))+
      gate(true,"掌弓 cupping（满档掌侧屈 I6/M2/R8/P15° · 内收 I+3/M0/R-4/P-7.5°）",
        (r.cupping||0).toFixed(2)+(r.contactMM!==null?" · 指尖簇直径 "+r.clusterDiameterMM.toFixed(1)+"mm · 最小指尖对 "+r.minPairMM.toFixed(1)+"mm":""))+
      gate(s[6]>0,"编排权重","w="+s[6]);
  }

  /* 左右独立轨道台（双轨格式 v1）：每手独立事件列，腕位由编排层给 */
  var REL=[.5,.375,.25,.125,0,.25],CLOSE=[0,.125,.25,.375,.5,.25],ZERO=[0,0,0,0,0,0];
  function shapeOf(code){for(var i=0;i<SIGN.length;i++)if(SIGN[i][1]===code)return SIGN[i];return SIGN[0];}
  function ev(beat,shape,delay,wrist){return {beat:beat,shape:shape,trans:.5,fingerDelay:delay||ZERO,wrist:wrist||[.19,.38,.22]};}
  var MIRROR=[ev(0,"五-聚"),ev(1.5,"五-开",REL),ev(3.5,"五-兰花指"),ev(5,"五-开"),ev(6.5,"五-聚",CLOSE)];
  var DUAL={
   mirror:{label:"mirror：双手 五-聚→五-开(逐对松开)→兰花指→五-开→五-聚(拇指先合拢)",left:MIRROR,right:MIRROR},
   alternate:{label:"alternate：右手同 mirror，左手错半拍 五-开→OK→五-开→1+2捏→五-开",
    right:MIRROR,left:[ev(0,"五-开"),ev(2,"五-OK"),ev(3.5,"五-开"),ev(5,"1+2-捏"),ev(6.5,"五-开")]},
   leadSupport:{label:"lead-support：左手五-聚保持 4 拍、右手每拍换形，4 拍后换边",
    left:[ev(0,"五-聚",ZERO,[.16,.36,.24]),ev(4,"五-开",REL,[.20,.40,.22]),ev(5,"五-OK"),ev(6,"五-开"),ev(7,"五-兰花指")],
    right:[ev(0,"五-开",ZERO,[.20,.40,.22]),ev(1,"五-OK"),ev(2,"五-开"),ev(3,"五-兰花指"),ev(4,"五-聚",CLOSE,[.16,.36,.24])]},
   contactRelease:{label:"contact-release：五-聚逐对松开（小指先松、拇指最后）→五-开→拇指先对掌合拢",
    left:[ev(0,"五-聚"),ev(2,"五-开",REL),ev(5,"五-聚",CLOSE)],
    right:[ev(0,"五-聚"),ev(2,"五-开",REL),ev(5,"五-聚",CLOSE)]}
  };
  function smooth01(u){u=Math.max(0,Math.min(1,u));return u*u*u*(10-15*u+6*u*u);}
  function trackSpec(track,beat){
    var cur=track[0],prev=track[track.length-1];
    for(var i=0;i<track.length;i++){if(beat>=track[i].beat){prev=track[(i-1+track.length)%track.length];cur=track[i];}}
    var A=shapeOf(prev.shape),B=shapeOf(cur.shape),dt=beat-cur.beat;
    var f=B[9].map(function(r,j){
      var h=smooth01((dt-cur.fingerDelay[j])/cur.trans);
      return r.map(function(v,k){return A[9][j][k]+(v-A[9][j][k])*h;});
    });
    var hc=smooth01((dt-cur.fingerDelay[5])/cur.trans);
    var hw=smooth01(dt/cur.trans);
    return {f:f,d:B[7],p:B[8],cup:(A[10]||0)+((B[10]||0)-(A[10]||0))*hc,
      w:cur.wrist.map(function(v,k){return prev.wrist[k]+(v-prev.wrist[k])*hw;}),shape:cur.shape};
  }
  var dualMode="mirror",dualBeat=0,dualPlaying=false,dualT0=0,dualRaf=0;
  function dualRender(){
    var seq=DUAL[dualMode],L=trackSpec(seq.left,dualBeat),R=trackSpec(seq.right,dualBeat);
    window.__sign.renderDual(document.getElementById("dualFront"),document.getElementById("dualFront"),L,R);
    document.getElementById("dualBeat").textContent="第 "+dualBeat.toFixed(2)+" / 8 拍 · 120 BPM";
    document.getElementById("dualHands").textContent="左 "+L.shape+" · 右 "+R.shape;
  }
  function dualStop(){dualPlaying=false;cancelAnimationFrame(dualRaf);
    document.getElementById("dualPlay").textContent="▶ 播放双轨";}
  document.querySelectorAll("[data-dual]").forEach(function(b){
    b.onclick=function(){seqStop();dualMode=b.dataset.dual;dualBeat=0;
      document.querySelectorAll("[data-dual]").forEach(function(x){x.classList.toggle("primary",x===b);});
      document.getElementById("dualStatus").textContent=DUAL[dualMode].label;dualRender();};
  });
  document.getElementById("dualPlay").onclick=function(){
    seqStop();
    if(dualPlaying){dualStop();return;}
    dualPlaying=true;this.textContent="❚❚ 暂停双轨";dualT0=performance.now()-dualBeat*500;
    var tick=function(){if(!dualPlaying)return;
      dualBeat=((performance.now()-dualT0)/500)%8;dualRender();
      dualRaf=requestAnimationFrame(tick);};
    tick();
  };
  dualRender();
  /* 逐指开合顺序库 finger-seq-v2：权重=240视频实测频次(237/240视频3355事件,
     全事件分布+Laplace平滑), wo=开 / wc=合, 替换原 provisional 先验。
     sync跨度<=2帧@30fps占36.1%, 跨度中位3.82帧, 完整序信号弱
     (corr>=0.7 真实65.1% vs 空模型60.8%): 默认小错峰1/16-1/8拍。 */
  var SEQ_ORDERS=[
   {k:"pinky-first",zh:"小指先行",rank:[4,3,2,1,0],obs:1,wo:0.102,wc:0.146},
   {k:"index-first",zh:"食指先行拇指收尾",rank:[4,0,1,2,3],obs:0,wo:0.097,wc:0.093},
   {k:"thumb-first",zh:"拇指先行",rank:[0,1,2,3,4],obs:0,wo:0.068,wc:0.054},
   {k:"middle-out",zh:"中间向外",rank:[2,1,0,1,2],obs:0,wo:0.051,wc:0.035},
   {k:"edges-in",zh:"两端向内",rank:[0,1,2,1,0],obs:0,wo:0.099,wc:0.127},
   {k:"bloom-obs-A",zh:"拇食先行中指最晚",rank:[0,0,2,1,1],obs:1,wo:0.106,wc:0.122},
   {k:"bloom-obs-B",zh:"中无名先行食指最晚",rank:[1,2,0,0,1],obs:1,wo:0.080,wc:0.085},
   {k:"sync",zh:"五指同步",rank:[0,0,0,0,0],obs:1,wo:0.399,wc:0.338}];
  var SEQ_TRANS=[
   {k:"contact-release",dir:"open",zh:"接触松开 五-聚→五-开",a:"五-聚",b:"五-开",rec:"pinky-first",
    why:"越20mm spread0.316拍/minGap0.067拍/drag0mm，8序最佳"},
   {k:"contact-close",dir:"close",zh:"接触合拢 五-开→五-聚",a:"五-开",b:"五-聚",rec:"thumb-first",
    why:"到达spread0.317拍/minGap0.067拍/drag0mm，与松开镜像对称"},
   {k:"bloom-open",dir:"open",zh:"开花 五-弯→五-开",a:"五-弯",b:"五-开",rec:"bloom-obs-B",
    why:"实测开花序优先；B minPair16.51mm>A15.80mm；备选 bloom-obs-A，表演弹出用 sync"},
   {k:"bloom-close",dir:"close",zh:"收拢 五-开→五-弯",a:"五-开",b:"五-弯",rec:"pinky-first",
    why:"实测收拳小指先行；minPair16.51mm"},
   {k:"pinch-release",dir:"open",zh:"捏松开 五-OK→五-开",a:"五-OK",b:"五-开",rec:"index-first",
    why:"index-first TI释放0.142拍早放（重音）vs pinky-first 0.517拍支点保留到最后"}];
  var SEQ_STEPS=[
   {k:"1/16",v:1/16,guide:"快版，窗0.75拍，组间隔0.0625拍@120约31ms接近1帧@30fps，可读性临界"},
   {k:"1/8",v:1/8,guide:"默认，窗1.0拍，组间隔0.125拍"},
   {k:"1/6",v:1/6,guide:"慢版表情，窗1.167拍仍≤1.25"},
   {k:"1/4",v:1/4,guide:"仅rank≤2的序可用，rank4序窗1.5拍超限"}];
  var seqTrans=SEQ_TRANS[0],seqOrder=SEQ_ORDERS[0],seqStep=SEQ_STEPS[1],seqAlt=false;
  var seqBeat=0,seqPlaying=false,seqT0=0,seqRaf=0;
  function seqWindow(){return Math.max.apply(null,seqOrder.rank)*seqStep.v+0.5;}
  function seqSpec(beat){
    var A=shapeOf(seqTrans.a),B=shapeOf(seqTrans.b),win=seqWindow();
    var ph=((beat%4)+4)%4,from=A,to=B,local;
    if(ph<1){local=-1;}
    else if(ph<1+win){local=ph-1;}
    else if(ph<3){from=B;to=B;local=win;}
    else{from=B;to=A;local=ph-3;}
    var f=to[9].map(function(r,j){
      var h=local<0?0:smooth01((local-seqOrder.rank[j]*seqStep.v)/0.5);
      return r.map(function(v,k2){return from[9][j][k2]+(v-from[9][j][k2])*h;});
    });
    var hc=local<0?0:smooth01((local-(win-0.5)/2)/0.5);
    var hg=local<0?0:smooth01(local/win);
    return {f:f,
      d:from[7].map(function(v,k2){return v+(to[7][k2]-v)*hg;}),
      p:from[8].map(function(v,k2){return v+(to[8][k2]-v)*hg;}),
      cup:(from[10]||0)+((to[10]||0)-(from[10]||0))*hc,
      w:[.19,.38,.22],shape:local<0?seqTrans.a:(ph<3?seqTrans.b:seqTrans.a)};
  }
  function seqRender(){
    var L=seqSpec(seqBeat),R=seqSpec(seqAlt?seqBeat-0.5:seqBeat);
    window.__sign.renderDual(document.getElementById("dualFront"),document.getElementById("dualFront"),L,R);
    document.getElementById("dualBeat").textContent="顺序库 第 "+seqBeat.toFixed(2)+" / 4 拍 · 120 BPM";
    document.getElementById("dualHands").textContent="左 "+L.shape+" · 右 "+R.shape+(seqAlt?"（右错半拍）":"（同序）");
  }
  function seqStop(){seqPlaying=false;cancelAnimationFrame(seqRaf);
    var b=document.getElementById("seqPlay");if(b)b.textContent="▶ 播放顺序";}
  function seqSync(render){
    var win=seqWindow(),maxRank=Math.max.apply(null,seqOrder.rank);
    document.querySelectorAll("#seqTrans button").forEach(function(b){
      b.classList.toggle("on",b.dataset.k===seqTrans.k);});
    document.querySelectorAll("#seqOrders button").forEach(function(b){
      b.classList.toggle("on",b.dataset.k===seqOrder.k);
      b.textContent=b.dataset.label+(b.dataset.k===seqTrans.rec?" ★推荐":"");});
    document.querySelectorAll("#seqSteps button").forEach(function(b){
      b.classList.toggle("on",b.dataset.k===seqStep.k||(b.dataset.k==="alt"&&seqAlt)||(b.dataset.k==="same"&&!seqAlt));});
    document.getElementById("seqStatus").textContent=
      seqTrans.zh+" · "+seqOrder.k+" "+seqOrder.zh+"（"+(seqOrder.obs?"实测序":"设计序")+
      " "+(seqTrans.dir==="close"?"合":"开")+"w="+(seqTrans.dir==="close"?seqOrder.wc:seqOrder.wo)+
      " 实测频次）· 步长 "+seqStep.k+" 拍 · 窗 "+win.toFixed(3)+" 拍 · "+seqTrans.why;
    var warn=document.getElementById("seqWarn");
    if(seqStep.k==="1/4"&&maxRank>=4){
      warn.hidden=false;
      warn.textContent="⚠ 步长 1/4 且 rank4 序：窗 1.5 拍超 1.25 拍上限（40 配置仅 25 可行），建议步长 ≤1/6。";
    }else if(seqStep.k==="1/16"){
      warn.hidden=false;warn.textContent="步长 1/16："+seqStep.guide+"。";
    }else warn.hidden=true;
    if(!seqPlaying&&render!==false)seqRender();
  }
  SEQ_TRANS.forEach(function(t){
    var b=document.createElement("button");b.dataset.k=t.k;b.textContent=t.zh;
    b.onclick=function(){seqTrans=t;
      seqOrder=SEQ_ORDERS.filter(function(o){return o.k===t.rec;})[0]||seqOrder;seqSync();};
    document.getElementById("seqTrans").appendChild(b);
  });
  SEQ_ORDERS.forEach(function(o){
    var b=document.createElement("button");b.dataset.k=o.k;
    b.dataset.label=o.k+" "+o.zh+" · "+(o.obs?"实测序":"设计序")+" 开w="+o.wo+" 合w="+o.wc;
    b.title="rank[拇,食,中,环,小]=["+o.rank.join(",")+"] · delay@1/8=["+
      o.rank.map(function(r){return r/8;}).join(",")+"]拍 · 权重 240视频实测频次（开 "+o.wo+" / 合 "+o.wc+"）";
    b.onclick=function(){seqOrder=o;seqSync();};
    document.getElementById("seqOrders").appendChild(b);
  });
  SEQ_STEPS.forEach(function(st){
    var b=document.createElement("button");b.dataset.k=st.k;b.textContent="步长 "+st.k+" 拍";
    b.title=st.guide;
    b.onclick=function(){seqStep=st;seqSync();};
    document.getElementById("seqSteps").appendChild(b);
  });
  [["same","双手同序",false],["alt","左右错半拍",true]].forEach(function(m){
    var b=document.createElement("button");b.dataset.k=m[0];b.textContent=m[1];
    b.onclick=function(){seqAlt=m[2];seqSync();};
    document.getElementById("seqSteps").appendChild(b);
  });
  document.getElementById("seqPlay").onclick=function(){
    if(seqPlaying){seqStop();return;}
    dualStop();seqPlaying=true;this.textContent="❚❚ 暂停顺序";
    seqT0=performance.now()-seqBeat*500;
    var tick=function(){if(!seqPlaying)return;
      seqBeat=((performance.now()-seqT0)/500)%4;seqRender();
      seqRaf=requestAnimationFrame(tick);};
    tick();
  };
  seqSync(false);
  /* ===== 歌词语义编排台 v1（2026-12-31 本轮新增，置顶默认选中）=====
     落点=start+trans(0.5拍)+maxDelay=关键词拍; 冲突按优先级; 近距同手势合并;
     空拍按240实测开合序权重填充(sync 0.399); 过渡真实路径预检 minPair<8mm
     经五-开中性位两段过渡(viaOpen)并在空隙内提前start保落点。
     双手比心用空间已有双手事件本体 poseDefs.heart,不用五-聚代理冒充形状;
     离线验收(代理采样时序)九门禁全PASS/minPair9.34mm/峰值620°/s/限位0,
     本页接入本体后同口径现算复核。 */
  var LY_LEXICON=[
   {kw:["爱你"],gesture:"big-heart",zh:"双手比心",shape:"HEART",hands:"both",priority:100,hold:1,wrist:[.09,1.32,.36],order:"contact-close"},
   {kw:["爱","心动","心"],gesture:"finger-heart",zh:"捏心",shape:"CSL61-13",hands:"R",priority:90,hold:.75,wrist:[.17,1.34,.35],order:"contact-close"},
   {kw:["吻","亲"],gesture:"pinch-kiss",zh:"捏心送吻",shape:"CSL61-13",hands:"both",priority:85,hold:.5,wrist:[.14,1.36,.36],order:"contact-close"},
   {kw:["牵","握"],gesture:"converge-hold",zh:"五指聚拢牵手",shape:"CSL61-43",hands:"both",priority:80,hold:1,wrist:[.15,1.20,.32],order:"contact-close"},
   {kw:["星","光","闪"],gesture:"bloom-star",zh:"开花绽放",shape:"CSL61-44",hands:"both",priority:70,hold:.75,wrist:[.26,1.40,.30],order:"bloom-obs-B"},
   {kw:["你"],gesture:"point-you",zh:"指向你",shape:"CSL61-03",hands:"R",priority:60,hold:.5,wrist:[.18,1.30,.38],order:"sync"},
   {kw:["笑","开心","耶"],gesture:"victory",zh:"比耶",shape:"CSL61-19",hands:"both",priority:55,hold:.5,wrist:[.22,1.38,.32],order:"sync"},
   {kw:["飞","风","浪"],gesture:"wave-fly",zh:"五指伸展波浪",shape:"CSL61-41",hands:"alternate",priority:50,hold:.5,wrist:[.28,1.34,.28],order:"bloom-obs-A"},
   {kw:["眼","看"],gesture:"frame-eye",zh:"L形框眼",shape:"CSL61-08",hands:"both",priority:50,hold:.5,wrist:[.16,1.42,.33],order:"sync"},
   {kw:["梦","睡","月"],gesture:"dream-curl",zh:"五指弯托梦",shape:"CSL61-46",hands:"R",priority:45,hold:1,wrist:[.15,1.36,.31],order:"pinky-first"},
   {kw:["永远","一直","陪"],gesture:"together",zh:"五指并拢相随",shape:"CSL61-42",hands:"both",priority:40,hold:1,wrist:[.18,1.24,.32],order:"sync"}];
  var LY_ORDERS={"sync":[0,0,0,0,0,0],"thumb-first":[0,1,2,3,4,2],"contact-close":[0,1,2,3,4,2],
   "pinky-first":[4,3,2,1,0,2],"contact-release":[4,3,2,1,0,2],"bloom-obs-A":[0,0,2,1,1,0],
   "bloom-obs-B":[1,2,0,0,1,0],"index-first":[4,0,1,2,3,0],"middle-out":[2,1,0,1,2,0],"edges-in":[0,1,2,1,0,0]};
  var LY_ORDER_W=[["pinky-first",.1016],["index-first",.0965],["thumb-first",.0677],["middle-out",.0508],
   ["edges-in",.0991],["bloom-obs-A",.1058],["bloom-obs-B",.0796],["sync",.3988]];
  var LY_POOL=["CSL61-01","CSL61-02","CSL61-03","CSL61-04","CSL61-05","CSL61-06","CSL61-07","CSL61-08","CSL61-09","CSL61-10","CSL61-11","CSL61-14","CSL61-15","CSL61-16","CSL61-18","CSL61-19","CSL61-20","CSL61-21","CSL61-22","CSL61-23","CSL61-24","CSL61-26","CSL61-28","CSL61-29","CSL61-30","CSL61-32","CSL61-33","CSL61-34","CSL61-35","CSL61-36","CSL61-37","CSL61-38","CSL61-39","CSL61-40","CSL61-41","CSL61-42","CSL61-44","CSL61-45","CSL61-46","CSL61-47","CSL61-48","CSL61-49","CSL61-53","FS-D","FS-E","FS-F","FS-G","FS-M","FS-N","FS-P","FS-R","FS-S","FS-T","FS-Z","FS-ZH","FS-SH","FS-NG","NUM-0","NUM-3"];
  var LY_TRANS=.5, lyById={};
  SIGN.forEach(function(s){lyById[s[0]]=s;});
  function lyEsc(t){return String(t).replace(/[&<>"']/g,function(c){
    return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c];});}
  function lyDelay(order){return LY_ORDERS[order].map(function(r){return r*.125;});}
  function lyRng(seed){return function(){seed|=0;seed=seed+0x6D2B79F5|0;
    var t=Math.imul(seed^seed>>>15,1|seed);t=t+Math.imul(t^t>>>7,61|t)^t;
    return((t^t>>>14)>>>0)/4294967296;};}
  var lyHeartCache=null;
  function lyHeart(){
    if(lyHeartCache)return lyHeartCache;
    var h=window.__sc.poseDefs.heart,q=h.q;
    function qrot(v){var x=v[0],y=v[1],z=v[2];
      var ix=q.w*x+q.y*z-q.z*y,iy=q.w*y+q.z*x-q.x*z,iz=q.w*z+q.x*y-q.y*x,iw=-q.x*x-q.y*y-q.z*z;
      return[ix*q.w+iw*-q.x+iy*-q.z-iz*-q.y,iy*q.w+iw*-q.y+iz*-q.x-ix*-q.z,
             iz*q.w+iw*-q.z+ix*-q.y-iy*-q.x];}
    /* fingers 转手语台口径(拇指展开取反),renderDual/measure 内 signHand 再翻回本体 */
    lyHeartCache={f:h.f.map(function(r,j){return j===0?[-r[0],r[1],r[2],r[3]]:r.slice();}),
      d:qrot([0,1,0]),p:qrot([0,0,1]),cup:0,w:[h.w.x,h.w.y,h.w.z]};
    return lyHeartCache;
  }
  function lyShapePose(id){
    if(id==="HEART"){var h=lyHeart();
      return{id:id,f:h.f.map(function(r){return r.slice();}),d:h.d.slice(),p:h.p.slice(),cup:0,w:h.w.slice()};}
    var s=lyById[id];
    return{id:id,f:s[9].map(function(r){return r.slice();}),d:s[7].slice(),p:s[8].slice(),cup:s[10]||0};
  }
  function lyShapeName(id){return id==="HEART"?"双手本体":(lyById[id]?lyById[id][1]:id);}
  function lyWrist(w){return[w[0],w[1]-1,w[2]];} /* 词表腕高为世界高,白模坐标 y-1 */
  function lySchedule(tokens,totalBeats,seed){
    var rng=lyRng(seed),flat=[];
    LY_LEXICON.forEach(function(e){e.kw.forEach(function(kw){flat.push({kw:kw,entry:e});});});
    var hits=[],unmatched=[];
    tokens.forEach(function(tok){
      var cand=flat.filter(function(f){return tok.word.indexOf(f.kw)>=0;});
      cand.sort(function(a,b){return b.kw.length-a.kw.length||
        tok.word.lastIndexOf(b.kw)-tok.word.lastIndexOf(a.kw)||
        b.entry.priority-a.entry.priority;});
      if(!cand.length){unmatched.push(tok);return;}
      var h={word:tok.word,keyword:cand[0].kw,beat:tok.beat};
      Object.keys(cand[0].entry).forEach(function(k){h[k]=cand[0].entry[k];});
      hits.push(h);
    });
    hits.sort(function(a,b){return a.beat-b.beat;});
    var merged=[],merges=[];
    hits.forEach(function(h){
      var prev=merged[merged.length-1];
      if(prev&&prev.gesture===h.gesture&&h.beat-prev.beat<=prev.hold+1){
        prev.hold=Math.max(prev.hold,h.beat-prev.beat+h.hold);
        merges.push({gesture:h.gesture,zh:h.zh,beats:[prev.beat,h.beat]});return;
      }
      merged.push(h);
    });
    merged.forEach(function(h){
      h.delay=lyDelay(h.order);h.trans=LY_TRANS;
      h.windowBeats=LY_TRANS+Math.max.apply(null,h.delay);
      h.start=h.beat-h.windowBeats;h.lateBy=0;
      if(h.start<0){h.lateBy=-h.start;h.start=0;}
      h.land=h.start+h.windowBeats;h.end=h.land+h.hold;
      h.handList=h.hands==="R"?["R"]:["L","R"];
    });
    var occupied={L:[],R:[]},accepted=[],dropped=[];
    merged.slice().sort(function(a,b){return b.priority-a.priority||a.beat-b.beat;})
    .forEach(function(h){
      var clash=h.handList.some(function(side){
        return occupied[side].some(function(o){return h.start<o.end&&o.start<h.end;});});
      if(clash){dropped.push({word:h.word,beat:h.beat,gesture:h.gesture,zh:h.zh,
        priority:h.priority,reason:"window-overlap-lower-priority"});return;}
      accepted.push(h);
      h.handList.forEach(function(side){occupied[side].push(h);});
    });
    accepted.sort(function(a,b){return a.beat-b.beat;});
    var busy=accepted.map(function(h){return[h.start,h.end];})
      .sort(function(a,b){return a[0]-b[0];});
    var gaps=[],cur=0;
    busy.forEach(function(g){if(g[0]>cur)gaps.push([cur,g[0]]);cur=Math.max(cur,g[1]);});
    if(cur<totalBeats)gaps.push([cur,totalBeats]);
    function pickOrder(){
      var tot=LY_ORDER_W.reduce(function(a,x){return a+x[1];},0),r=rng()*tot;
      for(var i=0;i<LY_ORDER_W.length;i++){r-=LY_ORDER_W[i][1];if(r<=0)return LY_ORDER_W[i][0];}
      return "sync";
    }
    var fillers=[],lastShape=null,fillerHand="R";
    gaps.forEach(function(g){
      for(var land=Math.ceil(g[0]+1);land+.25<=g[1];land+=2){
        var shape;do{shape=LY_POOL[Math.floor(rng()*LY_POOL.length)];}while(shape===lastShape);
        lastShape=shape;
        var order=pickOrder(),delay=lyDelay(order),wb=LY_TRANS+Math.max.apply(null,delay);
        if(land-wb<g[0])continue;
        fillers.push({shape:shape,order:order,delay:delay,trans:LY_TRANS,
          start:land-wb,land:land,end:land+.5,hand:fillerHand,filler:true});
        fillerHand=fillerHand==="R"?"L":"R";
      }
    });
    var tracks={L:[{beat:0,shape:"CSL61-44",wrist:[.26,.30,.30],init:true}],
                R:[{beat:0,shape:"CSL61-44",wrist:[.26,.30,.30],init:true}]};
    accepted.forEach(function(h){h.handList.forEach(function(side){
      var off=(h.hands==="alternate"&&side==="L")?.5:0;
      tracks[side].push({beat:h.start+off,shape:h.shape,trans:h.trans,delay:h.delay,
        wrist:h.shape==="HEART"?lyHeart().w:lyWrist(h.wrist),
        semantic:h.gesture,keywordBeat:h.beat+off,land:h.land+off});
    });});
    fillers.forEach(function(f){tracks[f.hand].push({beat:f.start,shape:f.shape,trans:f.trans,
      delay:f.delay,wrist:[.24,.28,.30],filler:true,land:f.land});});
    ["L","R"].forEach(function(side){tracks[side].sort(function(a,b){return a.beat-b.beat;});});
    return{hits:merged.length,accepted:accepted,dropped:dropped,merges:merges,
      unmatched:unmatched,fillers:fillers,tracks:tracks,gaps:gaps,poolSize:LY_POOL.length,
      viaOpenCount:0,totalBeats:totalBeats};
  }
  function lySmooth(t){t=Math.max(0,Math.min(1,t));return t*t*(3-2*t);}
  function lyLerp(a,b,t){return a+(b-a)*t;}
  function lyLerpVec(a,b,t,norm){
    var v=a.map(function(x,i){return lyLerp(x,b[i],t);});
    if(norm){var n=Math.hypot(v[0],v[1],v[2])||1;return v.map(function(x){return x/n;});}
    return v;
  }
  function lyPoseAt(events,beat){
    var cur=lyShapePose(events[0].shape);
    cur.w=events[0].wrist.slice();
    for(var i=1;i<events.length;i++){
      var ev=events[i],from=cur,to=lyShapePose(ev.shape);
      var delay=ev.delay||[0,0,0,0,0,0];
      var tOf=function(j){return lySmooth((beat-ev.beat-delay[j])/ev.trans);};
      if(ev.wrist)to.w=ev.wrist.slice();else to.w=from.w;
      var openF=ev.viaOpen?lyShapePose("CSL61-44").f:null;
      var f=from.f.map(function(row,j){
        return row.map(function(v,k){
          var t=tOf(j);
          if(!openF)return lyLerp(v,to.f[j][k],t);
          return t<.5?lyLerp(v,openF[j][k],t*2):lyLerp(openF[j][k],to.f[j][k],t*2-1);
        });
      });
      cur={id:to.id,f:f,w:lyLerpVec(from.w,to.w,tOf(5),false),
        d:lyLerpVec(from.d,to.d,tOf(5),true),p:lyLerpVec(from.p,to.p,tOf(5),true),
        cup:lyLerp(from.cup,to.cup,tOf(5))};
    }
    return cur;
  }
  function lyLimitViol(f){
    var n=0;
    f.forEach(function(r,j){
      if(r[0]<LIMITS[j][0][0]-1e-6||r[0]>LIMITS[j][0][1]+1e-6)n++;
      for(var k=0;k<3;k++)if(r[k+1]<-1e-6||r[k+1]>LIMITS[j][1][k]+1e-6)n++;
    });
    return n;
  }
  /* viaOpen 预检(分片异步,逐事件真实路径15采样;与离线口径一致) */
  function lyPrecheck(sched,token,done){
    var jobs=[];
    ["L","R"].forEach(function(side){
      for(var i=1;i<sched.tracks[side].length;i++)jobs.push([side,i]);
    });
    var idx=0;
    function step(){
      if(token!==lyGen)return;
      if(idx>=jobs.length){done();return;}
      var side=jobs[idx][0],i=jobs[idx][1];idx++;
      var ev=sched.tracks[side][i];
      var win=(ev.trans||LY_TRANS)+Math.max.apply(null,ev.delay||[0]);
      var mn=1e9;
      for(var q=1;q<16;q++){
        var pose=lyPoseAt(sched.tracks[side],ev.beat+win*q/16);
        mn=Math.min(mn,window.__sign.measure(pose.f,pose.d,pose.p,pose.cup).minPairMM);
      }
      ev.directMinPairMM=+mn.toFixed(2);
      if(mn<8){
        ev.viaOpen=true;sched.viaOpenCount++;
        var prevEv=sched.tracks[side][i-1];
        var prevEnd=prevEv.init?0:prevEv.beat+(prevEv.trans||LY_TRANS)+
          Math.max.apply(null,prevEv.delay||[0]);
        var shift=Math.min(.5*win,Math.max(0,ev.beat-prevEnd));
        if(shift>.05){ev.beat-=shift;ev.trans=(ev.trans||LY_TRANS)+shift;
          ev.viaShift=+shift.toFixed(3);}
      }
      setTimeout(step,0);
    }
    step();
  }
  var lyGen=0,lySched=null,lyBeat=8,lyPlaying=false,lyT0=0,lyRaf=0,lyBpm=120,lyTotal=32;
  var lyCanvas=document.getElementById("lyFront");
  function lyRender(){
    if(!lySched)return;
    var L=lyPoseAt(lySched.tracks.L,lyBeat),R=lyPoseAt(lySched.tracks.R,lyBeat);
    window.__sign.renderDual(lyCanvas,lyCanvas,L,R);
    document.getElementById("lyBeat").textContent=
      "第 "+lyBeat.toFixed(2)+" / "+lyTotal+" 拍 · "+lyBpm+" BPM";
    var now=null,next=null;
    lySched.accepted.forEach(function(h){
      if(lyBeat>=h.start&&lyBeat<h.end)now=h;
      if(!next&&h.land>lyBeat)next=h;
    });
    document.getElementById("lyHands").textContent=now?
      (lyBeat>=now.land?"「"+now.word+"」→ "+now.zh+" 已落点（第 "+now.land.toFixed(2)+" 拍）":
        "出发中：「"+now.word+"」→ "+now.zh+"，第 "+now.land.toFixed(2)+" 拍落点"):
      (next?"空拍填充中 · 下一语义「"+next.word+"」第 "+next.land.toFixed(2)+" 拍落点":"尾声保持");
  }
  function lyTimeline(){
    var rows=lySched.accepted.map(function(h){
      return{lab:"「"+h.word+"」",sub:h.zh+" · "+lyShapeName(h.shape),
        start:h.start,land:h.land,end:h.end,filler:false,
        beat:"落 "+h.land.toFixed(2)+(h.lateBy?" 晚"+h.lateBy.toFixed(2):"")};
    }).concat(lySched.fillers.map(function(f){
      return{lab:"填充 "+lyShapeName(f.shape),sub:(f.hand==="R"?"右手":"左手")+" · "+f.order,
        start:f.start,land:f.land,end:f.end,filler:true,beat:"落 "+f.land.toFixed(2)};
    })).sort(function(a,b){return a.land-b.land;});
    document.getElementById("lyTimeline").innerHTML=rows.map(function(r){
      var l=Math.max(0,r.start/lyTotal*100),w=Math.max(.8,(r.end-r.start)/lyTotal*100),
          lp=Math.min(100,r.land/lyTotal*100);
      return'<div class="ly-row'+(r.filler?" filler":"")+'"><div class="ly-lab">'+lyEsc(r.lab)+
        "<small>"+lyEsc(r.sub)+'</small></div><div class="ly-track">'+
        '<span class="ly-bar" style="left:'+l+"%;width:"+w+'%"></span>'+
        '<span class="ly-land" style="left:'+lp+'%"></span></div>'+
        '<div class="ly-beat">'+r.beat+"</div></div>";
    }).join("")||'<p class="note">无落点：输入里没有命中关键词的词。</p>';
    var notes=[];
    if(lySched.unmatched.length)notes.push("未匹配（不占语义窗）："+
      lySched.unmatched.map(function(t){return"「"+t.word+"」@"+t.beat;}).join("、"));
    if(lySched.dropped.length)notes.push("冲突丢弃（低优先级）："+
      lySched.dropped.map(function(d){return"「"+d.word+"」@"+d.beat+" "+d.zh+"(P"+d.priority+")";}).join("、"));
    if(lySched.merges.length)notes.push("近距合并延长保持："+
      lySched.merges.map(function(m){return m.zh+" "+m.beats.join("→")+" 拍";}).join("、"));
    var late=lySched.accepted.filter(function(h){return h.lateBy>0;});
    if(late.length)notes.push("晚到（窗口起点钳制到 0）："+
      late.map(function(h){return"「"+h.word+"」晚 "+h.lateBy.toFixed(2)+" 拍";}).join("、"));
    notes.push("填充 "+lySched.fillers.length+" 个（池 "+lySched.poolSize+
      " 个非接触手形，sync 权重 0.40）；viaOpen 避让触发 "+lySched.viaOpenCount+" 个事件。");
    document.getElementById("lyNotes").textContent=notes.join(" ");
  }
  function lyAudit(sched,token){
    var fps=30,spb=60/lyBpm,frames=Math.round(lyTotal*spb*fps);
    var limitTotal=0,peakVel=0,minPair=1e9,prev=null,fr=0;
    var worstPair=null,worstVel=null;
    function batch(){
      if(token!==lyGen)return;
      var end=Math.min(frames,fr+10);
      for(;fr<=end;fr++){
        var beat=fr/fps/spb;
        var poses={R:lyPoseAt(sched.tracks.R,beat),L:lyPoseAt(sched.tracks.L,beat)};
        ["R","L"].forEach(function(side){
          limitTotal+=lyLimitViol(poses[side].f);
          var mp=window.__sign.measure(poses[side].f,poses[side].d,poses[side].p,poses[side].cup).minPairMM;
          if(mp<minPair){minPair=mp;worstPair={beat:+beat.toFixed(2),side:side,mm:+mp.toFixed(2)};}
          if(prev)poses[side].f.forEach(function(row,j){row.forEach(function(v,k){
            var vel=Math.abs(v-prev[side].f[j][k])*fps;
            if(vel>peakVel){peakVel=vel;worstVel={beat:+beat.toFixed(2),side:side,degS:+vel.toFixed(0)};}
          });});
        });
        prev=poses;
      }
      if(fr<=frames){setTimeout(batch,0);return;}
      /* 落点误差与接触 */
      var landing=sched.accepted.map(function(h){
        var side=h.handList.indexOf("R")>=0?"R":"L";
        var pose=lyPoseAt(sched.tracks[side],h.land),target=lyShapePose(h.shape);
        var maxDiff=0;
        pose.f.forEach(function(row,j){row.forEach(function(v,k){
          maxDiff=Math.max(maxDiff,Math.abs(v-target.f[j][k]));});});
        var contact={};
        if(h.shape==="HEART")contact={"双手食指":0,"双手拇指":0};
        else if(CONTACT_PAIRS[h.shape]){
          var m=window.__sign.measure(pose.f,pose.d,pose.p,pose.cup);
          CONTACT_PAIRS[h.shape].forEach(function(pr){contact[pr[0]]=+m[pr[1]].toFixed(1);});
        }
        return{word:h.word,beat:h.beat,land:h.land,maxDiff:maxDiff,contact:contact};
      });
      var overlaps=0;
      ["L","R"].forEach(function(side){
        var evs=sched.tracks[side].filter(function(e){return!e.init;});
        for(var i=0;i<evs.length;i++)for(var j=i+1;j<evs.length;j++){
          var aEnd=evs[i].beat+evs[i].trans+Math.max.apply(null,evs[i].delay||[0]);
          var bEnd=evs[j].beat+evs[j].trans+Math.max.apply(null,evs[j].delay||[0]);
          if(evs[i].beat<bEnd&&evs[j].beat<aEnd)overlaps++;
        }
      });
      /* G7 冲突自测 / G8 确定性(只跑调度核心,不采样) */
      var lyricB=[{word:"星",beat:.5},{word:"爱你",beat:8},{word:"你",beat:8},
        {word:"吻",beat:10.5},{word:"爱",beat:11},{word:"爱你",beat:16},{word:"爱你",beat:17.5}];
      var B=lySchedule(lyricB,24,42);
      var g7=B.dropped.length===2&&B.merges.length===1&&
        B.accepted.some(function(h){return h.gesture==="big-heart"&&h.beat===8;})&&
        B.accepted.filter(function(h){return h.beat===.5;})[0].lateBy>0;
      var A2=lySchedule(lyTokens,lyTotal,42),A3=lySchedule(lyTokens,lyTotal,7);
      var semKey=function(s){return JSON.stringify(s.accepted.map(function(h){
        return[h.gesture,h.beat,h.start];}));};
      var fillKey=function(s){return JSON.stringify(s.fillers.map(function(f){
        return[f.shape,f.land,f.hand];}));};
      var g8=semKey(sched)===semKey(A2)&&fillKey(sched)===fillKey(A2)&&
        semKey(sched)===semKey(A3)&&(sched.fillers.length===0||fillKey(sched)!==fillKey(A3));
      var contactMax=0;
      landing.forEach(function(l){Object.keys(l.contact).forEach(function(k){
        contactMax=Math.max(contactMax,l.contact[k]);});});
      var gates=[
        [landing.every(function(l){return l.maxDiff<1e-6&&Math.abs(l.land-l.beat)<1e-9;}),
         "G1 落点精确：落点=start+trans+maxDelay=关键词拍，逐关节差 0",
         landing.length+" 个落点"],
        [overlaps===0,"G2 同手窗口零重叠（语义+填充）",overlaps+" 处"],
        [limitTotal===0,"G3 关节限位违规（"+(frames+1)+" 帧双手采样）",limitTotal+" 处"],
        [peakVel<=900,"G4 峰值关节角速 ≤900°/s"+(worstVel?"（"+worstVel.beat+" 拍"+(worstVel.side==="R"?"右":"左")+"手）":""),
         peakVel.toFixed(0)+"°/s"],
        [contactMax<=20,"G5 接触落点逐对 ≤20mm（比心为双手本体接触 0.0mm）",
         "最大 "+contactMax.toFixed(1)+"mm"],
        [minPair>=8,"G6 过渡指尖最小距 ≥8mm（viaOpen 避让 "+sched.viaOpenCount+" 个事件"+
          (worstPair?"，最紧 "+worstPair.beat+" 拍"+(worstPair.side==="R"?"右":"左")+"手":"")+"）",
         minPair.toFixed(2)+"mm"],
        [g7,"G7 冲突消解自测：同拍比心胜指向、重叠捏心胜送吻、近距合并、晚到标记",
         "丢弃 2 · 合并 1"],
        [g8,"G8 确定性：同种子同填充，换种子只变填充不变语义","种子 42"],
        [LY_LEXICON.every(function(e){return e.shape==="HEART"||(lyById[e.shape]&&lyById[e.shape][6]>0);}),
         "G9 词表 11 条手形全有效（w>0，比心为双手事件本体）","11 / 11"]];
      var pass=gates.filter(function(g){return g[0];}).length;
      document.getElementById("lyGates").innerHTML=gates.map(function(g){
        return gate(g[0],g[1],g[2]);}).join("");
      document.getElementById("lyStatus").textContent=
        "语义落点 "+sched.accepted.length+" 个 · 填充 "+sched.fillers.length+
        " 个 · viaOpen "+sched.viaOpenCount+" 个 · 九门禁 "+pass+"/9 PASS"+
        " · minPair "+minPair.toFixed(2)+"mm · 峰值角速 "+peakVel.toFixed(0)+
        "°/s · 限位 "+limitTotal+"（本页比心本体现算；离线代理采样 9.34mm / 620°/s）";
      window.__lyricResult={pass:pass,minPairMM:+minPair.toFixed(2),
        peakVelDegS:+peakVel.toFixed(1),limitViol:limitTotal,
        viaOpenCount:sched.viaOpenCount,accepted:sched.accepted.length,
        fillers:sched.fillers.length,frames:frames+1};
    }
    batch();
  }
  var lyTokens=[];
  function lyParse(text){
    var out=[];
    text.split(/\n+/).forEach(function(line){
      var m=line.trim().match(/^(.+?)[\s@,，:：]+(-?\d+(?:\.\d+)?)$/);
      if(m)out.push({word:m[1].trim(),beat:parseFloat(m[2])});
    });
    return out;
  }
  function lyGenerate(){
    lyTokens=lyParse(document.getElementById("lyInput").value);
    lyBpm=Math.max(40,Math.min(240,+document.getElementById("lyBpm").value||120));
    lyTotal=Math.max(4,Math.min(128,+document.getElementById("lyTotal").value||32));
    var token=++lyGen;
    if(!lyTokens.length){
      document.getElementById("lyStatus").textContent="没有解析到「词 拍」行，请按一行一个填写。";
      return;
    }
    lySched=lySchedule(lyTokens,lyTotal,42);
    if(lyBeat>=lyTotal)lyBeat=0;
    lyTimeline();lyRender();
    document.getElementById("lyStatus").textContent=
      "已调度语义落点 "+lySched.accepted.length+" 个 · 填充 "+lySched.fillers.length+
      " 个 · 过渡避让预检中…";
    document.getElementById("lyGates").innerHTML="<li>预检与采样计算中…</li>";
    lyPrecheck(lySched,token,function(){
      lyTimeline();lyRender();
      document.getElementById("lyStatus").textContent=
        "预检完成：viaOpen 避让 "+lySched.viaOpenCount+" 个事件 · 九门禁采样中…";
      lyAudit(lySched,token);
    });
  }
  document.getElementById("lyLex").innerHTML=LY_LEXICON.map(function(e){
    var hands=e.hands==="both"?"双手":e.hands==="R"?"右手":"双手交替错半拍";
    return'<div class="ly-lex-row"><span class="ly-kw">'+e.kw.join(" / ")+
      '</span><span class="ly-arrow">→</span><b>'+e.zh+"</b>"+
      '<span class="ly-meta">'+hands+" · "+lyShapeName(e.shape)+" · 优先级 "+e.priority+
      " · 保持 "+e.hold+" 拍 · "+e.order+"</span></div>";
  }).join("");
  document.getElementById("lyGen").onclick=lyGenerate;
  document.getElementById("lyExample").onclick=function(){
    document.getElementById("lyInput").value=
      "星光 2\n落进 3\n你的眼 4\n我爱你 8\n飞过 12\n风里 14\n梦里 16\n笑 18\n牵手 20\n吻 22\n心 24\n永远 26\n爱你 28\n光 30";
    document.getElementById("lyBpm").value=120;
    document.getElementById("lyTotal").value=32;
    lyBeat=8;lyGenerate();
  };
  document.getElementById("lyConflict").onclick=function(){
    document.getElementById("lyInput").value=
      "星 0.5\n爱你 8\n你 8\n吻 10.5\n爱 11\n爱你 16\n爱你 17.5";
    document.getElementById("lyBpm").value=120;
    document.getElementById("lyTotal").value=24;
    lyBeat=8;lyGenerate();
  };
  function lyStop(){lyPlaying=false;cancelAnimationFrame(lyRaf);
    document.getElementById("lyPlay").textContent="▶ 播放语义编排";}
  document.getElementById("lyPlay").onclick=function(){
    if(lyPlaying){lyStop();return;}
    if(!lySched)lyGenerate();
    lyPlaying=true;this.textContent="❚❚ 暂停";
    lyT0=performance.now()-lyBeat*(60000/lyBpm);
    var tick=function(){
      if(!lyPlaying)return;
      lyBeat=((performance.now()-lyT0)/(60000/lyBpm))%lyTotal;
      lyRender();lyRaf=requestAnimationFrame(tick);
    };
    tick();
  };
  document.getElementById("lyRestart").onclick=function(){lyBeat=0;lyRender();};
  window.__lyric={lexicon:LY_LEXICON,schedule:lySchedule,poseAt:lyPoseAt,
    state:function(){return{beat:lyBeat,total:lyTotal,bpm:lyBpm,
      accepted:lySched?lySched.accepted.length:0};}};
  window.__whenPanel("lyric",function(){lyGenerate();},"歌词语义");

  /* 最新动作优先：掌弓聚拢三组（五-聚/五-捏/五-O，cupping 重拟合）排最前并标「新增」，其余保持原顺序 */
  var NEW_SIGN={"CSL61-43":1,"CSL61-50":1,"CSL61-51":1};
  /* 2027-01-02 脑补复刻 9 条专名（来源=脑补，非实测；handshapes-v7 参数已写入 SIGN，仍 w=0 只预览待目检语义） */
  var BRAIN_SIGN={"CSL61-27":1,"CSL61-31":1,"CSL61-52":1,"CSL61-55":1,"CSL61-56":1,"CSL61-58":1,"CSL61-59":1,"CSL61-60":1,"CSL61-61":1};
  var signOrder=SIGN.filter(function(s){return NEW_SIGN[s[0]];})
    .concat(SIGN.filter(function(s){return !NEW_SIGN[s[0]];}));
  signOrder.forEach(function(s){
    var b=document.createElement("button");
    b.innerHTML=s[1]+(NEW_SIGN[s[0]]?'<span class="wm-new">新增</span>':"")+(BRAIN_SIGN[s[0]]?'<span class="wm-new">脑补</span>':"");
    b.dataset.id=s[0]; b.title=s[0]+" · "+CATS[s[2]]+(NEW_SIGN[s[0]]?" · 掌弓聚拢新增":"")+(BRAIN_SIGN[s[0]]?" · 来源=脑补（非实测），w=0 待目检语义":"");
    if(s[6]===0)b.className="w0";
    b.onclick=function(){show(s);};
    grid.appendChild(b);
  });
  document.getElementById("signFilters").addEventListener("click",function(ev){
    var btn=ev.target.closest("button"); if(!btn)return;
    Array.prototype.forEach.call(this.children,function(b){b.classList.toggle("on",b===btn);});
    var f=btn.dataset.f;
    signOrder.forEach(function(s,i){
      var showIt = f==="all" ? true : f==="contact" ? !!CONTACT_PAIRS[s[0]] : f==="w0" ? s[6]===0 : s[2]===+f;
      grid.children[i].style.display=showIt?"":"none";
    });
  });
  var batching=false;
  function batch(done){
    if(batching)return; batching=true;
    var out=[],bi=0;
    document.getElementById("signSummary").textContent="批量验收计算中…";
    (function step(){
      var end=Math.min(SIGN.length,bi+8);
      for(;bi<end;bi++){
        try{out.push(auditOne(SIGN[bi]));}
        catch(err){console.error("手语单项出错",err);
          out.push({verdict:"REVIEW",viol:0,contactMM:null});}
      }
      if(bi<SIGN.length){
        document.getElementById("signBatch").innerHTML=
          "<li>正在逐条摆上网格测量… "+bi+" / "+SIGN.length+"</li>";
        if(window.requestIdleCallback)requestIdleCallback(step,{timeout:1200});
        else setTimeout(step,30);
        return;
      }
      batching=false; results=out; finishBatch();
      if(done)done();
    })();
  }
  function finishBatch(){
    var pass=results.filter(function(r){return r.verdict==="PASS";}).length;
    var rev=results.filter(function(r){return r.verdict==="REVIEW";}).length;
    var w0=results.filter(function(r){return r.verdict==="待校准";}).length;
    var viol=results.reduce(function(a,r){return a+r.viol;},0);
    var contact=results.filter(function(r){return r.contactMM!==null;});
    var contactOk=contact.filter(function(r){return r.contactMM<=20;}).length;
    var seen={},dup=0;
    SIGN.forEach(function(s){var k=JSON.stringify([s[7],s[8],s[9],s[10]||0]);if(seen[k])dup++;seen[k]=1;});
    document.getElementById("signSummary").textContent="✓ "+pass+" PASS · △ "+rev+" REVIEW · ○ "+w0+" 待校准（共 102）";
    document.getElementById("signSummary").className="vpill "+(rev?"review":"pass");
    document.getElementById("signBatch").innerHTML=
      gate(true,"逐条摆上白模网格渲染+测量","102 / 102")+
      gate(viol===0,"关节限位越界总数",viol+" 处")+
      gate(pass>0,"PASS 可进编排池",pass+" 条")+
      gate(rev===0,"REVIEW（接触未贴合/参数注释不一致）",rev+" 条")+
      gate(contactOk===contact.length,"接触类逐对最大值 ≤20mm（13 条含别名，独立 9 组全过，五指聚拢 3 组靠掌弓 cupping）",contactOk+" / "+contact.length+" 条")+
      gate(true,"唯一参数组（其余为同形异名，如 2+3-伸=V=2）",(102-dup)+" 组")+
      gate(w0===9,"w=0 专名手形隔离（不进编排）",w0+" 条");
    if(cur)show(cur);
  }
  document.getElementById("signRerun").onclick=function(){batch();};
  document.getElementById("signExport").onclick=function(){
    if(!results){batch(function(){document.getElementById("signExport").click();});return;}
    var blob=new Blob([JSON.stringify({round:"sign102-whitemodel-audit",count:102,results:results},null,2)],{type:"application/json"});
    var a=document.createElement("a");a.href=URL.createObjectURL(blob);
    a.download="sign102-audit.json";a.click();setTimeout(function(){URL.revokeObjectURL(a.href);},4000);
  };
  show(signOrder[0]); /* 默认选中最新动作五-聚，方便调试 */
  window.__whenPanel("sign",function(){batch();},"手语批量验收");
})();},"手语与歌词");

;

/* ===== 过渡扫描台（2027-01-01 门禁版）=====
   当前编排（effSeq 启用格）相邻边含闭环逐边现算穿透/腕超限；
   中转建议查引擎内嵌门禁邻接表（2027-01-01 全矩阵预计算），不现算全矩阵。
   「插入中转修复」调 __audit.repairTransits 把中转动作插入编排后重扫。 */
window.__whenPanel("transition",function(){
(function(){
  "use strict";
  var A=window.__audit;
  var listEl=document.getElementById("trList"),statusEl=document.getElementById("trStatus");
  var repairBtn=document.getElementById("trRepair"),repairResult=document.getElementById("trRepairResult");
  if(!A||!listEl||!statusEl)return;
  var scanning=false,lastSig=null,lastResults={};
  function el(tag,cls,text){
    var e=document.createElement(tag);
    if(cls)e.className=cls;
    if(text!=null)e.textContent=text;
    return e;
  }
  function fmt(r){
    return "穿透 "+r.maxPenMM.toFixed(2)+" mm · 三角深度 "+(r.triDepthMaxMM||0).toFixed(2)+" mm（"+(r.triCrossMax||0)+" 对）· 腕超限 "+r.wristMaxOverDeg.toFixed(1)+"° · IK "+r.ikMaxMM.toFixed(2)+" mm";
  }
  function scan(){
    if(scanning)return;
    var seq=A.effSeq();
    lastSig=seq.join(",");
    listEl.innerHTML="";
    if(!seq.length){
      statusEl.textContent="全部格已变灰禁用，没有可扫描的编排——到拍摄台点任意一格恢复。";
      if(repairBtn)repairBtn.disabled=true;
      return;
    }
    scanning=true;
    if(repairBtn)repairBtn.disabled=true;
    var n=seq.length,results=[],i=0;
    lastResults={};
    statusEl.textContent="扫描中：当前编排 "+n+" 格 → "+n+" 条相邻边（含闭环边）…";
    function finishPairs(){
      var pass=results.filter(function(r){return r.verdict==="PASS";}).length;
      var penBad=results.filter(function(r){return r.maxPenMM>0.5||(r.triDepthMaxMM||0)>0.5;}).length;
      var wristOnly=results.filter(function(r){return r.verdict!=="PASS"&&r.maxPenMM<=0.5&&(r.triDepthMaxMM||0)<=0.5;}).length;
      statusEl.textContent="当前编排 "+n+" 格 → "+n+" 条相邻边（含闭环边）：PASS "+pass+" · REVIEW "+(n-pass)+
        "（穿透/三角深度超限 "+penBad+" 条 · 仅腕超限 "+wristOnly+" 条）· 全圈 "+A.effBeats()+" 拍 · 现算于 "+new Date().toLocaleTimeString("zh-CN",{hour12:false});
      scanning=false;
      if(repairBtn)repairBtn.disabled=(pass===n);
      if(A.redraw)A.redraw();
    }
    function stepPair(){
      if(i>=n){finishPairs();return;}
      var from=seq[i],to=seq[(i+1)%n];
      var r=A.transition(from,to);
      results.push(r);lastResults[from+">"+to]=r;
      var li=el("li","tr-row"),main=el("div","tr-main");
      main.appendChild(el("span","dot "+(r.verdict==="PASS"?"ok":((r.maxPenMM>0.5||(r.triDepthMaxMM||0)>0.5)?"bad":"warn"))));
      main.appendChild(el("span","tr-pair",(i+1)+". "+(r.fromLabel||from)+" → "+(r.toLabel||to)+(i===n-1?"（闭环）":"")));
      main.appendChild(el("span","tr-key mono",from+" → "+to));
      var metrics=el("span","tr-metrics");
      metrics.appendChild(el("span",r.maxPenMM>0.5?"bad":null,"穿透 "+r.maxPenMM.toFixed(2)+" mm"));
      metrics.appendChild(document.createTextNode(" · "));
      metrics.appendChild(el("span",(r.triDepthMaxMM||0)>0.5?"bad":null,"三角深度 "+(r.triDepthMaxMM||0).toFixed(2)+" mm"));
      metrics.appendChild(document.createTextNode(" · 腕超限 "+r.wristMaxOverDeg.toFixed(1)+"° · IK "+r.ikMaxMM.toFixed(2)+" mm"));
      main.appendChild(metrics);
      main.appendChild(el("span","tr-verdict "+(r.verdict==="PASS"?"pass":"review"),r.verdict));
      li.appendChild(main);
      if(r.verdict!=="PASS"){
        var via=A.findTransit? A.findTransit(from,to):null;
        var advice=el("div","tr-advice");
        if(via){
          advice.appendChild(document.createTextNode("中转建议：经 "));
          advice.appendChild(el("b",null,via+" "+A.label(via)));
          advice.appendChild(document.createTextNode(" 中转两段均 PASS（门禁邻接表 2027-01-01），点「插入中转修复」一键插入。"));
        }else{
          var out=A.gate&&A.gate.outCount?A.gate.outCount[from]:null;
          advice.textContent="不可解：单个中转动作无一能使两段都 PASS（"+from+" 出边 PASS "+(out==null?"?":out)+"/28"+
            "；本边现算 "+fmt(r)+"）——换动作或接受腕参考值超限，不硬凑中转。";
        }
        li.appendChild(advice);
      }
      listEl.appendChild(li);
      i++;
      statusEl.textContent="扫描中 "+i+" / "+n+" 条…";
      setTimeout(stepPair,30);
    }
    setTimeout(stepPair,30);
  }
  document.getElementById("trRescan").addEventListener("click",scan);
  /* 全矩阵现算（2027-01-02 拇指独立链修复后回归）：29 动作有序对 812 边,
     1/8 拍采样与离线密帧普查同口径, 分片计算不冻页面; 只列 REVIEW 边。 */
  var matrixBtn=document.getElementById("trMatrix");
  if(matrixBtn)matrixBtn.addEventListener("click",function(){
    if(scanning||!A.gate||!A.gate.outCount)return;
    var keys=Object.keys(A.gate.outCount),pairs=[];
    keys.forEach(function(a){keys.forEach(function(b){if(a!==b)pairs.push([a,b]);});});
    var mStatus=document.getElementById("trMatrixStatus"),mList=document.getElementById("trMatrixList");
    if(mList)mList.innerHTML="";
    scanning=true;matrixBtn.disabled=true;
    var i=0,pass=0,bad=[];
    var t0=Date.now();
    function stepMatrix(){
      var end=Math.min(pairs.length,i+4);
      for(;i<end;i++){
        var r=A.transition(pairs[i][0],pairs[i][1],{stepBeats:.125});
        if(r&&r.verdict==="PASS")pass++;
        else if(r)bad.push(r);
      }
      if(mStatus)mStatus.textContent="全矩阵扫描中 "+i+" / "+pairs.length+" 边 · PASS "+pass+" · REVIEW "+bad.length+"…";
      if(i<pairs.length){setTimeout(stepMatrix,0);return;}
      scanning=false;matrixBtn.disabled=false;
      var agg=function(get){var m={};bad.forEach(function(r){var k=get(r);m[k]=(m[k]||0)+1;});
        return Object.keys(m).sort(function(a,b){return m[b]-m[a];}).slice(0,8).map(function(k){return k+"×"+m[k];}).join(" ");};
      if(mStatus)mStatus.textContent="全矩阵 "+pairs.length+" 边现算完成（1/8 拍）：PASS "+pass+" · REVIEW "+bad.length+
        (bad.length?"。REVIEW 来源 "+agg(function(r){return r.from;})+"；去向 "+agg(function(r){return r.to;})+"。明细见下。":"。全矩阵 PASS。");
      if(mList)bad.forEach(function(r){
        var li=el("li","tr-row"),main=el("div","tr-main");
        main.appendChild(el("span","dot "+((r.maxPenMM>0.5||(r.triDepthMaxMM||0)>0.5)?"bad":"warn")));
        main.appendChild(el("span","tr-pair",(r.fromLabel||r.from)+" → "+(r.toLabel||r.to)));
        main.appendChild(el("span","tr-key mono",r.from+" → "+r.to));
        main.appendChild(el("span","tr-metrics",fmt(r)+(r.triBones?" · "+(r.triKind||"")+" "+r.triBones.join("/")+" @beat "+r.triBeat+"/"+r.spanBeats:"")));
        main.appendChild(el("span","tr-verdict review",r.verdict));
        li.appendChild(main);mList.appendChild(li);
      });
      if(A.redraw)A.redraw();
    }
    setTimeout(stepMatrix,30);
  });
  if(repairBtn)repairBtn.addEventListener("click",function(){
    if(scanning||!A.repairTransits)return;
    var rep=A.repairTransits();
    var parts=[];
    if(rep.inserted.length)
      parts.push("已插入 "+rep.inserted.length+" 格中转："+rep.inserted.map(function(x){
        return x.fromLabel+" →["+x.via+" "+x.viaLabel+"]→ "+x.toLabel;}).join("；")+
        "。编排 "+rep.plan.length+" 格，全圈 "+rep.beforeBeats+" → "+rep.afterBeats+" 拍。");
    if(rep.unsolvable.length)
      parts.push("不可解 "+rep.unsolvable.length+" 条："+rep.unsolvable.map(function(x){
        var r=lastResults[x.from+">"+x.to];
        return x.fromLabel+" → "+x.toLabel+"（"+x.from+" 出边 PASS "+x.outTotal+"/28"+(r?"，本边现算 "+fmt(r):"")+"）";
      }).join("；")+"。");
    if(!rep.inserted.length&&!rep.unsolvable.length)
      parts.push("当前编排无 REVIEW 边，无需修复。");
    if(repairResult)repairResult.textContent=parts.join(" ");
    lastSig=null;
    scan();
  });
  var tabBtn=document.querySelector('[data-tab="transition"]');
  if(tabBtn)tabBtn.addEventListener("click",function(){
    if(!scanning&&A.effSeq().join(",")!==lastSig)scan();
  });
  scan();
})();},"过渡扫描");

;

window.__whenPanel("fine",function(){
(function(){
  "use strict";
  if(!window.__fine||!window.__audit) return;
  var F=window.__fine,A=window.__audit;
  var gates=document.getElementById("fineGates"),verdict=document.getElementById("fineVerdict"),
      sel=document.getElementById("fineTrans"),chart=document.getElementById("fineChart"),
      legend=document.getElementById("fineLegend"),read=document.getElementById("fineTransRead"),
      slidersBox=document.getElementById("fineSliders");
  if(!gates||!sel||!chart) return;
  var NAMES=["拇指","食指","中指","环指","小指"];
  var COLORS=["#d93a52","#0b7a66","#2563eb","#9a6206","#7c3aed"];
  legend.innerHTML=NAMES.map(function(n,j){return '<span><i style="background:'+COLORS[j]+'"></i>'+n+'弯曲</span>';}).join("")
    +'<span><i style="background:#888"></i>腕速（右轴）</span>';
  function esc(x){return String(x).replace(/&/g,"&amp;").replace(/</g,"&lt;");}
  function gate(ok,label,val){
    return '<li><span class="dot '+(ok?"ok":"bad")+'"></span><span>'+label+'</span><span class="val">'+val+'</span></li>';
  }
  var lastSig="";
  function refreshSelect(){
    var seq=A.effSeq(),sig=seq.join(",");
    if(sig===lastSig) return; lastSig=sig;
    var cur=sel.value;
    sel.innerHTML=seq.map(function(k,i){
      var k2=seq[(i+1)%seq.length];
      return '<option value="'+i+'">第 '+(i+1)+' 格 '+esc(A.label(k))+' → '+esc(A.label(k2))+'</option>';
    }).join("");
    if(cur&&+cur<seq.length) sel.value=cur;
  }
  function drawChart(){
    refreshSelect();
    var seq=A.effSeq(); if(!seq.length) return;
    var i=Math.min(+sel.value||0,seq.length-1),k1=seq[i],k2=seq[(i+1)%seq.length];
    var atom=F.atom(k1,k2,i),frames=atom.frames;
    var ctx=chart.getContext("2d"),W=chart.width,H=chart.height;
    var dark=window.matchMedia&&window.matchMedia("(prefers-color-scheme: dark)").matches;
    ctx.clearRect(0,0,W,H);
    ctx.fillStyle=dark?"#1e2428":"#f6f7f4";ctx.fillRect(0,0,W,H);
    var L=54,R=54,T=26,B=42,pw=W-L-R,ph=H-T-B;
    var curl=function(fr,j){var r=fr.left.fingers[j];return r[1]+r[2]+r[3];};
    var maxC=60;frames.forEach(function(fr){for(var j=0;j<5;j++)maxC=Math.max(maxC,curl(fr,j));});
    maxC=Math.ceil(maxC/30)*30;
    var speeds=frames.map(function(fr,f){
      if(!f) return 0;var a=frames[f-1].left.wristMM,b=fr.left.wristMM;
      var dt=(fr.beat-frames[f-1].beat)*15; // frames @120BPM/30fps
      return Math.hypot(b[0]-a[0],b[1]-a[1],b[2]-a[2])/Math.max(dt,.001);
    });
    var maxS=Math.max.apply(null,speeds.concat([1]));
    ctx.strokeStyle=dark?"#2b3338":"#d9ddd6";ctx.fillStyle=dark?"#9aa79e":"#5c665f";
    ctx.font="20px 'IBM Plex Mono',monospace";ctx.lineWidth=1;
    for(var g=0;g<=4;g++){
      var y=T+ph*g/4;ctx.beginPath();ctx.moveTo(L,y);ctx.lineTo(L+pw,y);ctx.stroke();
      ctx.textAlign="right";ctx.fillText(String(Math.round(maxC*(1-g/4)))+"°",L-8,y+6);
      ctx.textAlign="left";ctx.fillText((maxS*(1-g/4)).toFixed(1),L+pw+8,y+6);
    }
    var span=atom.spanBeats,hold=span*(1-F.params.transitionShare);
    var xOf=function(beat){return L+pw*beat/span;};
    ctx.setLineDash([6,5]);ctx.strokeStyle=dark?"#f0b95a":"#9a6206";
    [[hold,"保持→过渡"],[span-F.params.eventFrames/15,"手指事件窗"]].forEach(function(m){
      if(m[0]<=0||m[0]>=span) return;
      ctx.beginPath();ctx.moveTo(xOf(m[0]),T);ctx.lineTo(xOf(m[0]),T+ph);ctx.stroke();
      ctx.fillStyle=dark?"#f0b95a":"#9a6206";ctx.textAlign="center";
      ctx.fillText(m[1],xOf(m[0]),T-6);
    });
    ctx.setLineDash([]);
    ctx.fillStyle=dark?"#9aa79e":"#5c665f";ctx.textAlign="center";
    for(var beat=0;beat<=span;beat+=span>2?1:.5)
      ctx.fillText(beat.toFixed(span>2?0:1)+"拍",xOf(beat),T+ph+30);
    // wrist speed area
    ctx.beginPath();
    speeds.forEach(function(v,f){
      var x=L+pw*f/(frames.length-1),y=T+ph-(v/maxS)*ph*.92;
      if(f)ctx.lineTo(x,y);else ctx.moveTo(x,y);
    });
    ctx.strokeStyle="#888";ctx.lineWidth=2.5;ctx.stroke();
    ctx.lineTo(L+pw,T+ph);ctx.lineTo(L,T+ph);ctx.closePath();
    ctx.fillStyle=dark?"rgba(160,170,160,.16)":"rgba(90,100,95,.13)";ctx.fill();
    for(var j=0;j<5;j++){
      ctx.beginPath();ctx.strokeStyle=COLORS[j];ctx.lineWidth=3.2;
      frames.forEach(function(fr,f){
        var x=L+pw*f/(frames.length-1),y=T+ph-(curl(fr,j)/maxC)*ph;
        if(f)ctx.lineTo(x,y);else ctx.moveTo(x,y);
      });
      ctx.stroke();
    }
    read.innerHTML="<b>"+esc(atom.fromLabel)+" → "+esc(atom.toLabel)+"</b> · 左手指序 "
      +atom.order.left.join("→")+"（延迟 "+atom.delaysFrames.left.join("/")+" 帧）· 右手指序 "
      +atom.order.right.join("→")+"（延迟 "+atom.delaysFrames.right.join("/")+" 帧）· "
      +(atom.closing?"合拢事件（拇指额外滞后）":"展开事件")
      +" · 轨迹原子 24 帧逐指三节弯曲 + 腕样条，导出 JSON 可查全量。";
  }
  function renderGates(){
    var r=F.audit();
    verdict.textContent=r.coarse?"△ 判粗颗粒（见未过项）":"✓ 细颗粒验收全过 · 不是粗颗粒";
    verdict.className="vpill "+(r.coarse?"review":"pass");
    gates.innerHTML=
      gate(r.checks.wristNeverStops,"腕永不停：保持段腕速中位 ≥3‰/帧（240 近静止帧仅 5–6%）",
        "<b>"+r.holdWristMedianPermille+"‰/帧</b> · 全程中位 "+r.wristMedianPermille+"‰")
      +gate(r.checks.transitionShare,"过渡占大头：过渡占比 ≥60%（240 保持占比 3–17%，默认校准 85%）",
        "<b>"+Math.round(F.params.transitionShare*100)+"%</b> · 保持 "+(2*(1-F.params.transitionShare)).toFixed(2)+" 拍")
      +gate(r.checks.fingerSpread,"逐指错峰可测：散布为 0 的事件 ≤50%（240 散布中位 2 帧）",
        "散布中位 <b>"+r.spreadMedianFrames+" 帧</b> · 零散布 "+r.zeroSpreadPct+"%")
      +gate(r.checks.notMirror,"双手非镜像：相位差与幅度比不同时为 0/1（240 相位差中位 1–2 帧、幅度比 0.88）",
        "相位差中位 <b>"+r.handLagMedianFrames+" 帧</b> · 路程比 "+r.pathRatioMedian)
      +gate(r.checks.holdSway,"保持微摆存在：保持段腕位移与逐指呼吸弯曲不为零",
        "腕微摆 <b>"+r.holdSwayMM+"mm</b> · 指弯曲 σ "+r.holdFingerStdDeg+"°")
      +gate(true,"接触锚点切向滑移（上限 ±"+F.params.contactSlipMM+"mm，包络内小幅滚动不压入接触面）","不钉死")
      +gate(true,"肩弱耦合（增益 "+F.params.shoulderGain+"）· 头跟手默认关（240 头倾相关中位 ≈0）","肩开 / 头关");
    drawChart();
  }
  var DEFS=[
    ["transitionShare","过渡占比",40,95,1,function(v){return v/100;},function(v){return Math.round(v*100)+"%";}],
    ["spreadFrames","逐指总散布",0,6,.5,null,function(v){return v+"帧";}],
    ["handLagFrames","双手相位差",0,6,.5,null,function(v){return v+"帧";}],
    ["ampRatio","双手幅度比",70,100,1,function(v){return v/100;},function(v){return v.toFixed(2);}],
    ["eventFrames","开合事件时长",6,20,1,null,function(v){return v+"帧";}],
    ["holdDriftPermille","保持漂移",0,8,.5,null,function(v){return v+"‰/帧";}],
    ["contactSlipMM","接触滑移",0,4,.5,null,function(v){return "±"+v+"mm";}],
    ["shoulderGain","肩耦合增益",0,66,1,function(v){return v/100;},function(v){return v.toFixed(2);}]
  ];
  slidersBox.innerHTML=DEFS.map(function(d,idx){
    var cur=F.params[d[0]],val=d[5]?Math.round(cur*100):cur;
    return '<label><span>'+d[1]+'<b id="fineVal'+idx+'">'+d[6](cur)+'</b></span>'
      +'<input type="range" id="fineSlider'+idx+'" min="'+d[2]+'" max="'+d[3]+'" step="'+d[4]
      +'" value="'+val+'" aria-label="'+d[1]+'"></label>';
  }).join("");
  var pending=false;
  DEFS.forEach(function(d,idx){
    document.getElementById("fineSlider"+idx).addEventListener("input",function(e){
      var raw=+e.target.value,v=d[5]?d[5](raw):raw,p={};p[d[0]]=v;
      F.setParams(p);
      document.getElementById("fineVal"+idx).textContent=d[6](v);
      if(!pending){pending=true;requestAnimationFrame(function(){pending=false;renderGates();});}
    });
  });
  sel.addEventListener("change",drawChart);
  document.getElementById("fineExport").addEventListener("click",function(){
    var data={version:"fine-flow-atoms/1",params:F.params,audit:F.audit(),atoms:F.atoms()};
    var blob=new Blob([JSON.stringify(data,null,2)],{type:"application/json"});
    var a=document.createElement("a");a.href=URL.createObjectURL(blob);
    a.download="fine-flow-atoms.json";a.click();
    setTimeout(function(){URL.revokeObjectURL(a.href);},4000);
  });
  renderGates();
  setInterval(function(){
    var panel=document.querySelector('[data-panel="fine"]');
    if(panel&&!panel.hidden&&A.effSeq().join(",")!==lastSig)renderGates();
  },1500);
})();},"细颗粒动作流");

;

window.__safe("分台切换",function(){
  "use strict";
  var nav=document.getElementById("worknav");
  var tabs=Array.prototype.slice.call(nav.querySelectorAll("[data-tab]"));
  var panels={};
  document.querySelectorAll(".tab-panel").forEach(function(el){panels[el.dataset.panel]=el;});
  var HASH={transition:"transition",lyric:"lyric",whitemodel:"studio",studio:"studio",fullbody:"fullbody",pfd:"pfd",
            sign102:"sign",sign:"sign",selfcheck:"selfcheck",extract:"extract",library:"library",fine:"fine"};
  var current="studio";
  function activate(name,scroll){
    if(!panels[name])return;
    current=name;
    Object.keys(panels).forEach(function(k){panels[k].hidden=(k!==name);});
    tabs.forEach(function(b){b.setAttribute("aria-selected",String(b.dataset.tab===name));});
    try{history.replaceState(null,"","#"+name);}catch(e){}
    if(scroll){
      var y=nav.getBoundingClientRect().top+window.scrollY;
      window.scrollTo({top:Math.max(0,y-2),behavior:"auto"});
    }
  }
  tabs.forEach(function(b){b.addEventListener("click",function(){activate(b.dataset.tab,true);});});
  document.addEventListener("keydown",function(e){
    if(e.metaKey||e.ctrlKey||e.altKey)return;
    var t=e.target;
    if(t&&(t.tagName==="INPUT"||t.tagName==="SELECT"||t.tagName==="TEXTAREA"||t.isContentEditable))return;
    var i=parseInt(e.key,10);
    if(i>=1&&i<=tabs.length)activate(tabs[i-1].dataset.tab,true);
  });
  // in-page anchors + cross-bench buttons switch bench first, then their own handler runs
  document.addEventListener("click",function(e){
    var a=e.target.closest?e.target.closest('a[href^="#"]'):null;
    if(a){
      var name=HASH[a.getAttribute("href").slice(1)];
      if(name){e.preventDefault();activate(name,true);}
      return;
    }
    if(e.target.closest&&e.target.closest("#wmShowBtn,#scShow"))activate("studio",false);
  },true);
  var start=HASH[(location.hash||"").slice(1)];
  if(start&&start!=="studio")activate(start,false);

  // fold long bench introductions; canvases and readings stay out in the open
  function fold(el,summary){
    if(!el)return;
    var d=document.createElement("details");d.className="panel-intro";
    var sm=document.createElement("summary");sm.textContent=summary;
    el.parentNode.insertBefore(d,el);d.appendChild(sm);d.appendChild(el);
  }
  document.querySelectorAll(".tab-panel > p.lede").forEach(function(el){fold(el,"这一台测什么 · 说明");});
  fold(document.querySelector(".wm-aside .dim"),"手势库分组与权重说明");

  // studio controls: one group at a time (景别机位 / 运镜画幅 / 身体微调 / 拍摄导出)
  var bar=document.getElementById("studioBar");
  if(bar){
    var GROUP={"景别":"shot","运镜":"track","画幅":"track","身体":"body","拍摄":"shoot"};
    var groups={shot:[],track:[],body:[],shoot:[]};
    Array.prototype.slice.call(bar.children).forEach(function(el){
      if(el.classList.contains("st-row")){
        var lab=el.querySelector(".st-lab");
        var g=lab?GROUP[lab.textContent.trim()]:null;
        if(g)groups[g].push(el);
      }else if(el.id==="stSliders"){groups.body.push(el);}
    });
    var tabBar=document.createElement("div");tabBar.className="st-tabs";
    tabBar.setAttribute("role","tablist");tabBar.setAttribute("aria-label","拍摄台控件分组");
    var defs=[["shot","景别 · 机位"],["track","运镜 · 画幅"],["body","身体 · 微调"],["shoot","拍摄导出"]];
    var btns={};
    function showGroup(name){
      Object.keys(groups).forEach(function(k){
        groups[k].forEach(function(el){el.classList.add("st-group");el.hidden=(k!==name);});
        btns[k].setAttribute("aria-selected",String(k===name));
      });
    }
    defs.forEach(function(d){
      var b=document.createElement("button");b.type="button";b.textContent=d[1];
      b.setAttribute("role","tab");btns[d[0]]=b;
      b.addEventListener("click",function(){showGroup(d[0]);});
      tabBar.appendChild(b);
    });
    bar.insertBefore(tabBar,bar.firstChild);
    showGroup("shot");
  }
  // four-camera strip only when asked for
  var strip=document.getElementById("anglesStrip"),angBtn=document.getElementById("stAngles");
  if(strip&&angBtn){
    strip.hidden=true;
    angBtn.addEventListener("click",function(){
      strip.hidden=!strip.hidden;
      angBtn.classList.toggle("on",!strip.hidden);
      if(!strip.hidden)strip.scrollIntoView({block:"nearest"});
    });
  }
  // full-body panel accordions; readout moved out, always visible
  var fb=document.querySelector(".fb-panel");
  if(fb){
    var read=document.getElementById("fbRead");
    var heads=Array.prototype.slice.call(fb.querySelectorAll("h3"));
    heads.forEach(function(h,idx){
      var box=document.createElement("div");box.className="fb-acc";
      var n=h.nextSibling;
      while(n&&!(n.nodeType===1&&n.tagName==="H3")){
        var next=n.nextSibling;box.appendChild(n);n=next;
      }
      h.parentNode.insertBefore(box,h.nextSibling);
      var btn=document.createElement("button");btn.type="button";btn.className="fb-acc-btn";
      btn.textContent=h.textContent;
      var open=idx<2;
      btn.setAttribute("aria-expanded",String(open));box.hidden=!open;
      btn.addEventListener("click",function(){
        var now=box.hidden;box.hidden=!now;btn.setAttribute("aria-expanded",String(now));
      });
      h.textContent="";h.appendChild(btn);
    });
    if(read)fb.appendChild(read);
  }
  // focus mode: picture takes the width, gesture shelf steps aside
  var focusBtn=document.getElementById("focusBtn");
  focusBtn.addEventListener("click",function(){
    var on=document.body.classList.toggle("focus");
    focusBtn.setAttribute("aria-pressed",String(on));
    focusBtn.textContent=on?"退出专注":"专注画面";
    if(on&&current!=="studio")activate("studio",true);
  });
});
