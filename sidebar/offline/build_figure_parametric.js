/** File: build_figure_parametric.js | Purpose: Define front, side and back profiles for a clothed mannequin | Layer: Geometry | Domain: Offline styling | Deps: none */
// Rings contain [height from crown, half width, half depth, center X, center Z].
export function buildFigure(look, loft) {
    const skin = '#cf9371', hair = '#432e29', head = { head: true };
    const shirt = look.long ? look.dress : look.top;
    loft(skin, [[29, 9, 9], [51, 10, 10], [62, 23, 14]], head);
    loft(skin, [[4, 5, 7], [10, 16, 16], [21, 18, 19, 0, 2],
        [32, 16, 18, 0, 3], [41, 11, 13, 0, 6], [45, 4, 7, 0, 8]], head);
    loft(hair, [[0, 2, 3], [3, 11, 12], [10, 18, 19], [16, 20, 21],
        [22, 20, 19, 0, -3], [38, 19, 14, 0, -8], [60, 23, 11, 0, -16],
        [71, 17, 7, 0, -19], [77, 3, 2, 0, -20]], head);
    loft(skin, [[24, 1, 1, 0, 20], [31, 2.5, 3, 0, 21], [33, 1, 1, 0, 20]], head);
    loft('#914d42', [[36, 2, 1, 0, 20], [37, 4, 1.6, 0, 20], [39, 1, 1, 0, 19]], head);
    for (const side of [-1, 1]) {
        const limb = (color, rings, options) => loft(color,
            rings.map(([y, a, b, x, z]) => [y, a, b, side * x, z]), options);
        limb(hair, [[24, 1, 1, 7, 19], [25, 3, 1.8, 7, 19], [27, 1, 1, 7, 19]], head);
        limb(skin, [[66, 9, 10, 38], [99, 9, 10, 45], [130, 7, 8, 50, -3],
            [148, 8, 9, 53], [183, 5, 5, 58, 6], [191, 6, 7, 59, 7],
            [205, 4, 5, 60, 8], [209, 1, 2, 60, 8]]);
        const sleeve = [[58, 3, 5, 34], [64, 11, 14, 37], [76, 13, 15, 40], [102, 12, 13, 45]];
        if (look.coat) sleeve.push([134, 11, 12, 51, -3], [179, 8, 9, 58, 6]);
        limb(look.coat ? look.jacket : shirt, sleeve);
        limb(skin, [[155, 17, 21, 19], [252, 11, 13, 21, 2],
            [282, 12, 14, 22, -2], [342, 6, 7, 23], [363, 7, 8, 23]]);
        if (!look.long) limb(look.bottom, [[155, 20, 25, 18], [180, 20, 23, 19],
            [232, 16, 17, 21, 2], [258, 15, 16, 22, 2], [343, 14, 15, 23]], { pleats: 5 });
        limb(look.shoes, [[351, 8, 10, 23], [359, 10, 16, 23, 4],
            [365, 11, 24, 23, 11], [372, 12, 25, 23, 12]]);
        limb('#e8dece', [[371, 12, 25, 23, 12], [375, 12, 25, 23, 12]]);
    }
    loft(shirt, [[52, 13, 13], [59, 36, 19], [72, 38, 22],
        [90, 36, 26, 0, 3], [121, 29, 19], [145, 34, 23]]);
    if (look.long) {
        loft(look.dress, [[125, 31, 21], [161, 41, 29], [205, 48, 35],
            [280, 57, 44]], { pleats: 16 });
    } else {
        loft(look.bottom, [[133, 34, 24], [141, 35, 25], [158, 39, 28],
            [174, 37, 25], [183, 29, 18]]);
    }
    if (look.coat) loft(look.jacket, [[50, 16, 15], [60, 42, 24], [82, 42, 32, 0, 2],
        [125, 36, 27], [164, 45, 33], [195, 50, 38]], { gap: .27 });
}
