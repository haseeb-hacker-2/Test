import { useEffect, useRef } from 'react';

interface AmbientGoldBackgroundProps {
  darkMode: boolean;
}

interface Orb {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  color: [number, number, number];
  alpha: number;
}

interface Particle {
  x: number;
  y: number;
  vy: number;
  vx: number;
  size: number;
  alpha: number;
  phase: number;
  color: [number, number, number];
}

interface TapRipple {
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  alpha: number;
  hue: 'cyan' | 'indigo' | 'teal' | 'sky';
}

interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
}

const RIPPLE_COLORS: Record<TapRipple['hue'], [number, number, number]> = {
  cyan: [34, 211, 238],
  indigo: [129, 140, 248],
  teal: [45, 212, 191],
  sky: [56, 189, 248],
};

const PARTICLE_COLORS: Array<[number, number, number]> = [
  [34, 211, 238],
  [99, 102, 241],
  [45, 212, 191],
  [56, 189, 248],
];

export function AmbientGoldBackground({ darkMode }: AmbientGoldBackgroundProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const darkModeRef = useRef(darkMode);

  useEffect(() => {
    darkModeRef.current = darkMode;
  }, [darkMode]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    let width = window.innerWidth;
    let height = window.innerHeight;
    let rafId = 0;
    let pointerX = -999;
    let pointerY = -999;
    let pointerGlow = 0;
    let rippleCycle = 0;
    let lastTrailTime = 0;

    const applyCanvasSize = (w: number, h: number) => {
      width = w;
      height = h;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    applyCanvasSize(width, height);

    // Ignore small vertical-only resizes caused by mobile browser URL bar show/hide so scrolling never flickers or jumps
    const onResize = () => {
      const nextW = window.innerWidth;
      const nextH = window.innerHeight;
      if (Math.abs(nextW - width) < 4 && Math.abs(nextH - height) < 160) {
        return;
      }
      applyCanvasSize(nextW, nextH);
    };

    // Bold, visibly moving aurora orbs (Electric Cyan, Ocean Blue, Indigo, Teal)
    const orbs: Orb[] = [
      { x: width * 0.18, y: height * 0.22, vx: 0.42, vy: 0.26, radius: Math.max(220, width * 0.38), color: [34, 211, 238], alpha: 0.34 },
      { x: width * 0.82, y: height * 0.28, vx: -0.34, vy: 0.36, radius: Math.max(240, width * 0.42), color: [99, 102, 241], alpha: 0.34 },
      { x: width * 0.42, y: height * 0.78, vx: 0.32, vy: -0.28, radius: Math.max(230, width * 0.4), color: [20, 184, 166], alpha: 0.28 },
      { x: width * 0.8, y: height * 0.8, vx: -0.26, vy: -0.24, radius: Math.max(200, width * 0.34), color: [59, 130, 246], alpha: 0.3 },
    ];

    // Floating glowing particles
    const particleCount = Math.min(48, Math.max(26, Math.floor((width * height) / 22000)));
    const particles: Particle[] = Array.from({ length: particleCount }, (_, idx) => ({
      x: Math.random() * width,
      y: Math.random() * height,
      vy: -(0.28 + Math.random() * 0.45),
      vx: (Math.random() - 0.5) * 0.34,
      size: 1.4 + Math.random() * 2.4,
      alpha: 0.38 + Math.random() * 0.5,
      phase: Math.random() * Math.PI * 2,
      color: PARTICLE_COLORS[idx % PARTICLE_COLORS.length],
    }));

    const ripples: TapRipple[] = [];
    const sparks: Spark[] = [];

    const spawnTapBurst = (x: number, y: number, heavy = true) => {
      const hues: TapRipple['hue'][] = ['cyan', 'indigo', 'teal', 'sky'];
      const hue = hues[rippleCycle % hues.length];
      rippleCycle += 1;

      ripples.push({
        x,
        y,
        radius: heavy ? 12 : 8,
        maxRadius: heavy ? Math.max(160, Math.min(width, height) * 0.34) : 110,
        alpha: heavy ? 0.96 : 0.65,
        hue,
      });

      if (heavy) {
        const secondaryHue = hues[rippleCycle % hues.length];
        ripples.push({
          x,
          y,
          radius: 4,
          maxRadius: Math.max(105, Math.min(width, height) * 0.2),
          alpha: 0.82,
          hue: secondaryHue,
        });
      }

      const sparkPalette = ['#22d3ee', '#67e8f9', '#818cf8', '#2dd4bf', '#38bdf8'];
      const count = heavy ? 14 : 4;
      for (let i = 0; i < count; i += 1) {
        const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.5;
        const speed = (heavy ? 1.8 : 1.0) + Math.random() * (heavy ? 3.4 : 1.8);
        sparks.push({
          x,
          y,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          life: 0,
          maxLife: (heavy ? 30 : 20) + Math.random() * 18,
          size: (heavy ? 2.0 : 1.4) + Math.random() * 2.3,
          color: sparkPalette[i % sparkPalette.length],
        });
      }

      if (ripples.length > 14) ripples.splice(0, ripples.length - 14);
      if (sparks.length > 110) sparks.splice(0, sparks.length - 110);
    };

    const onPointerDown = (e: PointerEvent) => {
      pointerX = e.clientX;
      pointerY = e.clientY;
      pointerGlow = 1;
      if (!prefersReduced) {
        spawnTapBurst(e.clientX, e.clientY, true);
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      pointerX = e.clientX;
      pointerY = e.clientY;
      pointerGlow = Math.max(pointerGlow, 0.85);
      const now = performance.now();
      if (!prefersReduced && e.buttons > 0 && now - lastTrailTime > 70) {
        lastTrailTime = now;
        spawnTapBurst(e.clientX, e.clientY, false);
      }
    };

    const onPointerLeave = () => {
      pointerGlow = 0;
    };

    window.addEventListener('resize', onResize, { passive: true });
    window.addEventListener('pointerdown', onPointerDown, { passive: true });
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerleave', onPointerLeave, { passive: true });

    let frameTick = 0;

    const renderFrame = () => {
      const isDark = darkModeRef.current;
      frameTick += 0.018;

      // Paint midnight ocean or frost sky base
      ctx.fillStyle = isDark ? '#050816' : '#eef4fb';
      ctx.fillRect(0, 0, width, height);

      // Sweeping diagonal aurora gradient wave
      const waveShift = Math.sin(frameTick * 0.55) * width * 0.22;
      const aurora = ctx.createLinearGradient(
        waveShift,
        0,
        width - waveShift,
        height,
      );
      if (isDark) {
        aurora.addColorStop(0, 'rgba(6, 182, 212, 0.18)');
        aurora.addColorStop(0.5, 'rgba(79, 70, 229, 0.16)');
        aurora.addColorStop(1, 'rgba(20, 184, 166, 0.14)');
      } else {
        aurora.addColorStop(0, 'rgba(6, 182, 212, 0.16)');
        aurora.addColorStop(0.5, 'rgba(99, 102, 241, 0.14)');
        aurora.addColorStop(1, 'rgba(20, 184, 166, 0.12)');
      }
      ctx.fillStyle = aurora;
      ctx.fillRect(0, 0, width, height);

      // Moving translucent orbs
      const orbBoost = isDark ? 1 : 0.72;
      for (const orb of orbs) {
        if (!prefersReduced) {
          orb.x += orb.vx;
          orb.y += orb.vy;
          if (orb.x < -60 || orb.x > width + 60) orb.vx *= -1;
          if (orb.y < -60 || orb.y > height + 60) orb.vy *= -1;
        }
        const [r, g, b] = orb.color;
        const grad = ctx.createRadialGradient(orb.x, orb.y, 12, orb.x, orb.y, orb.radius);
        grad.addColorStop(0, `rgba(${r}, ${g}, ${b}, ${(orb.alpha * orbBoost).toFixed(3)})`);
        grad.addColorStop(0.55, `rgba(${r}, ${g}, ${b}, ${(orb.alpha * orbBoost * 0.36).toFixed(3)})`);
        grad.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(orb.x, orb.y, orb.radius, 0, Math.PI * 2);
        ctx.fill();
      }

      // Subtle flowing sine ribbons so motion is unmistakably visible even through cards
      ctx.save();
      ctx.lineWidth = isDark ? 1.5 : 1.25;
      const ribbonDefs = [
        { yRatio: 0.28, amp: 34, freq: 0.0085, speed: 1.0, color: isDark ? 'rgba(34,211,238,0.22)' : 'rgba(8,145,178,0.2)' },
        { yRatio: 0.56, amp: 42, freq: 0.007, speed: -0.8, color: isDark ? 'rgba(129,140,248,0.2)' : 'rgba(79,70,229,0.16)' },
        { yRatio: 0.82, amp: 28, freq: 0.01, speed: 1.25, color: isDark ? 'rgba(45,212,191,0.18)' : 'rgba(13,148,136,0.16)' },
      ];
      for (const rb of ribbonDefs) {
        ctx.strokeStyle = rb.color;
        ctx.beginPath();
        const baseY = height * rb.yRatio;
        for (let x = 0; x <= width; x += 24) {
          const y = baseY + Math.sin(x * rb.freq + frameTick * rb.speed) * rb.amp;
          if (x === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
      ctx.restore();

      // Floating glowing particles
      for (const p of particles) {
        if (!prefersReduced) {
          p.y += p.vy;
          p.x += p.vx + Math.sin(frameTick * 1.4 + p.phase) * 0.24;
          if (p.y < -10) {
            p.y = height + 10;
            p.x = Math.random() * width;
          }
          if (p.x < -10) p.x = width + 10;
          if (p.x > width + 10) p.x = -10;
        }
        const twinkle = 0.55 + 0.45 * Math.sin(frameTick * 2.4 + p.phase);
        const alpha = p.alpha * twinkle * (isDark ? 0.95 : 0.6);
        const [r, g, b] = p.color;
        ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.fill();
      }

      // Interactive finger/cursor color glow
      if (pointerGlow > 0.01 && pointerX > -500) {
        const glowRadius = 175;
        const pGrad = ctx.createRadialGradient(pointerX, pointerY, 4, pointerX, pointerY, glowRadius);
        const strength = pointerGlow * (isDark ? 0.48 : 0.34);
        pGrad.addColorStop(0, `rgba(34, 211, 238, ${strength.toFixed(3)})`);
        pGrad.addColorStop(0.42, `rgba(99, 102, 241, ${(strength * 0.55).toFixed(3)})`);
        pGrad.addColorStop(1, 'rgba(99, 102, 241, 0)');
        ctx.fillStyle = pGrad;
        ctx.beginPath();
        ctx.arc(pointerX, pointerY, glowRadius, 0, Math.PI * 2);
        ctx.fill();
        pointerGlow *= 0.94;
      }

      // Expanding multi-color tap ripples
      for (let i = ripples.length - 1; i >= 0; i -= 1) {
        const rp = ripples[i];
        rp.radius += 4.6 + (rp.maxRadius - rp.radius) * 0.072;
        rp.alpha *= 0.935;

        if (rp.alpha < 0.02 || rp.radius >= rp.maxRadius) {
          ripples.splice(i, 1);
          continue;
        }

        const [r, g, b] = RIPPLE_COLORS[rp.hue];
        const fillGrad = ctx.createRadialGradient(rp.x, rp.y, 0, rp.x, rp.y, rp.radius);
        fillGrad.addColorStop(0, `rgba(${r}, ${g}, ${b}, ${(rp.alpha * 0.36).toFixed(3)})`);
        fillGrad.addColorStop(0.68, `rgba(${r}, ${g}, ${b}, ${(rp.alpha * 0.14).toFixed(3)})`);
        fillGrad.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);
        ctx.fillStyle = fillGrad;
        ctx.beginPath();
        ctx.arc(rp.x, rp.y, rp.radius, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = `rgba(${r}, ${g}, ${b}, ${(rp.alpha * (isDark ? 0.9 : 0.72)).toFixed(3)})`;
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.arc(rp.x, rp.y, rp.radius, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Burst sparks radiating from tap
      for (let i = sparks.length - 1; i >= 0; i -= 1) {
        const sp = sparks[i];
        sp.life += 1;
        if (sp.life >= sp.maxLife) {
          sparks.splice(i, 1);
          continue;
        }
        sp.x += sp.vx;
        sp.y += sp.vy;
        sp.vx *= 0.94;
        sp.vy *= 0.94;
        const fade = 1 - sp.life / sp.maxLife;
        ctx.globalAlpha = fade * (isDark ? 0.95 : 0.78);
        ctx.fillStyle = sp.color;
        ctx.beginPath();
        ctx.arc(sp.x, sp.y, sp.size * (0.4 + 0.6 * fade), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      if (!prefersReduced) {
        rafId = window.requestAnimationFrame(renderFrame);
      }
    };

    renderFrame();

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerleave', onPointerLeave);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="fixed inset-0 w-full h-full z-0 pointer-events-none select-none"
    />
  );
}
