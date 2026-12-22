(function () {
  const PAD = 24;
  const TAU = Math.PI * 2;

  const VERTEX = `#version 300 es
in vec2 aPosition;
void main() {
  gl_Position = vec4(aPosition, 0.0, 1.0);
}`;

  const FRAGMENT = `#version 300 es
precision highp float;
uniform vec2 uCenter;
uniform vec2 uHalf;
uniform float uRadius;
uniform float uPx;
uniform float uSpot;
uniform vec2 uEntry;
uniform vec3 uLineColor;
uniform vec3 uBaseColor;
uniform float uIntensity;
uniform vec2 uWindow;
uniform float uThickness;
uniform float uGlow;
out vec4 outColor;

float roundedBox(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}

float loopPosition(vec2 p, vec2 b, float r) {
  vec2 inner = b - r;
  float arc = 1.5707963 * r;
  float quarter = inner.x + inner.y + arc;
  vec2 a = abs(p);
  vec2 q = a - inner;
  float s = q.x > 0.0 && q.y > 0.0
    ? inner.y + atan(q.y, q.x) * r
    : (q.x > q.y ? min(a.y, inner.y) : inner.y + arc + inner.x - min(a.x, inner.x));
  if (p.x < 0.0) s = p.y >= 0.0 ? 2.0 * quarter - s : 2.0 * quarter + s;
  else if (p.y < 0.0) s = 4.0 * quarter - s;
  return s / max(4.0 * quarter, 0.0001);
}

float lobe(float position, float center) {
  float gap = abs(fract(position - center + 0.5) - 0.5);
  return 1.0 - smoothstep(uWindow.x, uWindow.x + uWindow.y, gap);
}

void main() {
  vec2 p = gl_FragCoord.xy - uCenter;
  float d = roundedBox(p, uHalf, uRadius);
  float position = loopPosition(p, uHalf, uRadius);
  float key = lobe(position, uSpot);
  float back = lobe(position, uSpot + 0.5);
  float streak = key + back * 0.45;
  float width = max(uThickness * uPx * mix(1.0, max(key, back), 0.6), 0.35);
  float band = smoothstep(-width - 0.6, -width + 0.6, d) * (1.0 - smoothstep(-0.6, 0.6, d));
  float hair = smoothstep(-uPx - 0.6, -uPx + 0.6, d) * (1.0 - smoothstep(-0.6, 0.6, d));
  float inside = 1.0 - smoothstep(-0.6, 0.6, d);
  vec2 pool = (p - uEntry) / (uHalf.y * vec2(1.6, 1.1));
  float glow = streak * 0.2 * exp(-abs(d + width * 0.5) / (5.0 * uPx)) + inside * 0.08 * exp(-dot(pool, pool));
  float light = clamp((band * streak + glow * uGlow) * uIntensity, 0.0, 1.0);
  vec4 base = vec4(uBaseColor, 1.0) * hair * 0.6;
  outColor = vec4(uLineColor, 1.0) * light + base * (1.0 - light);
}`;

  const UNIFORMS = [
    'uCenter',
    'uHalf',
    'uRadius',
    'uPx',
    'uSpot',
    'uEntry',
    'uLineColor',
    'uBaseColor',
    'uIntensity',
    'uWindow',
    'uThickness',
    'uGlow'
  ];

  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
  const wrap = value => value - Math.floor(value);

  const loopPosition = (x, y, halfX, halfY, r) => {
    const innerX = halfX - r;
    const innerY = halfY - r;
    const arc = (Math.PI / 2) * r;
    const quarter = innerX + innerY + arc;
    const ax = Math.abs(x);
    const ay = Math.abs(y);
    const qx = ax - innerX;
    const qy = ay - innerY;
    let s;
    if (qx > 0 && qy > 0) s = innerY + Math.atan2(qy, qx) * r;
    else if (qx > qy) s = Math.min(ay, innerY);
    else s = innerY + arc + innerX - Math.min(ax, innerX);
    if (x < 0) s = y >= 0 ? 2 * quarter - s : 2 * quarter + s;
    else if (y < 0) s = 4 * quarter - s;
    return wrap(s / Math.max(4 * quarter, 0.0001));
  };

  const rimPoint = (position, halfX, halfY, r) => {
    const innerX = halfX - r;
    const innerY = halfY - r;
    const arc = (Math.PI / 2) * r;
    const quarter = innerX + innerY + arc;
    let s = wrap(position) * 4 * quarter;
    let signX = 1;
    let signY = 1;
    if (s > 3 * quarter) {
      s = 4 * quarter - s;
      signY = -1;
    } else if (s > 2 * quarter) {
      s -= 2 * quarter;
      signX = -1;
      signY = -1;
    } else if (s > quarter) {
      s = 2 * quarter - s;
      signX = -1;
    }
    let x = innerX - (s - innerY - arc);
    let y = halfY;
    if (s <= innerY) {
      x = halfX;
      y = s;
    } else if (s <= innerY + arc) {
      const angle = (s - innerY) / Math.max(r, 0.0001);
      x = innerX + Math.cos(angle) * r;
      y = innerY + Math.sin(angle) * r;
    }
    return [x * signX, y * signY];
  };

  const compile = (gl, type, source) => {
    const shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return shader;
    gl.deleteShader(shader);
    return null;
  };

  const link = gl => {
    const vertex = compile(gl, gl.VERTEX_SHADER, VERTEX);
    const fragment = compile(gl, gl.FRAGMENT_SHADER, FRAGMENT);
    const program = gl.createProgram();
    if (!vertex || !fragment || !program) return null;
    gl.attachShader(program, vertex);
    gl.attachShader(program, fragment);
    gl.bindAttribLocation(program, 0, 'aPosition');
    gl.linkProgram(program);
    gl.deleteShader(vertex);
    gl.deleteShader(fragment);
    if (gl.getProgramParameter(program, gl.LINK_STATUS)) return program;
    gl.deleteProgram(program);
    return null;
  };

  const sharedState = {
    initialized: false,
    canvas: null,
    gl: null,
    program: null,
    uniforms: null,
    buffer: null,
    vao: null,
    lost: false,
    listeners: new Set()
  };

  const setupSharedResources = () => {
    const gl = sharedState.gl;
    if (!gl) return false;
    const program = link(gl);
    if (!program) return false;
    const uniforms = {};
    for (const name of UNIFORMS) uniforms[name] = gl.getUniformLocation(program, name);
    const buffer = gl.createBuffer();
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
    sharedState.program = program;
    sharedState.uniforms = uniforms;
    sharedState.buffer = buffer;
    sharedState.vao = vao;
    return true;
  };

  const getSharedWebGL = () => {
    if (sharedState.initialized) {
      if (sharedState.lost || !sharedState.gl || sharedState.gl.isContextLost()) return null;
      return sharedState;
    }
    sharedState.initialized = true;
    const offscreen = document.createElement('canvas');
    offscreen.width = 2;
    offscreen.height = 2;
    const gl = offscreen.getContext('webgl2', {
      alpha: true,
      premultipliedAlpha: true,
      antialias: false,
      depth: false,
      stencil: false
    });
    if (!gl) return null;
    sharedState.canvas = offscreen;
    sharedState.gl = gl;
    if (!setupSharedResources()) {
      sharedState.gl = null;
      return null;
    }
    offscreen.addEventListener(
      'webglcontextlost',
      event => {
        event.preventDefault();
        sharedState.lost = true;
        sharedState.listeners.forEach(fn => fn());
      },
      false
    );
    offscreen.addEventListener(
      'webglcontextrestored',
      () => {
        sharedState.lost = !setupSharedResources();
        sharedState.listeners.forEach(fn => fn());
      },
      false
    );
    return sharedState;
  };

  const traceRoundedRect2D = (ctx, x, y, width, height, radius) => {
    const r = Math.max(0, Math.min(radius, width / 2, height / 2));
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + width, y, x + width, y + height, r);
    ctx.arcTo(x + width, y + height, x, y + height, r);
    ctx.arcTo(x, y + height, x, y, r);
    ctx.arcTo(x, y, x + width, y, r);
    ctx.closePath();
  };

  const rgbCss = (rgb, alpha) =>
    `rgba(${Math.round(rgb[0] * 255)}, ${Math.round(rgb[1] * 255)}, ${Math.round(rgb[2] * 255)}, ${clamp(alpha, 0, 1).toFixed(3)})`;

  function mountSpecularButton(button, options = {}) {
    if (!button || button.classList.contains('specular-button')) return null;

    const radius = options.radius ?? 999;
    const tint = options.tint ?? '#4a90e2';
    const tintOpacity = options.tintOpacity ?? 0.14;
    const blur = options.blur ?? 10;
    const textColor = options.textColor ?? '#ffffff';
    const lineColor = options.lineColor ?? '#8ec5ff';
    const baseColor = options.baseColor ?? '#2c4a6f';
    const intensity = options.intensity ?? 1.15;
    const idleIntensity = options.idleIntensity ?? 0.38;
    const shineSize = options.shineSize ?? 12;
    const shineFade = options.shineFade ?? 36;
    const thickness = options.thickness ?? 1.4;
    const glow = options.glow ?? 1;
    const speed = options.speed ?? 0.35;
    const followMouse = options.followMouse ?? true;
    const proximity = options.proximity ?? 260;
    const autoAnimate = options.autoAnimate ?? false;
    const disabled = options.disabled ?? false;

    button.classList.add('specular-button');
    button.style.setProperty('--sb-radius', `${radius}px`);
    button.style.setProperty('--sb-tint', tint);
    button.style.setProperty('--sb-tint-opacity', String(tintOpacity));
    button.style.setProperty('--sb-blur', `${blur}px`);
    button.style.setProperty('--sb-text-color', textColor);

    const existingNodes = Array.from(button.childNodes);
    const canvas = document.createElement('canvas');
    canvas.className = 'specular-button__light';
    canvas.setAttribute('aria-hidden', 'true');

    const labelSpan = document.createElement('span');
    labelSpan.className = 'specular-button__label';
    existingNodes.forEach(node => labelSpan.appendChild(node));

    button.append(canvas, labelSpan);

    const settingsRef = {
      current: {
        radius: Math.max(0, radius),
        lineColor: String(lineColor),
        baseColor: String(baseColor),
        intensity: Math.max(0, intensity),
        idleIntensity: clamp(idleIntensity, 0, 1),
        shineSize: Math.max(0, shineSize),
        shineFade: Math.max(0, shineFade),
        thickness: Math.max(0, thickness),
        glow: Math.max(0, glow),
        speed,
        followMouse,
        proximity: Math.max(1, proximity),
        autoAnimate,
        disabled
      }
    };

    const ctx2d = canvas.getContext('2d');
    if (!ctx2d) return null;

    const probe = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    const colors = new Map();
    const view = { width: 1, height: 1, ratio: 1 };
    const pointer = { x: 0, y: 0, known: false };
    const state = { spot: 0, level: 0, press: 0, ready: false };
    let raf = 0;
    let last = 0;
    let visible = true;

    const toRgb = value => {
      if (colors.has(value)) return colors.get(value);
      let rgb = [1, 1, 1];
      if (probe) {
        probe.clearRect(0, 0, 1, 1);
        probe.fillStyle = '#000000';
        probe.fillStyle = value;
        probe.fillRect(0, 0, 1, 1);
        const [r, g, b] = probe.getImageData(0, 0, 1, 1).data;
        rgb = [r / 255, g / 255, b / 255];
      }
      colors.set(value, rgb);
      return rgb;
    };

    const cornerRadius = s => Math.min(s.radius, view.width / 2, view.height / 2);

    const restSpot = s => {
      const r = cornerRadius(s);
      const inset = r * (1 - Math.SQRT1_2);
      return loopPosition(inset - view.width / 2, view.height / 2 - inset, view.width / 2, view.height / 2, r);
    };

    const aim = s => {
      if (!s.followMouse || s.disabled || !pointer.known) return null;
      const rect = button.getBoundingClientRect();
      const scale = rect.width / view.width || 1;
      const halfX = view.width / 2;
      const halfY = view.height / 2;
      const x = (pointer.x - rect.left - rect.width / 2) / scale;
      const y = (rect.top + rect.height / 2 - pointer.y) / scale;
      const distance = Math.hypot(Math.max(Math.abs(x) - halfX, 0), Math.max(Math.abs(y) - halfY, 0));
      const t = clamp(1 - distance / s.proximity, 0, 1);
      const near = t * t * (3 - 2 * t);
      const nearest = loopPosition(x, y, halfX, halfY, cornerRadius(s));
      if (distance > 0) return { spot: nearest, near };
      const depth = clamp(Math.min(halfX - Math.abs(x), halfY - Math.abs(y)) / (halfY * 0.8), 0, 1);
      const sway = restSpot(s) - (x / halfX) * 0.06 - (y / halfY) * 0.02;
      const offset = sway - nearest - Math.round(sway - nearest);
      return { spot: wrap(nearest + offset * depth * depth * (3 - 2 * depth)), near };
    };

    const drawFallback2D = s => {
      const { width, height, ratio } = view;
      const w = canvas.width;
      const h = canvas.height;
      const padX = PAD * ratio;
      const padY = PAD * ratio;
      const bw = width * ratio;
      const bh = height * ratio;
      const r = Math.min(s.radius, width / 2, height / 2) * ratio;
      const baseRgb = toRgb(s.baseColor);
      const lineRgb = toRgb(s.lineColor);
      const strength = clamp(s.intensity * (state.level + state.press * 0.8), 0, 1.3);

      ctx2d.clearRect(0, 0, w, h);
      ctx2d.save();

      traceRoundedRect2D(ctx2d, padX + 0.5 * ratio, padY + 0.5 * ratio, Math.max(1, bw - ratio), Math.max(1, bh - ratio), r);
      ctx2d.strokeStyle = rgbCss(baseRgb, 0.72);
      ctx2d.lineWidth = Math.max(1, ratio);
      ctx2d.stroke();

      const [rimX, rimY] = rimPoint(state.spot, width / 2, height / 2, Math.min(s.radius, width / 2, height / 2));
      const spotX = padX + (width / 2 + rimX) * ratio;
      const spotY = padY + (height / 2 - rimY) * ratio;
      const radiusGlow = Math.max(bw, bh) * 0.55;

      const grad = ctx2d.createRadialGradient(spotX, spotY, 0, spotX, spotY, radiusGlow);
      grad.addColorStop(0, rgbCss(lineRgb, Math.min(1, strength * 0.95)));
      grad.addColorStop(0.45, rgbCss(lineRgb, Math.min(0.45, strength * 0.35)));
      grad.addColorStop(1, rgbCss(lineRgb, 0));

      ctx2d.strokeStyle = grad;
      ctx2d.lineWidth = Math.max(1.2, s.thickness * ratio);
      if (s.glow > 0) {
        ctx2d.shadowColor = rgbCss(lineRgb, Math.min(0.65, strength * 0.45));
        ctx2d.shadowBlur = 8 * ratio * s.glow;
      }
      ctx2d.stroke();
      ctx2d.restore();
    };

    const draw = s => {
      const { width, height } = view;
      const w = canvas.width;
      const h = canvas.height;
      if (w < 1 || h < 1) return;

      const shared = getSharedWebGL();
      if (!shared) {
        drawFallback2D(s);
        return;
      }

      try {
        const { canvas: sharedCanvas, gl, program, uniforms, vao } = shared;
        if (sharedCanvas.width < w || sharedCanvas.height < h) {
          sharedCanvas.width = Math.max(sharedCanvas.width, w);
          sharedCanvas.height = Math.max(sharedCanvas.height, h);
        }

        const scaleX = w / (width + PAD * 2);
        const scaleY = h / (height + PAD * 2);
        gl.viewport(0, 0, w, h);
        gl.enable(gl.SCISSOR_TEST);
        gl.scissor(0, 0, w, h);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.useProgram(program);
        gl.uniform2f(uniforms.uCenter, (PAD + width / 2) * scaleX, (PAD + height / 2) * scaleY);
        gl.uniform2f(uniforms.uHalf, (width / 2) * scaleX, (height / 2) * scaleY);
        gl.uniform1f(uniforms.uRadius, Math.min(s.radius, width / 2, height / 2) * scaleX);
        gl.uniform1f(uniforms.uPx, view.ratio);
        const r = Math.min(s.radius, width / 2, height / 2);
        const [rimX, rimY] = rimPoint(state.spot, width / 2, height / 2, r);
        const pull =
          1 - Math.min(0.35 * (height / 2), Math.hypot(rimX, rimY)) / Math.max(Math.hypot(rimX, rimY), 0.0001);
        gl.uniform1f(uniforms.uSpot, state.spot);
        gl.uniform2f(uniforms.uEntry, rimX * pull * scaleX, rimY * pull * scaleY);
        gl.uniform3fv(uniforms.uLineColor, toRgb(s.lineColor));
        gl.uniform3fv(uniforms.uBaseColor, toRgb(s.baseColor));
        gl.uniform1f(uniforms.uIntensity, s.intensity * (state.level + state.press * 0.8));
        gl.uniform2f(uniforms.uWindow, s.shineSize / 360 + state.press * 0.06, s.shineFade / 360 + 0.0001);
        gl.uniform1f(uniforms.uThickness, s.thickness);
        gl.uniform1f(uniforms.uGlow, s.glow);
        gl.bindVertexArray(vao);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.bindVertexArray(null);
        gl.disable(gl.SCISSOR_TEST);

        ctx2d.clearRect(0, 0, w, h);
        ctx2d.drawImage(sharedCanvas, 0, sharedCanvas.height - h, w, h, 0, 0, w, h);
      } catch {
        drawFallback2D(s);
      }
    };

    const frame = now => {
      raf = 0;
      if (!visible) return;
      const s = settingsRef.current;
      const dt = last ? Math.min(0.05, (now - last) / 1000) : 1 / 60;
      last = now;
      const target = aim(s);
      const spinning = s.autoAnimate && !reduce;
      const steering = !!target && target.near > 0;
      if (!state.ready) {
        state.spot = restSpot(s);
        state.level = s.autoAnimate ? 1 : s.idleIntensity;
        state.ready = true;
      }
      let diff = 0;
      if (spinning && !steering) state.spot = wrap(state.spot + (s.speed / TAU) * dt);
      else {
        diff = (steering ? target.spot : restSpot(s)) - state.spot;
        diff -= Math.round(diff);
        state.spot = wrap(state.spot + diff * (1 - Math.exp(-dt * 8)));
      }
      const level = s.autoAnimate ? 1 : s.idleIntensity + (1 - s.idleIntensity) * (target ? target.near : 0);
      state.level += (level - state.level) * (1 - Math.exp(-dt * 7));
      state.press *= Math.exp(-dt * 5);
      draw(s);
      const settling = Math.abs(diff) > 0.0002 || Math.abs(level - state.level) > 0.001 || state.press > 0.002;
      if (settling || (spinning && !steering)) raf = requestAnimationFrame(frame);
      else last = 0;
    };

    const wake = () => {
      if (!raf && visible) raf = requestAnimationFrame(frame);
    };

    const measure = entry => {
      const box = entry?.borderBoxSize?.[0];
      view.width = Math.max(1, box ? box.inlineSize : button.offsetWidth);
      view.height = Math.max(1, box ? box.blockSize : button.offsetHeight);
      view.ratio = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.max(1, Math.round((view.width + PAD * 2) * view.ratio));
      canvas.height = Math.max(1, Math.round((view.height + PAD * 2) * view.ratio));
      if (state.ready) draw(settingsRef.current);
      wake();
    };

    const onPointerMove = event => {
      pointer.x = event.clientX;
      pointer.y = event.clientY;
      pointer.known = true;
      wake();
    };

    const onPointerDown = event => {
      pointer.x = event.clientX;
      pointer.y = event.clientY;
      pointer.known = true;
      if (!settingsRef.current.disabled) state.press = 1;
      wake();
    };

    const onPointerEnd = event => {
      if (event.pointerType === 'mouse') return;
      pointer.known = false;
      wake();
    };

    const onPointerLeave = () => {
      pointer.known = false;
      wake();
    };

    sharedState.listeners.add(wake);

    const resizeObserver = new ResizeObserver(entries => measure(entries[entries.length - 1]));
    resizeObserver.observe(button);
    const intersection = new IntersectionObserver(entries => {
      visible = entries.some(entry => entry.isIntersecting);
      if (visible) {
        last = 0;
        wake();
      }
    });
    intersection.observe(button);
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerup', onPointerEnd, { passive: true });
    window.addEventListener('pointercancel', onPointerEnd, { passive: true });
    document.documentElement.addEventListener('pointerleave', onPointerLeave);
    button.addEventListener('pointerdown', onPointerDown);
    measure();

    return {
      destroy() {
        cancelAnimationFrame(raf);
        sharedState.listeners.delete(wake);
        resizeObserver.disconnect();
        intersection.disconnect();
        window.removeEventListener('pointermove', onPointerMove);
        window.removeEventListener('pointerup', onPointerEnd);
        window.removeEventListener('pointercancel', onPointerEnd);
        document.documentElement.removeEventListener('pointerleave', onPointerLeave);
        button.removeEventListener('pointerdown', onPointerDown);
      }
    };
  }

  window.initSpecularButtons = function initSpecularButtons() {
    const primaryButtons = document.querySelectorAll('.primary-btn, .certificates-link');
    primaryButtons.forEach(btn => {
      mountSpecularButton(btn, {
        radius: 999,
        tint: '#4a90e2',
        tintOpacity: 0.34,
        blur: 10,
        textColor: '#ffffff',
        lineColor: '#c2e0ff',
        baseColor: '#2f63a1',
        intensity: 1.25,
        idleIntensity: 0.45,
        shineSize: 12,
        shineFade: 38,
        thickness: 1.45,
        glow: 1.15,
        followMouse: true,
        proximity: 260
      });
    });

    const secondaryButtons = document.querySelectorAll('.secondary-btn, .project-link, .contact-item');
    secondaryButtons.forEach(btn => {
      mountSpecularButton(btn, {
        radius: 999,
        tint: '#4a90e2',
        tintOpacity: 0.1,
        blur: 10,
        textColor: '#f5f5f5',
        lineColor: '#8ec5ff',
        baseColor: '#2a3f5a',
        intensity: 1.15,
        idleIntensity: 0.38,
        shineSize: 11,
        shineFade: 36,
        thickness: 1.35,
        glow: 1,
        followMouse: true,
        proximity: 260
      });
    });
  };
})();
