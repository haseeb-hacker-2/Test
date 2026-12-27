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

interface DustMote {
  x: number;
  y: number;
  vy: number;
  vx: number;
  size: number;
  alpha: number;
  phase: number;
}

interface TapRipple {
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  alpha: number;
  hue: 'gold' | 'amber' | 'champagne';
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
  gold: [251, 191, 36],
  amber: [245, 158, 11],
  champagne: [253, 224, 71],
};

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

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();

    // Smoothly drifting obsidian-gold ambient orbs
    const orbs: Orb[] = [
      { x: width * 0.2, y: height * 0.22, vx: 0.24, vy: 0.16, radius: 280, color: [251, 191, 36], alpha: 0.16 },
      { x: width * 0.78, y: height * 0.3, vx: -0.2, vy: 0.22, radius: 320, color: [217, 119, 6], alpha: 0.14 },
      { x: width * 0.45, y: height * 0.78, vx: 0.18, vy: -0.19, radius: 300, color: [245, 158, 11], alpha: 0.13 },
      { x: width * 0.82, y: height * 0.82, vx: -0.14, vy: -0.15, radius: 240, color: [253, 224, 71], alpha: 0.1 },
    ];

    // Delicate drifting gold dust motes
    const moteCount = Math.min(34, Math.max(18, Math.floor((width * height) / 38000)));
    const motes: DustMote[] = Array.from({ length: moteCount }, () => ({
      x: Math.random() * width,
      y: Math.random() * height,
      vy: -(0.18 + Math.random() * 0.32),
      vx: (Math.random() - 0.5) * 0.22,
      size: 1 + Math.random() * 1.9,
      alpha: 0.22 + Math.random() * 0.42,
      phase: Math.random() * Math.PI * 2,
    }));

    const ripples: TapRipple[] = [];
    const sparks: Spark[] = [];

    const spawnTapBurst = (x: number, y: number) => {
      const hues: TapRipple['hue'][] = ['gold', 'amber', 'champagne'];
      const hue = hues[rippleCycle % hues.length];
      rippleCycle += 1;

      ripples.push({
        x,
        y,
        radius: 10,
        maxRadius: Math.max(130, Math.min(width, height) * 0.24),
        alpha: 0.88,
        hue,
      });

      const sparkPalette = ['#fbbf24', '#fcd34d', '#f59e0b', '#fef08a'];
      const count = 10;
      for (let i = 0; i < count; i += 1) {
        const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.45;
        const speed = 1.4 + Math.random() * 2.8;
        sparks.push({
          x,
          y,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          life: 0,
          maxLife: 28 + Math.random() * 20,
          size: 1.6 + Math.random() * 2.2,
          color: sparkPalette[i % sparkPalette.length],
        });
      }

      // Keep arrays bounded on rapid tapping
      if (ripples.length > 10) ripples.shift();
      if (sparks.length > 90) sparks.splice(0, sparks.length - 90);
    };

    const onPointerDown = (e: PointerEvent) => {
      pointerX = e.clientX;
      pointerY = e.clientY;
      pointerGlow = 1;
      if (!prefersReduced) {
        spawnTapBurst(e.clientX, e.clientY);
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      pointerX = e.clientX;
      pointerY = e.clientY;
      pointerGlow = Math.max(pointerGlow, 0.72);
    };

    const onPointerLeave = () => {
      pointerGlow = 0;
    };

    window.addEventListener('resize', resize, { passive: true });
    window.addEventListener('pointerdown', onPointerDown, { passive: true });
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerleave', onPointerLeave, { passive: true });

    let frameTick = 0;

    const renderFrame = () => {
      const isDark = darkModeRef.current;
      frameTick += 0.015;

      // Clear & paint base backdrop
      ctx.fillStyle = isDark ? '#09090b' : '#fafaf9';
      ctx.fillRect(0, 0, width, height);

      // Subtle animated golden grid sheen
      if (isDark) {
        const bgGrad = ctx.createRadialGradient(
          width * (0.5 + Math.sin(frameTick * 0.45) * 0.14),
          height * (0.18 + Math.cos(frameTick * 0.35) * 0.1),
          20,
          width * 0.5,
          height * 0.5,
          Math.max(width, height) * 0.85,
        );
        bgGrad.addColorStop(0, 'rgba(217, 119, 6, 0.14)');
        bgGrad.addColorStop(0.48, 'rgba(24, 24, 27, 0.05)');
        bgGrad.addColorStop(1, 'rgba(9, 9, 11, 0)');
        ctx.fillStyle = bgGrad;
        ctx.fillRect(0, 0, width, height);
      }

      // Draw drifting orbs
      const orbBoost = isDark ? 1 : 0.62;
      for (const orb of orbs) {
        if (!prefersReduced) {
          orb.x += orb.vx;
          orb.y += orb.vy;
          if (orb.x < -80 || orb.x > width + 80) orb.vx *= -1;
          if (orb.y < -80 || orb.y > height + 80) orb.vy *= -1;
        }
        const [r, g, b] = orb.color;
        const grad = ctx.createRadialGradient(orb.x, orb.y, 10, orb.x, orb.y, orb.radius);
        grad.addColorStop(0, `rgba(${r}, ${g}, ${b}, ${orb.alpha * orbBoost})`);
        grad.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(orb.x, orb.y, orb.radius, 0, Math.PI * 2);
        ctx.fill();
      }

      // Draw floating gold motes
      for (const mote of motes) {
        if (!prefersReduced) {
          mote.y += mote.vy;
          mote.x += mote.vx + Math.sin(frameTick * 1.4 + mote.phase) * 0.16;
          if (mote.y < -8) {
            mote.y = height + 8;
            mote.x = Math.random() * width;
          }
          if (mote.x < -8) mote.x = width + 8;
          if (mote.x > width + 8) mote.x = -8;
        }
        const twinkle = 0.65 + 0.35 * Math.sin(frameTick * 2.2 + mote.phase);
        const alpha = mote.alpha * twinkle * (isDark ? 1 : 0.55);
        ctx.fillStyle = isDark
          ? `rgba(251, 191, 36, ${alpha.toFixed(3)})`
          : `rgba(180, 83, 9, ${alpha.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(mote.x, mote.y, mote.size, 0, Math.PI * 2);
        ctx.fill();
      }

      // Soft interactive cursor / touch glow following finger or mouse
      if (pointerGlow > 0.01 && pointerX > -500) {
        const glowRadius = 150;
        const pGrad = ctx.createRadialGradient(pointerX, pointerY, 4, pointerX, pointerY, glowRadius);
        const strength = pointerGlow * (isDark ? 0.32 : 0.2);
        pGrad.addColorStop(0, `rgba(251, 191, 36, ${strength.toFixed(3)})`);
        pGrad.addColorStop(0.45, `rgba(245, 158, 11, ${(strength * 0.42).toFixed(3)})`);
        pGrad.addColorStop(1, 'rgba(245, 158, 11, 0)');
        ctx.fillStyle = pGrad;
        ctx.beginPath();
        ctx.arc(pointerX, pointerY, glowRadius, 0, Math.PI * 2);
        ctx.fill();
        pointerGlow *= 0.94;
      }

      // Draw expanding tap/click color ripples
      for (let i = ripples.length - 1; i >= 0; i -= 1) {
        const rp = ripples[i];
        rp.radius += 4.2 + (rp.maxRadius - rp.radius) * 0.065;
        rp.alpha *= 0.93;

        if (rp.alpha < 0.025 || rp.radius >= rp.maxRadius) {
          ripples.splice(i, 1);
          continue;
        }

        const [r, g, b] = RIPPLE_COLORS[rp.hue];
        const fillGrad = ctx.createRadialGradient(rp.x, rp.y, 0, rp.x, rp.y, rp.radius);
        fillGrad.addColorStop(0, `rgba(${r}, ${g}, ${b}, ${(rp.alpha * 0.26).toFixed(3)})`);
        fillGrad.addColorStop(0.75, `rgba(${r}, ${g}, ${b}, ${(rp.alpha * 0.08).toFixed(3)})`);
        fillGrad.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);
        ctx.fillStyle = fillGrad;
        ctx.beginPath();
        ctx.arc(rp.x, rp.y, rp.radius, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = `rgba(${r}, ${g}, ${b}, ${(rp.alpha * (isDark ? 0.72 : 0.55)).toFixed(3)})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(rp.x, rp.y, rp.radius, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Draw burst sparks radiating from tap point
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
        ctx.globalAlpha = fade * (isDark ? 0.9 : 0.65);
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
      window.removeEventListener('resize', resize);
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerleave', onPointerLeave);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="fixed inset-0 z-0 pointer-events-none select-none"
    />
  );
}
