import { shade, type Palette } from './palette';
import type { Rng } from './rng';
import {
  createPiece,
  ellipse,
  path,
  place,
  polygon,
  rect,
  type Piece,
  type Shape,
} from './shapes';

/** Each builder draws one variation. Pieces are centred near x = 0 and stand on y = 0. */
type Builder = (rng: Rng, palette: Palette) => Piece;

const sofa: Builder = (rng, p) => {
  const seats = rng.int(2, 3);
  const seatW = rng.float(112, 128);
  const armW = rng.pick([22, 34, 46]);
  const leg = rng.pick([10, 22]);
  const seatH = rng.float(40, 48);
  const backH = rng.float(82, 112);
  const armH = seatH + rng.float(28, 46);
  const round = rng.pick([10, 20, 30]);
  const w = seats * seatW + 2 * armW;
  const h = leg + seatH + backH;
  const legColor = rng.chance(0.7) ? p.wood : p.metal;
  const shapes: Shape[] = [-w / 2 + armW / 2 - 5, w / 2 - armW / 2 - 5].map(
    (x) => rect(x, -leg - 4, 10, leg + 4, 3, legColor)
  );
  shapes.push(
    rect(
      -w / 2 + armW * 0.55,
      -h,
      w - armW * 1.1,
      h - leg - 10,
      round,
      shade(p.main, -0.05)
    )
  );
  const splitBack = rng.chance(0.6);
  for (let i = 0; i < seats; i++) {
    const x = -w / 2 + armW + i * seatW;
    if (splitBack) {
      shapes.push(
        rect(
          x + 2,
          -h + 9,
          seatW - 4,
          backH,
          Math.min(round, 18),
          shade(p.main, -0.015)
        )
      );
    }
    shapes.push(
      rect(
        x + 1,
        -leg - seatH - 9,
        seatW - 2,
        seatH * 0.62,
        10,
        shade(p.main, 0.045)
      )
    );
  }
  shapes.push(
    rect(
      -w / 2 + armW * 0.6,
      -leg - seatH * 0.55,
      w - armW * 1.2,
      seatH * 0.55,
      6,
      shade(p.main, -0.02)
    )
  );
  for (const x of [-w / 2, w / 2 - armW]) {
    shapes.push(
      rect(
        x,
        -leg - armH,
        armW,
        armH,
        Math.min(round, armW / 2),
        shade(p.main, 0.015)
      )
    );
  }
  const cushions = rng.int(0, 2);
  for (let i = 0; i < cushions; i++) {
    const side = i ? 1 : -1;
    const cushion = [rect(-25, -25, 50, 50, 12, i ? p.cream : p.accent)];
    if (rng.chance(0.5))
      cushion.push(rect(-25, -4, 50, 8, 0, i ? p.accent : p.cream));
    shapes.push(
      ...place(
        cushion,
        side * (w / 2 - armW - 30),
        -leg - seatH - 32,
        side * rng.float(6, 16)
      )
    );
  }
  return createPiece(shapes);
};

const bookshelf: Builder = (rng, p) => {
  const rows = rng.int(3, 5);
  const w = rng.float(170, 250);
  const rowH = rng.float(66, 80);
  const board = 10;
  const foot = rng.pick([0, 16]);
  const h = rows * (rowH + board) + board + foot;
  const painted = rng.chance(0.35);
  // Plain cream disappears into the wall, so a painted shelf is a step darker.
  const frame = painted ? shade(p.cream, -0.1) : p.wood;
  const shapes: Shape[] = foot
    ? [-w / 2 + 8, w / 2 - 20].map((x) =>
        rect(x, -foot - 3, 12, foot + 3, 2, shade(frame, -0.08))
      )
    : [];
  shapes.push(rect(-w / 2, -h, w, h - foot, rng.pick([2, 8]), frame));
  const bookColors = [
    p.main,
    p.accent,
    p.cream,
    shade(p.main, -0.14),
    shade(p.accent, -0.14),
    p.leaf,
  ];
  const end = w / 2 - board - 5;
  for (let row = 0; row < rows; row++) {
    const base = -foot - board - row * (rowH + board);
    shapes.push(
      rect(
        -w / 2 + board,
        base - rowH,
        w - 2 * board,
        rowH,
        2,
        shade(frame, painted ? -0.08 : -0.13)
      )
    );
    let x = -w / 2 + board + 5;
    while (x < end - 14) {
      const what = rng.float(0, 1);
      if (what < 0.72) {
        for (let n = rng.int(2, 5); n > 0 && x < end - 18; n--) {
          const bookW = rng.float(9, 17);
          const bookH = rng.float(rowH * 0.6, rowH * 0.88);
          const cover = rng.pick(bookColors);
          shapes.push(rect(x, base - bookH, bookW, bookH, 2, cover));
          if (rng.chance(0.4)) {
            shapes.push(
              rect(
                x,
                base - bookH + 7,
                bookW,
                4,
                0,
                shade(cover, cover.l > 0.8 ? -0.15 : 0.15)
              )
            );
          }
          x += bookW + 1.5;
        }
        x += rng.float(4, 12);
      } else if (what < 0.87 && x < end - 34) {
        const cx = x + 16;
        for (const turn of [-26, 0, 26]) {
          shapes.push(
            ...place(
              [ellipse(0, -13, 5.5, 14, shade(p.leaf, turn ? -0.03 : 0.04))],
              cx,
              base - 17,
              turn
            )
          );
        }
        shapes.push(
          polygon(
            [
              [cx - 11, base - 20],
              [cx + 11, base - 20],
              [cx + 8, base],
              [cx - 8, base],
            ],
            p.accent
          )
        );
        x += 38;
      } else {
        x += rng.float(14, 30);
      }
    }
  }
  return createPiece(shapes);
};

