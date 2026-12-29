// 软体：加载时按固定步长整段预烘焙 -> 任意顺序/分段渲染结果一致。区域是资产配置，不写死在着色器里。
// zone = {name, bone, center:[x,y,z](绑定姿态,米), freq, zeta, gain, max}
export function bakeSoft(zones, frames, fps, apexAt, pushersAt = () => [], preroll = 30) {
  const sub = 8, h = 1 / (fps * sub);
  return zones.map(z => {
    const k = (2*Math.PI*z.freq)**2, c = 2*z.zeta*Math.sqrt(k), out = [];
    let x = apexAt(z, 0).slice(), v = [0,0,0];          // x = 软体质点的世界位置
    for (let f = -preroll; f < frames; f++) {
      const a0 = apexAt(z, Math.max(f - 1, 0)), a1 = apexAt(z, Math.max(f, 0));
      for (let s = 1; s <= sub; s++) {
        const a = a0.map((u, i) => u + (a1[i] - u) * s / sub);
        const av = a1.map((u, i) => (u - a0[i]) * fps);
        for (let i = 0; i < 3; i++) {                     // 半隐式欧拉
          v[i] += (-k*(x[i]-a[i]) - c*(v[i]-av[i]) - (i === 1 ? 9.81*z.gain : 0)) * h;
          x[i] += v[i] * h;
        }
      }
      if (f < 0) continue;
      const sag = [0, -9.81*z.gain/k, 0];                 // 静止下垂已含在模型里，扣掉
      let d = x.map((u, i) => u - a1[i] - sag[i]);
      for (const p of pushersAt(Math.max(f, 0))) {        // 手压入时让位 p={pos,r}
        const r = a1.map((u, i) => u + d[i] - p.pos[i]), len = Math.hypot(...r);
        if (len < p.r && len > 1e-6) d = d.map((u, i) => u + r[i]/len * (p.r - len));
      }
      const m = Math.hypot(...d);
      if (m > 1e-9) d = d.map(u => u * z.max * Math.tanh(m / z.max) / m);   // 软限幅，不撞硬墙
      out.push(d);
    }
    return out;                                           // out[frame] = 世界系位移
  });
}
// tripo.html 用法：先逐帧摆姿势记录各 zone 顶点世界位置 -> bakeSoft -> renderFrame(t) 里：
//   const q = restQuat[bone].clone().multiply(nowQuat[bone].clone().invert());   // 世界->绑定系
//   uniform.value.fromArray(baked[z][Math.round(t*fps)]).applyQuaternion(q);
