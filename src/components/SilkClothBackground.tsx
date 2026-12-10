/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useRef, CSSProperties } from 'react';

const TRAIL = 16;
const MAX_RIPPLES = 8;
const SAMPLE_SECONDS = 0.055;
const TRAIL_SECONDS = 1.1;
const RIPPLE_SECONDS = 2.2;

const VERTEX_SHADER = `#version 300 es
in vec2 aPosition;
void main() {
  gl_Position = vec4(aPosition, 0.0, 1.0);
}`;

const FRAGMENT_SHADER = `#version 300 es
precision highp float;

uniform vec2 uResolution;
uniform float uTime;
uniform vec2 uDrift;
uniform vec4 uTrail[${TRAIL}];
uniform float uTrailWeight[${TRAIL}];
uniform int uTrailCount;
uniform vec4 uRipples[${MAX_RIPPLES}];
uniform int uRippleCount;
uniform float uReduced;

out vec4 outColor;

float hash21(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 34.53);
  return fract(p.x * p.y);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

mat2 rot2(float a) {
  float c = cos(a);
  float s = sin(a);
  return mat2(c, -s, s, c);
}

// Smooth silk drapery heightfield with flowing diagonal folds and interactive cursor ripples
float clothHeight(vec2 uv, float t, out float silkSheenBoost) {
  vec2 p = uv * 1.45 + uDrift * 0.22;

  // Domain warp to emulate supple hanging/billowing silk fabric
  vec2 q = vec2(
    sin(p.y * 1.65 + t * 0.42 + cos(p.x * 1.15 - t * 0.28)),
    cos(p.x * 1.45 - t * 0.36 + sin(p.y * 1.25 + t * 0.31))
  );
  vec2 w = p + q * 0.48;

  // Broad diagonal satin pleats (the signature look of draped ivory silk)
  vec2 diag = rot2(0.58) * w;
  float primaryFolds = sin(diag.x * 3.1 + sin(diag.y * 1.4 - t * 0.35) * 1.35 + t * 0.28);
  // Soften and round the valleys while slightly sharpening silk crests
  primaryFolds = primaryFolds * 0.5 + 0.25 * sin(diag.x * 6.2 - diag.y * 1.8 + t * 0.44);

  // Secondary billowing waves flowing cross-grain
  vec2 crossDiag = rot2(-0.42) * (w + vec2(0.4, -0.3));
  float secondaryFolds = sin(crossDiag.x * 2.25 - t * 0.24 + cos(crossDiag.y * 1.9 + t * 0.2) * 0.9);

  // Fine supple silk creases using smooth low-frequency FBM
  float n1 = noise(w * 2.1 + vec2(t * 0.14, -t * 0.11));
  float n2 = noise(w * 4.2 - vec2(t * 0.18, t * 0.15));
  float organicCrease = (n1 * 0.65 + n2 * 0.35 - 0.5) * 0.85;

  float h = primaryFolds * 0.56 + secondaryFolds * 0.28 + organicCrease * 0.26;

  // Interactive cursor glide: gently lifts and ripples the silk underneath the pointer
  float boost = 0.0;
  for (int k = 0; k < ${TRAIL}; k++) {
    if (k >= uTrailCount) break;
    vec4 a = uTrail[k];
    float age = clamp(a.z / ${TRAIL_SECONDS.toFixed(2)}, 0.0, 1.0);
    float fade = uTrailWeight[k] * (1.0 - age) * (1.0 - age);
    vec2 diff = uv - a.xy;
    float r2 = dot(diff, diff);
    float radius = 0.045 + age * 0.065;
    float bump = fade * exp(-r2 / radius);
    h += bump * 0.42 * cos(sqrt(r2) * 14.0 - age * 5.0);
    boost += bump * 0.55;
  }

  // Click silk wave: expanding radial satin billow
  for (int k = 0; k < ${MAX_RIPPLES}; k++) {
    if (k >= uRippleCount) break;
    vec4 rp = uRipples[k];
    float age = clamp(rp.z / ${RIPPLE_SECONDS.toFixed(2)}, 0.0, 1.0);
    float dist = length(uv - rp.xy);
    float ringPos = age * 1.35;
    float ring = exp(-pow((dist - ringPos) / (0.11 + age * 0.12), 2.0));
    float env = (1.0 - age) * (1.0 - age) * (1.0 - exp(-rp.z * 14.0));
    float wave = sin((dist - ringPos) * 26.0) * ring * env;
    h += wave * 0.55;
    boost += ring * env * 0.75;
  }

  silkSheenBoost = clamp(boost, 0.0, 1.2);
  return h;
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uResolution) / max(uResolution.y, 1.0);
  float t = uTime;

  // Compute height and analytical finite-difference normal for silk lighting
  float eps = 0.008;
  float sheenBoost = 0.0;
  float unused = 0.0;
  float hC = clothHeight(uv, t, sheenBoost);
  float hR = clothHeight(uv + vec2(eps, 0.0), t, unused);
  float hU = clothHeight(uv + vec2(0.0, eps), t, unused);

  float dx = (hR - hC) / eps;
  float dy = (hU - hC) / eps;
  vec3 N = normalize(vec3(-dx * 0.48, -dy * 0.48, 1.0));
  vec3 V = vec3(0.0, 0.0, 1.0);

  // Subtle woven silk twill micro-grain (anisotropic thread luster)
  vec2 threadCoord = rot2(0.45) * (gl_FragCoord.xy * 0.42);
  float warpThread = sin(threadCoord.x * 3.14159 + hC * 4.0) * 0.5 + 0.5;
  float weftThread = sin(threadCoord.y * 6.28318 - hC * 2.5) * 0.5 + 0.5;
  float weave = mix(warpThread, weftThread, 0.35) * 0.022;

  // Dual softbox studio lighting for rich ivory satin folds
  vec3 L1 = normalize(vec3(-0.55 + uDrift.x * 0.35, 0.65 - uDrift.y * 0.25, 0.85));
  vec3 L2 = normalize(vec3(0.75, -0.45, 0.72));

  float diff1 = clamp(dot(N, L1) * 0.5 + 0.5, 0.0, 1.0);
  float diff2 = clamp(dot(N, L2) * 0.5 + 0.5, 0.0, 1.0);

  // Broad satin sheen + tighter anisotropic silk highlight along the fold ridges
  vec3 H1 = normalize(L1 + V);
  vec3 H2 = normalize(L2 + V);
  float ndh1 = max(dot(N, H1), 0.0);
  float ndh2 = max(dot(N, H2), 0.0);

  float broadSheen = pow(ndh1, 5.5) * 0.52 + pow(ndh2, 4.0) * 0.22;
  float sharpSilk = pow(ndh1, 22.0) * (0.48 + sheenBoost * 0.35);
  // Subtle grazing-angle velvet/silk rim glow (characteristic of real charmeuse silk)
  float fresnel = pow(1.0 - max(dot(N, V), 0.0), 2.2) * 0.32;

  // Luxury Silk Ivory Cloth Palette
  // Deep warm champagne-taupe fold valleys -> lush cream-ivory body -> luminous pearl silk crests
  vec3 silkValley = vec3(0.808, 0.753, 0.663);   // #CEC0A9 soft warm shadow in deep folds
  vec3 silkMid    = vec3(0.929, 0.894, 0.824);   // #EDE4D2 draped ivory body
  vec3 silkCrest  = vec3(0.984, 0.969, 0.933);   // #FBF7EE bright ivory silk
  vec3 silkSpec   = vec3(1.000, 0.992, 0.968);   // #FFFDF7 pure satin highlight
  vec3 goldWhisper = vec3(1.000, 0.910, 0.710);  // delicate warm gold glint on cursor sheen

  // Sculpt folds with smooth S-curve so every pleat looks supple and tangible
  float foldShade = smoothstep(0.18, 0.92, diff1 * 0.78 + diff2 * 0.22);
  vec3 col = mix(silkValley, silkMid, smoothstep(0.0, 0.58, foldShade));
  col = mix(col, silkCrest, smoothstep(0.45, 1.0, foldShade));

  // Add pearlescent satin sheen and subtle woven fiber variation
  col = mix(col, silkSpec, clamp(broadSheen * 0.55 + sharpSilk * 0.65, 0.0, 0.92));
  col += (silkCrest - silkMid) * fresnel * 0.75;
  col = mix(col, goldWhisper, clamp(sheenBoost * 0.22 * (0.4 + sharpSilk), 0.0, 0.25));
  col += weave - 0.011;

  // Gentle studio edge vignette (warm raw silk tone, never muddy or dark)
  float vig = smoothstep(1.35, 0.35, length(uv));
  col = mix(silkValley * 0.96, col, 0.76 + 0.24 * vig);

  // Subtle dither to prevent any color banding in smooth ivory gradients
  float dither = (hash21(gl_FragCoord.xy + fract(t) * 61.0) - 0.5) / 255.0;
  outColor = vec4(clamp(col + dither, 0.0, 1.0), 1.0);
}`;