const lamp: Builder = (rng, p) => {
  const h = rng.float(230, 270);
  const shadeW = rng.float(72, 98);
  const shadeH = rng.float(50, 66);
  const topW = shadeW * rng.pick([0.45, 0.7, 1]);
  const cover = rng.pick([shade(p.cream, -0.04), p.accent]);
  const stand = rng.pick([p.wood, p.metal]);
  const neck = -h + shadeH;
  const shapes: Shape[] = rng.chance(0.4)
    ? [
        polygon(
          [
            [-3, neck],
            [-30, 0],
            [-23, 0],
            [2, neck + 14],
            [23, 0],
            [30, 0],
            [3, neck],
          ],
          stand
        ),
        rect(-3, neck - 6, 6, h - shadeH - 60, 2, stand),
      ]
    : [
        rect(-3.5, neck - 6, 7, h - shadeH + 2, 3, stand),
        rect(-26, -8, 52, 8, 4, stand),
      ];
  shapes.push(
    polygon(
      [
        [-topW / 2, -h],
        [topW / 2, -h],
        [shadeW / 2, neck],
        [-shadeW / 2, neck],
      ],
      cover
    ),
    rect(-shadeW / 2, neck - 6, shadeW, 6, 2, shade(cover, -0.09))
  );
  return createPiece(shapes, { x: 0, y: neck, r: 120 });
};

const sideTable: Builder = (rng, p) => {
  const w = rng.float(82, 104);
  const h = rng.float(82, 98);
  const legs = shade(p.wood, -0.05);
  const shapes: Shape[] = rng.chance(0.5)
    ? [
        rect(-5, -h + 6, 10, h - 8, 3, legs),
        rect(-w * 0.3, -8, w * 0.6, 8, 4, legs),
      ]
    : [-w / 2 + 8, w / 2 - 16].map((x) => rect(x, -h + 6, 8, h - 6, 3, legs));
  shapes.push(rect(-w / 2, -h, w, 11, 5, p.wood));
  if (rng.chance(0.5)) {
    shapes.push(
      ellipse(13, -h - 12, 8, 8, shade(p.accent, -0.1)),
      rect(-12, -h - 24, 24, 24, 5, p.accent)
    );
  } else {
    shapes.push(
      rect(-26, -h - 9, 52, 9, 2, p.main),
      rect(-22, -h - 18, 46, 9, 2, p.accent)
    );
  }
  return createPiece(shapes);
};

const plant: Builder = (rng, p) => {
  const potH = rng.float(48, 64);
  const potW = rng.float(56, 74);
  const leaves = rng.int(5, 7);
  const reach = rng.float(80, 120);
  const shapes: Shape[] = [];
  for (let i = 0; i < leaves; i++) {
    const turn = ((i - (leaves - 1) / 2) * 110) / (leaves - 1);
    const length = reach * (1 - Math.abs(turn) / 260);
    const b = rng.float(13, 19);
    const leaf = path(
      [
        ['M', 0, 0],
        ['C', b * 1.6, -length * 0.4, b, -length * 0.8, 0, -length],
        ['C', -b, -length * 0.8, -b * 1.6, -length * 0.4, 0, 0],
        ['Z'],
      ],
      shade(p.leaf, ((i % 3) - 1) * 0.05)
    );
    shapes.push(...place([leaf], 0, -potH + 6, turn));
  }
  shapes.push(
    polygon(
      [
        [-potW / 2, -potH],
        [potW / 2, -potH],
        [potW * 0.36, 0],
        [-potW * 0.36, 0],
      ],
      p.accent
    ),
    rect(-potW / 2, -potH, potW, 10, 3, shade(p.accent, -0.06))
  );
  return createPiece(shapes);
};

