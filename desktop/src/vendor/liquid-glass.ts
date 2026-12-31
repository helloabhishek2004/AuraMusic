// The optics of Liquid Glass from freedesignmd (https://freedesignmd.com/components), MIT licence:
// how a rounded pane of glass bends what is behind it (Snell's law, index 1.5), and where its rim shines.
// Changed: each shape is drawn once and kept, and everything but the optics is left out.

const LUT_N = 512;
let LUT: { disp: Float32Array; nxy: Float32Array; nz: Float32Array } | null = null;

/** Convex squircle bevel, t: 0 at the rim → 1 where the slab becomes flat. */
const surface = (t: number) => Math.pow(1 - Math.pow(1 - t, 4), 0.25);
const surfaceSlope = (t: number) => {
  const tt = Math.min(Math.max(t, 1e-4), 1);
  return Math.pow(1 - tt, 3) * Math.pow(1 - Math.pow(1 - tt, 4), -0.75);
};

function lut() {
  if (LUT) return LUT;
  const disp = new Float32Array(LUT_N);
  const nxy = new Float32Array(LUT_N);
  const nz = new Float32Array(LUT_N);
  const IOR = 1.5;
  let max = 0;
  for (let i = 0; i < LUT_N; i++) {
    const t = i / (LUT_N - 1);
    const s = surfaceSlope(t);
    const theta = Math.atan(s); // angle of the surface normal from vertical
    const refr = Math.asin(Math.sin(theta) / IOR); // Snell
    const thickness = 0.55 + surface(t); // base slab + bevel height (in bezel units)
    const d = Math.tan(theta - refr) * thickness;
    disp[i] = d;
    max = Math.max(max, d);
    const l = Math.hypot(s, 1);
    nxy[i] = s / l;
    nz[i] = 1 / l;
  }
  for (let i = 0; i < LUT_N; i++) disp[i] /= max;
  LUT = { disp, nxy, nz };
  return LUT;
}

const sample = (arr: Float32Array, t: number) => {
  const f = Math.min(Math.max(t, 0), 1) * (LUT_N - 1);
  const i = Math.floor(f);
  const j = Math.min(i + 1, LUT_N - 1);
  return arr[i] + (arr[j] - arr[i]) * (f - i);
};

let canvas: HTMLCanvasElement | null = null;

export type GlassMaps = { disp: string; spec: string };
/** Drawn once for each shape. A page of switches shares one. */
const kept = new Map<string, GlassMaps>();
const MOST = 40;

/**
 * Builds the displacement map (R,G = dx,dy around 128) and the specular rim
 * image for a w×h rounded rect. Returns data URLs.
 */
export function renderGlassMaps(w: number, h: number, radius: number, bezel: number, dpr = 1): GlassMaps | null {
  const key = [w, h, radius, bezel, dpr].join();
  const known = kept.get(key);
  if (known) return known;
  const L = lut();
  if (!canvas) canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  const hw = w / 2;
  const hh = h / 2;
  const r = Math.min(radius, hw, hh);
  const rn = Math.min(Math.max(r, bezel), hw, hh); // inflated radius → crease-free normals

  const build = (scale: number, kind: "disp" | "spec") => {
    const mw = Math.max(2, Math.round(w * scale));
    const mh = Math.max(2, Math.round(h * scale));
    canvas!.width = mw;
    canvas!.height = mh;
    const img = ctx.createImageData(mw, mh);
    const data = img.data;
    // light from the top-left, a faint counter light from the bottom-right
    const l1x = -0.5, l1y = -0.72, l1z = 0.48;
    const l2x = 0.55, l2y = 0.7, l2z = 0.45;
    for (let j = 0; j < mh; j++) {
      const py = (j + 0.5) / scale - hh;
      const ay = Math.abs(py);
      for (let i = 0; i < mw; i++) {
        const px = (i + 0.5) / scale - hw;
        const ax = Math.abs(px);
        const o = (j * mw + i) * 4;
        // signed distance to the true rounded rect (negative inside)
        const qx = ax - hw + r;
        const qy = ay - hh + r;
        const dist = qx > 0 && qy > 0 ? Math.hypot(qx, qy) - r : Math.max(qx, qy) - r;
        const inside = -dist;
        if (kind === "disp") {
          data[o + 2] = 128;
          data[o + 3] = 255;
        }
        if (inside <= 0 || inside >= bezel) {
          if (kind === "disp") {
            data[o] = 128;
            data[o + 1] = 128;
          }
          continue;
        }
        const t = inside / bezel;
        // outward normal from the inflated rounded rect
        const nx0 = ax - hw + rn;
        const ny0 = ay - hh + rn;
        let nx: number, ny: number;
        if (nx0 > 0 && ny0 > 0) {
          const l = Math.hypot(nx0, ny0);
          nx = nx0 / l;
          ny = ny0 / l;
        } else if (nx0 > ny0) {
          nx = 1;
          ny = 0;
        } else {
          nx = 0;
          ny = 1;
        }
        if (px < 0) nx = -nx;
        if (py < 0) ny = -ny;
        if (kind === "disp") {
          const m = sample(L.disp, t);
          // sample inward: content near the rim is pulled from inside the slab
          data[o] = Math.round(128 - nx * m * 127);
          data[o + 1] = Math.round(128 - ny * m * 127);
        } else {
          const sxy = sample(L.nxy, t);
          const sz = sample(L.nz, t);
          const Nx = nx * sxy, Ny = ny * sxy, Nz = sz;
          const d1 = Math.max(0, Nx * l1x + Ny * l1y + Nz * l1z);
          const d2 = Math.max(0, Nx * l2x + Ny * l2y + Nz * l2z);
          const rim = Math.pow(sxy, 7); // grazing fresnel line right at the edge
          const a = Math.min(1, 0.95 * Math.pow(d1, 5) * sxy + 0.42 * Math.pow(d2, 5) * sxy + 0.22 * rim);
          data[o] = 255;
          data[o + 1] = 255;
          data[o + 2] = 255;
          data[o + 3] = Math.round(a * 255);
        }
      }
    }
    ctx.putImageData(img, 0, 0);
    return canvas!.toDataURL("image/png");
  };

  const base = Math.min(1, 520 / Math.max(w, h));
  const disp = build(base, "disp");
  const specScale = Math.min(Math.min(dpr, 2), 1100 / Math.max(w, h));
  const spec = build(specScale, "spec");
  const maps = { disp, spec };
  if (kept.size >= MOST) kept.delete(kept.keys().next().value!);
  kept.set(key, maps);
  return maps;
}