export interface SilkClothBackgroundProps {
  speed?: number;
  dpr?: number;
  className?: string;
  style?: CSSProperties;
}

const prefersReduced = () =>
  typeof window !== 'undefined' && (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false);

const compileShader = (gl: WebGL2RenderingContext, type: number, source: string): WebGLShader | null => {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
};

export const SilkClothBackground: React.FC<SilkClothBackgroundProps> = ({
  speed = 0.55,
  dpr = 2,
  className = '',
  style,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return undefined;

    const canvas = document.createElement('canvas');
    canvas.className = 'absolute inset-0 block w-full h-full';
    container.appendChild(canvas);

    const gl = canvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      powerPreference: 'high-performance',
    });

    if (!gl) {
      canvas.remove();
      return undefined;
    }

    const vs = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER);
    const program = gl.createProgram();
    if (!vs || !fs || !program) {
      canvas.remove();
      return undefined;
    }

    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.bindAttribLocation(program, 0, 'aPosition');
    gl.linkProgram(program);
    gl.deleteShader(vs);
    gl.deleteShader(fs);

    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      gl.deleteProgram(program);
      canvas.remove();
      return undefined;
    }

    const u = {
      uResolution: gl.getUniformLocation(program, 'uResolution'),
      uTime: gl.getUniformLocation(program, 'uTime'),
      uDrift: gl.getUniformLocation(program, 'uDrift'),
      uTrail: gl.getUniformLocation(program, 'uTrail'),
      uTrailWeight: gl.getUniformLocation(program, 'uTrailWeight'),
      uTrailCount: gl.getUniformLocation(program, 'uTrailCount'),
      uRipples: gl.getUniformLocation(program, 'uRipples'),
      uRippleCount: gl.getUniformLocation(program, 'uRippleCount'),
      uReduced: gl.getUniformLocation(program, 'uReduced'),
    };

    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.useProgram(program);

    const trailData = new Float32Array(TRAIL * 4);
    const weightData = new Float32Array(TRAIL);
    const rippleData = new Float32Array(MAX_RIPPLES * 4);

    const state = {
      width: 1,
      height: 1,
      time: 1.5,
      clock: 0,
      last: 0,
      raf: 0,
      pointer: [0.5, 0.5] as [number, number],
      inside: false,
      presence: 0,
      drift: [0, 0] as [number, number],
      trail: [] as { at: [number, number]; time: number; arrive: number; weight: number; live: boolean }[],
      ripples: [] as { at: [number, number]; time: number }[],
    };

    const resize = () => {
      const ratio = Math.min(window.devicePixelRatio || 1, dpr);
      const width = Math.max(1, Math.round(container.clientWidth * ratio));
      const height = Math.max(1, Math.round(container.clientHeight * ratio));
      if (width === state.width && height === state.height) return;
      state.width = width;
      state.height = height;
      canvas.width = width;
      canvas.height = height;
    };

    const toView = (point: [number, number]): [number, number] => [
      (point[0] - 0.5) * (state.width / Math.max(state.height, 1)),
      0.5 - point[1],
    ];

    const updateTrail = (dt: number) => {
      const wanted = state.inside;
      state.presence += ((wanted ? 1 : 0) - state.presence) * (1 - Math.exp(-dt / 0.25));
      state.trail = state.trail.filter((pt) => pt.live || state.clock - pt.time < TRAIL_SECONDS);
      const head = state.trail[0];
      if (!wanted) {
        if (head?.live) head.live = false;
        return;
      }
      if (!head?.live) {
        state.trail.unshift({
          at: [...state.pointer] as [number, number],
          time: state.clock,
          arrive: state.clock,
          weight: state.presence,
          live: true,
        });
      } else {
        if (head.at[0] !== state.pointer[0] || head.at[1] !== state.pointer[1]) {
          const last = state.trail[1];
          const gap = last ? Math.hypot(last.at[0] - head.at[0], last.at[1] - head.at[1]) : Infinity;
          const settled = state.clock - head.arrive > SAMPLE_SECONDS;
          if (gap > 0.004 && (!last || settled || state.clock - last.time >= SAMPLE_SECONDS)) {
            state.trail.splice(1, 0, { ...head, at: [...head.at] as [number, number], time: state.clock, live: false });
          }
          head.at = [...state.pointer] as [number, number];
          head.arrive = state.clock;
        }
        head.time = state.clock;
        head.weight = state.presence;
      }
      if (state.trail.length > TRAIL) state.trail.length = TRAIL;
    };

    const render = (reduced: boolean) => {
      gl.viewport(0, 0, state.width, state.height);
      gl.uniform2f(u.uResolution, state.width, state.height);
      gl.uniform1f(u.uTime, state.time);
      gl.uniform2f(u.uDrift, state.drift[0], state.drift[1]);
      gl.uniform1f(u.uReduced, reduced ? 1 : 0);

      trailData.fill(0);
      weightData.fill(0);
      state.trail.forEach((pt, idx) => {
        const [x, y] = toView(pt.at);
        trailData.set([x, y, state.clock - pt.time, state.clock - pt.arrive], idx * 4);
        weightData[idx] = pt.weight;
      });
      gl.uniform4fv(u.uTrail, trailData);
      gl.uniform1fv(u.uTrailWeight, weightData);
      gl.uniform1i(u.uTrailCount, state.trail.length);

      rippleData.fill(0);
      state.ripples.forEach((rp, idx) => {
        const [x, y] = toView(rp.at);
        rippleData.set([x, y, state.clock - rp.time, 1], idx * 4);
      });
      gl.uniform4fv(u.uRipples, rippleData);
      gl.uniform1i(u.uRippleCount, state.ripples.length);

      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };

    const tick = (now: number) => {
      state.raf = requestAnimationFrame(tick);
      if (document.hidden) {
        state.last = now;
        return;
      }
      const dt = state.last ? Math.min((now - state.last) / 1000, 0.1) : 0;
      state.last = now;
      const reduced = prefersReduced();
      state.clock += dt;
      if (!reduced) {
        state.time += dt * speed;
      }

      const leaning = state.inside && !reduced;
      const goalX = leaning ? (state.pointer[0] - 0.5) * 0.7 : 0;
      const goalY = leaning ? (0.5 - state.pointer[1]) * 0.7 : 0;
      const ease = 1 - Math.exp(-dt / 0.35);
      state.drift[0] += (goalX - state.drift[0]) * ease;
      state.drift[1] += (goalY - state.drift[1]) * ease;

      updateTrail(dt);
      state.ripples = state.ripples.filter((rp) => state.clock - rp.time < RIPPLE_SECONDS);

      resize();
      render(reduced);
    };

    const local = (event: MouseEvent | PointerEvent) => {
      const rect = container.getBoundingClientRect();
      return {
        x: (event.clientX - rect.left) / Math.max(rect.width, 1),
        y: (event.clientY - rect.top) / Math.max(rect.height, 1),
        inside:
          event.clientX >= rect.left &&
          event.clientX <= rect.right &&
          event.clientY >= rect.top &&
          event.clientY <= rect.bottom,
      };
    };

    const onMove = (event: PointerEvent) => {
      const pt = local(event);
      state.inside = pt.inside;
      if (pt.inside) state.pointer = [pt.x, pt.y];
    };

    const onLeave = () => {
      state.inside = false;
    };

    const onDown = (event: PointerEvent) => {
      if (event.button !== 0 || prefersReduced()) return;
      if (
        event.target instanceof Element &&
        event.target.closest('a, button, input, textarea, select, label, [role="button"]')
      ) {
        return;
      }
      const pt = local(event);
      if (!pt.inside) return;
      state.ripples.push({ at: [pt.x, pt.y], time: state.clock });
      if (state.ripples.length > MAX_RIPPLES) state.ripples.shift();
    };

    const ro = new ResizeObserver(resize);
    ro.observe(container);
    resize();

    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerdown', onDown);
    document.documentElement.addEventListener('pointerleave', onLeave);
    state.raf = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(state.raf);
      ro.disconnect();
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerdown', onDown);
      document.documentElement.removeEventListener('pointerleave', onLeave);
      gl.deleteProgram(program);
      gl.deleteBuffer(buffer);
      gl.deleteVertexArray(vao);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      canvas.remove();
    };
  }, [speed, dpr]);

  return (
    <div
      ref={containerRef}
      className={`relative w-full h-full overflow-hidden ${className}`.trim()}
      style={{
        background:
          'radial-gradient(ellipse at 25% 20%, #FFFDF7 0%, #F3EBDC 42%, #DFD3BC 100%)',
        ...style,
      }}
    />
  );
};

export default SilkClothBackground;