const catTree: Builder = (rng, p) => {
  const levels = rng.int(2, 3);
  const w = rng.float(110, 140);
  const post = rng.float(78, 96);
  const rope = shade(p.floor, -0.06);
  const shapes: Shape[] = [rect(-w / 2, -14, w, 14, 6, p.main)];
  let y = -14;
  for (let i = 0; i < levels; i++) {
    const x = i % 2 ? 16 : -16;
    shapes.push(rect(x - 9, y - post, 18, post + 2, 3, rope));
    for (let k = 8; k < post - 4; k += 8)
      shapes.push(rect(x - 9, y - k, 18, 2, 0, shade(rope, -0.1)));
    y -= post + 12;
    const top = i === levels - 1;
    const perchW = w * (top ? 0.72 : 0.62);
    shapes.push(
      rect(
        (top ? 0 : x) - perchW / 2,
        y,
        perchW,
        14,
        6,
        i % 2 ? p.accent : p.main
      )
    );
  }
  shapes.push(
    rect(w * 0.3, y + 13, 1.6, 26, 0, p.ink),
    ellipse(w * 0.3, y + 44, 7, 7, p.accent)
  );
  return createPiece(shapes);
};

const counter: Builder = (rng, p) => {
  const doors = rng.int(2, 3);
  const doorW = rng.float(84, 100);
  const w = doors * doorW + 20;
  const h = rng.float(150, 170);
  const cabinet = rng.pick([shade(p.cream, -0.1), p.main]);
  const shapes: Shape[] = [
    rect(-w / 2 + 8, -12, w - 16, 12, 0, shade(cabinet, -0.2)),
    rect(-w / 2 + 2, -h, w - 4, h - 10, 4, cabinet),
  ];
  for (let i = 0; i < doors; i++) {
    const x = -w / 2 + 10 + i * doorW;
    shapes.push(
      rect(x + 5, -h + 26, doorW - 10, h - 46, 5, shade(cabinet, 0.045)),
      ellipse(i % 2 ? x + 16 : x + doorW - 16, -h * 0.6, 4, 4, p.metal)
    );
  }
  shapes.push(rect(-w / 2 - 4, -h, w + 8, 14, 4, p.wood));
  const bowlX = rng.float(-w * 0.25, w * 0.25);
  shapes.push(
    ellipse(bowlX, -h - 17, 18, 6, shade(p.wood, -0.05)),
    polygon(
      [
        [bowlX - 25, -h - 17],
        [bowlX + 25, -h - 17],
        [bowlX + 18, -h],
        [bowlX - 18, -h],
      ],
      p.accent
    )
  );
  return createPiece(shapes);
};

const door: Builder = (rng, p) => {
  const w = 150;
  const h = 330;
  const leaf = rng.pick([p.wood, p.accent]);
  const panels = rng.int(1, 3);
  const panelH = (h - 9 - 16 * (panels + 1)) / panels;
  return createPiece([
    rect(-w / 2, -h, w, h, 3, shade(leaf, -0.12)),
    rect(-w / 2 + 9, -h + 9, w - 18, h - 9, 2, leaf),
    ...Array.from({ length: panels }, (_, i) =>
      rect(
        -w / 2 + 26,
        -h + 25 + i * (panelH + 16),
        w - 52,
        panelH,
        6,
        shade(leaf, -0.05)
      )
    ),
    ellipse(w / 2 - 19, -h * 0.45, 6, 6, p.cream),
  ]);
};

const SKY = { l: 0.88, c: 0.05, h: 230, css: 'oklch(0.88 0.05 230)' };
const CLOUD = { l: 0.98, c: 0.01, h: 230, css: 'oklch(0.98 0.01 230)' };
const LAWN = { l: 0.85, c: 0.07, h: 145, css: 'oklch(0.85 0.07 145)' };

