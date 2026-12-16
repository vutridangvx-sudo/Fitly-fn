/** File: draw_avatar_front.js | Purpose: Render a clothed front-view fashion illustration on demand | Layer: UI | Domain: Offline styling | Deps: Canvas 2D */
export function drawAvatar(canvas, look) {
    const ctx = canvas.getContext('2d', { alpha: false });
    ctx.fillStyle = '#f3eee7';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.save();
    ctx.scale(canvas.width / 240, canvas.height / 432);
    ctx.translate(120, 412);

    function shape(d, color, edge = 'rgba(49,32,24,.23)') {
        const path = new Path2D(d);
        ctx.fillStyle = color;
        ctx.fill(path);
        ctx.lineWidth = .85;
        ctx.strokeStyle = edge;
        ctx.stroke(path);
    }
    function fabric(d, color) {
        const gradient = ctx.createLinearGradient(-60, 0, 60, 0);
        gradient.addColorStop(0, '#0002');
        gradient.addColorStop(.35, '#fff2');
        gradient.addColorStop(.62, '#fff0');
        gradient.addColorStop(1, '#0003');
        shape(d, color);
        shape(d, gradient, 'transparent');
    }
    function pair(draw) {
        ctx.save();
        draw();
        ctx.scale(-1, 1);
        draw();
        ctx.restore();
    }

    shape('M-78 0a78 7 0 1 0 156 0a78 7 0 1 0 -156 0', '#dbd2c6', 'transparent');
    ctx.scale(1, look.height / 100);
    ctx.translate(0, -376);
    const skin = '#c58b67';
    const hair = '#392925';
    const shade = '#0002';
    const seam = '#fff4';

    // Hair, neck and face remain proportionate when changing the body width.
    shape('M-22 64 Q-27 38 -21 21 C-18 -6 19 -6 22 22 L25 65Z', hair);
    shape('M-10 36 L-11 52 L-29 62 Q0 91 29 62 L11 52 L10 36Z', skin);
    shape('M-10 39 L10 39 L10 49 Q1 55 -10 44Z', shade, 'transparent');
    shape('M-18 20 Q-16 3 0 6 Q19 6 18 23 Q16 41 4 46 Q0 48 -4 46 Q-17 40 -18 20', skin);
    shape('M-20 27 Q-26 1 0 1 Q22 0 21 28 Q15 20 11 11 Q-1 23 -20 27', hair);
    pair(() => shape('M5 28 Q9 26 12 28 Q8 30 5 28', hair, 'transparent'));
    shape('M-4 38 Q0 39 4 38 Q0 42 -4 38', '#914f44', 'transparent');

    ctx.scale(look.body / 100, 1);
    pair(() => {
        shape('M35 64 Q46 62 49 82 L57 136 L64 187 Q70 206 62 212 L55 197 L53 202 L51 196 L52 184 L39 136 L29 89Z', skin);
        shape('M4 177 L36 176 L31 267 L29 356 L14 356 L10 268Z', skin);
        fabric('M13 352 L30 352 Q33 360 45 365 Q52 371 45 375 L11 375 Q8 362 13 352Z', look.shoes);
        shape('M10 370 Q30 372 48 369 L47 375 L11 375Z', '#ede5d9');
    });
    const shirt = 'M-14 52 Q0 69 14 52 L39 61 Q47 64 52 101 L35 106 L32 93 L29 126 L35 155 Q0 164 -35 155 L-29 126 L-32 93 L-35 106 L-52 101 Q-47 64 -39 61Z';
    if (look.long) {
        fabric('M-30 121 L30 121 Q45 155 56 282 Q0 298 -56 282 Q-45 155 -30 121Z', look.dress);
        pair(() => shape('M17 144 L39 285 L26 287Z', shade, 'transparent'));
        fabric(shirt, look.dress);
        shape('M-31 125 Q0 131 31 125 L32 132 Q0 138 -32 132Z', shade);
    } else {
        fabric(shirt, look.top);
        fabric('M-33 138 Q0 143 33 138 Q45 160 39 217 L36 348 L8 348 L0 191 L-8 348 L-36 348 L-39 217 Q-45 160 -33 138Z', look.bottom);
        shape('M-34 138 Q0 142 34 138 L37 149 Q0 153 -37 149Z', shade);
        pair(() => {
            shape('M19 151 Q27 162 38 165 L38 167 Q26 164 19 151', seam, 'transparent');
            shape('M20 188 L25 346 L19 346Z', shade, 'transparent');
        });
    }
    if (look.coat) pair(() => {
        fabric('M11 50 L43 60 Q51 64 55 104 L65 177 L50 180 L36 107 L44 197 L10 194 L7 113Z', look.jacket);
        shape('M12 50 L27 61 L21 73 L29 76 L8 119Z', seam);
        shape('M16 154 L38 150 L38 155 L16 159Z', shade);
    });
    ctx.restore();
}
