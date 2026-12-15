/* MIRAI bg v1 — WebGL fluid nebula (base #02040A / navy #071433 / royal #1746C7 / electric #3B82F6 / ice #7DD3FC)
   Дешёвый: полразрешения, DPR≤1.5, пауза при hidden. Нет WebGL → остаётся CSS-fallback слой. */
(function () {
  var cv = document.getElementById('bgfx');
  if (!cv) return;
  var gl = null;
  try { gl = cv.getContext('webgl', { antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'low-power' }); } catch (e) {}
  if (!gl) { cv.style.display = 'none'; return; } // fallback-слой остаётся виден

  var VS = 'attribute vec2 p; void main(){ gl_Position = vec4(p,0.,1.); }';
  var FS = [
    'precision mediump float;',
    'uniform vec2 R; uniform float T;',
    'float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }',
    'float noise(vec2 p){ vec2 i=floor(p), f=fract(p); vec2 u=f*f*(3.-2.*f);',
    ' return mix(mix(hash(i),hash(i+vec2(1.,0.)),u.x), mix(hash(i+vec2(0.,1.)),hash(i+vec2(1.,1.)),u.x), u.y); }',
    'float fbm(vec2 p){ float v=0., a=.5; for(int i=0;i<4;i++){ v+=a*noise(p); p=p*2.03+vec2(17.3,9.1); a*=.55; } return v; }',
    'void main(){',
    '  vec2 uv = gl_FragCoord.xy / R.xy;',
    '  vec2 q = uv; q.x *= R.x/R.y;',
    '  float t = T*0.045;',
    '  float f1 = fbm(q*2.1 + vec2(t*0.7, -t*0.5));',
    '  float f2 = fbm(q*3.4 + vec2(-t*0.55, t*0.62) + f1*1.1);',
    '  vec3 base  = vec3(0.008, 0.016, 0.039);',           // #02040A
    '  vec3 navy  = vec3(0.027, 0.078, 0.200);',           // #071433
    '  vec3 royal = vec3(0.090, 0.275, 0.780);',           // #1746C7
    '  vec3 elec  = vec3(0.231, 0.510, 0.965);',           // #3B82F6
    '  vec3 ice   = vec3(0.490, 0.827, 0.988);',           // #7DD3FC
    '  vec3 col = base;',
    '  col = mix(col, navy, smoothstep(0.15, 0.85, f1)*0.85);',
    '  float blob = smoothstep(0.52, 0.86, f1*0.65 + f2*0.45);',
    '  col = mix(col, royal, blob*0.55);',
    '  float spark = smoothstep(0.72, 0.95, f2)* smoothstep(0.4,0.75,f1);',
    '  col = mix(col, elec, spark*0.5);',
    '  float iceHi = smoothstep(0.86, 1.0, f2*f1*2.6);',
    '  col = mix(col, ice, iceHi*0.22);',
    '  vec2 c = uv - vec2(0.5, 0.42);',
    '  float vig = 1.0 - dot(c, c)*1.35;',
    '  col *= clamp(vig, 0.25, 1.0);',
    '  float g = hash(gl_FragCoord.xy + fract(T)*7.7);',
    '  col += (g - 0.5) * 0.012;',
    '  gl_FragColor = vec4(col, 1.0);',
    '}'
  ].join('\n');

  function sh(type, src) { var s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; }
  var prog = gl.createProgram();
  gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS));
  gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { cv.style.display = 'none'; return; }
  gl.useProgram(prog);
  var buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1, 3,-1, -1,3]), gl.STATIC_DRAW);
  var loc = gl.getAttribLocation(prog, 'p');
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  var uR = gl.getUniformLocation(prog, 'R');
  var uT = gl.getUniformLocation(prog, 'T');

  var scale = 0.5, dpr = Math.min(window.devicePixelRatio || 1, 1.5);
  var W = 0, H = 0, raf = 0, running = false, acc = 0, prev = 0;
  function resize() {
    W = Math.max(1, Math.floor(innerWidth * scale * dpr));
    H = Math.max(1, Math.floor(innerHeight * scale * dpr));
    cv.width = W; cv.height = H;
    gl.viewport(0, 0, W, H);
    gl.uniform2f(uR, W, H);
  }
  function frame(now) {
    if (!running) return;
    if (prev) acc += (now - prev) / 1000;
    prev = now;
    gl.uniform1f(uT, acc);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    raf = requestAnimationFrame(frame);
  }
  function start() { if (running || document.hidden) return; running = true; prev = 0; raf = requestAnimationFrame(frame); }
  function stop() { running = false; cancelAnimationFrame(raf); }
  addEventListener('resize', resize);
  document.addEventListener('visibilitychange', function () { document.hidden ? stop() : start(); });
  resize(); start();
})();
