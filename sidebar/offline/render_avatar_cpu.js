/** File: render_avatar_cpu.js | Purpose: Orthographic software renderer for elliptical lofts | Layer: Rendering | Domain: Offline styling | Deps: Canvas 2D */
import { buildFigure } from './build_figure_parametric.js';

const buffers = new WeakMap();

// Each horizontal slice intersects the camera rays in an ellipse. Solve for its
// front surface in camera space, then depth-test against the other body parts.
export function renderAvatarCPU(canvas, look, degrees) {
    const ctx = canvas.getContext('2d', { alpha: false });
    const { width, height } = canvas;
    let frame = buffers.get(canvas);
    if (!frame || frame.image.width !== width || frame.image.height !== height) {
        frame = { image: ctx.createImageData(width, height), depth: new Float32Array(width * height) };
        buffers.set(canvas, frame);
    }
    const { image, depth } = frame;
    const pixels = image.data;
    const angle = degrees * Math.PI / 180;
    const c = Math.cos(angle), s = Math.sin(angle);
    const scale = height / 432;
    const base = Math.round(scale * 410);
    const sy = scale * look.height / 100;
    const sx = scale * look.body / 100;
    const origin = base - 375 * sy;
    for (let i = 0; i < pixels.length; i += 4) {
        pixels[i] = 243; pixels[i + 1] = 238; pixels[i + 2] = 231; pixels[i + 3] = 255;
    }
    depth.fill(-Infinity);
    function loft(color, rings, options = {}) {
        const { head = false, gap = 0, pleats = 0 } = options;
        const unit = head ? scale : sx;
        const rgb = parseInt(color.slice(1), 16);
        const red = rgb >> 16, green = rgb >> 8 & 255, blue = rgb & 255;
        for (let k = 1; k < rings.length; k++) {
            const [y0, a0, b0, x0 = 0, z0 = 0] = rings[k - 1];
            const [y1, a1, b1, x1 = 0, z1 = 0] = rings[k];
            const start = origin + y0 * sy, end = origin + y1 * sy;
            const slope = (b1 - b0) * unit / (end - start);
            for (let y = Math.max(0, Math.ceil(start)); y < Math.min(height, end); y++) {
                const t = (y - start) / (end - start);
                const a = Math.max(.01, (a0 + (a1 - a0) * t) * unit);
                const b = Math.max(.01, (b0 + (b1 - b0) * t) * unit);
                const x = (x0 + (x1 - x0) * t) * unit;
                const z = (z0 + (z1 - z0) * t) * unit;
                const center = width / 2 + x * c + z * s;
                const distance = z * c - x * s;
                const r2 = a * a * c * c + b * b * s * s;
                const radius = Math.sqrt(r2);
                const shear = (b * b - a * a) * s * c / r2;
                const span = a * b / radius;
                for (let u = Math.max(0, Math.ceil(center - radius)); u <= Math.min(width - 1, center + radius); u++) {
                    const dx = u - center;
                    const front = Math.sqrt(Math.max(0, 1 - dx * dx / r2));
                    const dz = shear * dx + span * front;
                    const i = y * width + u;
                    if (distance + dz <= depth[i]) continue;
                    const localX = (dx * c - dz * s) / a;
                    const localZ = (dx * s + dz * c) / b;
                    if (gap && localZ > 0 && Math.abs(localX) < gap) continue;
                    depth[i] = distance + dz;
                    const nx = localX * c / a + localZ * s / b;
                    const nz = localZ * c / b - localX * s / a;
                    const up = slope / b;
                    const diffuse = (-.52 * nx + .73 * nz + .44 * up) / Math.hypot(nx, nz, up);
                    const texture = pleats ? .055 * Math.cos(pleats * Math.atan2(localX, localZ)) : 0;
                    const light = .69 + .39 * Math.max(0, diffuse) + texture;
                    const j = i * 4;
                    pixels[j] = red * light; pixels[j + 1] = green * light; pixels[j + 2] = blue * light;
                }
            }
        }
    }
    buildFigure(look, loft);
    ctx.putImageData(image, 0, 0);
    ctx.fillStyle = '#62453420';
    ctx.beginPath();
    ctx.ellipse(width / 2, base + scale, 62 * scale, 5 * scale, 0, 0, Math.PI * 2);
    ctx.fill();
}