const roomWindow: Builder = (rng, p) => {
  const w = rng.float(190, 260);
  const h = rng.float(150, 185);
  const frame = shade(p.cream, -0.12);
  const shapes: Shape[] = [
    rect(-w / 2, -h, w, h, rng.pick([4, 20]), frame),
    rect(-w / 2 + 9, -h + 9, w - 18, h - 18, 4, SKY),
    ellipse(-w * 0.18, -h * 0.62, 24, 9, CLOUD),
    ellipse(-w * 0.1, -h * 0.67, 17, 9, CLOUD),
    rect(-w / 2 + 9, -h * 0.3, w - 18, h * 0.3 - 9, 3, LAWN),
    rect(-3.5, -h + 9, 7, h - 18, 0, frame),
  ];
  if (rng.chance(0.5))
    shapes.push(rect(-w / 2 + 9, -h / 2 - 3, w - 18, 7, 0, frame));
  if (rng.chance(0.6)) {
    for (const side of [-1, 1]) {
      const outer = side * (w / 2 + 12);
      shapes.push(
        path(
          [
            ['M', outer, -h],
            ['L', side * w * 0.27, -h],
            ['Q', side * w * 0.32, -h * 0.35, side * (w / 2 - 6), -h * 0.2],
            ['L', side * (w / 2 - 6), 0],
            ['L', outer, 0],
            ['Z'],
          ],
          shade(p.accent, 0.06)
        )
      );
    }
    shapes.push(rect(-w / 2 - 18, -h - 6, w + 36, 8, 4, p.wood));
  }
  return createPiece(shapes);
};

const painting: Builder = (rng, p) => {
  const tall = rng.chance(0.5);
  const w = tall ? rng.float(82, 104) : rng.float(120, 170);
  const h = tall ? rng.float(110, 135) : rng.float(84, 108);
  const m = Math.min(w, h);
  const shapes: Shape[] = [
    rect(-w / 2, -h, w, h, 3, p.wood),
    rect(-w / 2 + 7, -h + 7, w - 14, h - 14, 1, p.cream),
  ];
  const subject = rng.pick(['hills', 'cat', 'shapes'] as const);
  if (subject === 'hills') {
    shapes.push(
      ellipse(m * 0.1, -h * 0.6, m * 0.2, m * 0.2, p.accent),
      path(
        [
          ['M', -w / 2 + 7, -7],
          ['L', -w / 2 + 7, -h * 0.35],
          ['Q', -w * 0.1, -h * 0.62, w * 0.12, -h * 0.3],
          ['Q', w * 0.3, -h * 0.12, w / 2 - 7, -h * 0.32],
          ['L', w / 2 - 7, -7],
          ['Z'],
        ],
        p.main
      )
    );
  } else if (subject === 'cat') {
    const u = m * 0.2;
    const y = -h * 0.42;
    shapes.push(
      polygon(
        [
          [-u, y],
          [-u * 0.9, y - u * 1.5],
          [-u * 0.3, y - u * 0.85],
          [u * 0.3, y - u * 0.85],
          [u * 0.9, y - u * 1.5],
          [u, y],
        ],
        p.ink
      ),
      ellipse(0, y, u * 1.05, u * 0.9, p.ink),
      ellipse(-u * 0.4, y - 2, 3, 3.6, p.cream),
      ellipse(u * 0.4, y - 2, 3, 3.6, p.cream)
    );
  } else {
    const slot = (w - 32) / 3;
    [p.main, p.accent, p.leaf].forEach((fill, i) => {
      const barH = (h - 30) * [0.5, 0.85, 0.65][i];
      shapes.push(
        rect(
          -w / 2 + 16 + i * slot,
          -14 - barH,
          slot - 4,
          barH,
          [0, 20, 8][i],
          fill
        )
      );
    });
  }
  return createPiece(shapes);
};

/** The rug is cut to fit the sofa, so it takes a width. */
export function createRug(rng: Rng, p: Palette, w: number): Piece {
  const h = 50;
  const shapes = [
    ellipse(0, -h / 2, w / 2, h / 2, shade(p.accent, -0.05)),
    ellipse(0, -h / 2, w / 2 - 9, h / 2 - 4, shade(p.accent, 0.06)),
  ];
  if (rng.chance(0.6)) {
    shapes.push(
      ellipse(0, -h / 2, w / 2 - 28, h / 2 - 10, p.cream),
      ellipse(0, -h / 2, w / 2 - 38, h / 2 - 13, shade(p.accent, 0.02))
    );
  }
  return createPiece(shapes);
}

export const PIECES = {
  sofa,
  bookshelf,
  lamp,
  'side table': sideTable,
  plant,
  'cat tree': catTree,
  counter,
  door,
  window: roomWindow,
  painting,
} satisfies Record<string, Builder>;

export type FurnitureKind = keyof typeof PIECES | 'rug';
