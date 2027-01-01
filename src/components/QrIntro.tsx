import { useEffect, useRef } from "react";
import { isReducedMotion, parseQrModules, QR_ANIMATION_MS, QR_QUIET_ZONE } from "../lib/qrIntro";
import { useI18n } from "../lib/i18n";

interface QrIntroProps {
  /** Filas de módulos reales del QR ('1' oscuro / '0' claro), sin zona de silencio. */
  modules: string[];
  moduleCount?: number;
  onDone: () => void;
}

interface Particle {
  fx: number;
  fy: number;
  sx: number;
  sy: number;
  a: number;
  w: number;
  k: number;
}

const SCAN_COLOR = "#45e3b8";
const FINAL_DARK = "#121218";
const DURATION_SECS = QR_ANIMATION_MS / 1000;

/**
 * Animación de generación dibujada directamente sobre el código QR real:
 * los módulos del propio QR entran volando hasta su posición definitiva, un
 * haz de escaneo los recorre y estallan hacia fuera mientras el lienzo se
 * funde con el SVG real que está debajo. Ocupa solo la caja del QR.
 */
export function QrIntro({ modules, moduleCount, onDone }: QrIntroProps) {
  const { t } = useI18n();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let finished = false;
    let raf = 0;
    const finish = () => {
      if (finished) return;
      finished = true;
      onDoneRef.current();
    };
    const matrix = parseQrModules(modules, moduleCount);
    if (!matrix || isReducedMotion()) {
      finish();
      return;
    }
    const ctx = canvas.getContext("2d");
    const parent = canvas.parentElement;
    if (!ctx || !parent) {
      finish();
      return;
    }

    const W = Math.max(1, parent.clientWidth);
    const H = Math.max(1, parent.clientHeight);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const parentStyle = getComputedStyle(parent);
    const padL = parseFloat(parentStyle.paddingLeft) || 0;
    const padR = parseFloat(parentStyle.paddingRight) || 0;
    const padT = parseFloat(parentStyle.paddingTop) || 0;
    const padB = parseFloat(parentStyle.paddingBottom) || 0;
    const innerW = Math.max(1, W - padL - padR);
    const innerH = Math.max(1, H - padT - padB);
    const side = Math.min(innerW, innerH);
    const n = matrix.length;
    const total = n + QR_QUIET_ZONE * 2;
    const cell = side / total;
    const qx = padL + (innerW - side) / 2 + QR_QUIET_ZONE * cell;
    const qy = padT + (innerH - side) / 2 + QR_QUIET_ZONE * cell;
    const cx = W / 2;
    const cy = H / 2;

    const rootStyle = getComputedStyle(document.documentElement);
    const colorA = rootStyle.getPropertyValue("--accent").trim() || "#e03a44";

    const particles: Particle[] = [];
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        if (!matrix[r][c]) continue;
        const fx = qx + (c + 0.5) * cell;
        const fy = qy + (r + 0.5) * cell;
        const a = Math.random() * Math.PI * 2;
        const dist = Math.max(W, H) * (0.55 + Math.random() * 0.5);
        particles.push({
          fx,
          fy,
          sx: cx + Math.cos(a) * dist,
          sy: cy + Math.sin(a) * dist,
          a,
          w: Math.random() * 0.14,
          k: 0.6 + Math.random() * 1.5,
        });
      }
    }

    const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
    const easeOutQuart = (v: number) => 1 - Math.pow(1 - v, 4);
    const roundRectPath = (x: number, y: number, w: number, h: number, rad: number) => {
      ctx.beginPath();
      if (typeof ctx.roundRect === "function") {
        ctx.roundRect(x, y, w, h, rad);
        return;
      }
      const rr = Math.min(rad, w / 2, h / 2);
      ctx.moveTo(x + rr, y);
      ctx.arcTo(x + w, y, x + w, y + h, rr);
      ctx.arcTo(x + w, y + h, x, y + h, rr);
      ctx.arcTo(x, y + h, x, y, rr);
      ctx.arcTo(x, y, x + w, y, rr);
      ctx.closePath();
    };

    let start: number | null = null;
    const frame = (now: number) => {
      if (finished) return;
      if (start === null) start = now;
      const t = (now - start) / 1000;
      const out = clamp01((t - 1.0) / 0.45);
      const scan = clamp01((t - 0.48) / 0.4);
      const bgAlpha = 1 - clamp01((t - 1.04) / 0.34);

      ctx.clearRect(0, 0, W, H);
      // Fondo blanco de la caja del QR; se desvanece al final para dejar ver
      // el SVG real que está justo debajo.
      ctx.globalAlpha = bgAlpha;
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, W, H);

      const lineY = qy + scan * n * cell;
      for (const p of particles) {
        const e = easeOutQuart(clamp01((t - p.w) / 0.5));
        const dirX = Math.cos(p.a);
        const dirY = Math.sin(p.a);
        const burst = Math.pow(out, 2) * p.k * cell * 9;
        const x = p.sx + (p.fx - p.sx) * e + dirX * burst;
        const y = p.sy + (p.fy - p.sy) * e + dirY * burst;
        const size = cell * (0.86 + (1 - e) * 0.9) * (1 + out * p.k * 0.55);
        const scanned = scan > 0 && p.fy < lineY;
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate((1 - e) * 3 + out * p.k * 2);
        ctx.globalAlpha = clamp01(t * 8) * (1 - out);
        ctx.fillStyle = scanned ? FINAL_DARK : colorA;
        roundRectPath(-size / 2, -size / 2, size, size, Math.min(size * 0.22, cell * 0.3));
        ctx.fill();
        ctx.restore();
      }

      if (scan > 0 && scan < 1) {
        ctx.globalAlpha = 1;
        ctx.fillStyle = SCAN_COLOR;
        ctx.shadowColor = SCAN_COLOR;
        ctx.shadowBlur = Math.max(12, cell * 2.2);
        const beamH = Math.max(2.5, cell * 0.34);
        ctx.fillRect(qx - cell * 0.7, lineY - beamH / 2, n * cell + cell * 1.4, beamH);
        ctx.shadowBlur = 0;
      }

      if (t < DURATION_SECS) {
        raf = requestAnimationFrame(frame);
      } else {
        finish();
      }
    };
    raf = requestAnimationFrame(frame);

    return () => {
      finished = true;
      cancelAnimationFrame(raf);
    };
  }, [modules, moduleCount]);

  return (
    <>
      <canvas
        ref={canvasRef}
        className="qr-anim"
        aria-hidden="true"
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          onDoneRef.current();
        }}
      />
      <span className="sr-only" role="status">
        {t("qr.animating")}
      </span>
    </>
  );
}
