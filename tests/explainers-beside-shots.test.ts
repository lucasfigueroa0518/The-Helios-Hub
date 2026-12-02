/**
 * Blend frames side by side (2026-12-02): shots.js besideShots draws the lens picture in the left
 * pane of a split and the flat concept in the right one. scene-fit fits each shot's subject inside
 * the left pane, the framing checks measure the lens picture against its pane (layout-checks.mjs
 * pictureRect), and the fill counts both pictures over the whole frame. Offline.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

async function kit() {
  await import('../explainers/world-kit/try.mjs'); // registers the CDN stub
  const shots: any = await import('../explainers/world-kit/shots.js');
  const lens: any = await import('../explainers/world-kit/lens.js');
  const layout: any = await import('../explainers/world-kit/layout.js');
  const fit: any = await import('../explainers/world-kit/scene-fit.js');
  const LC: any = await import('../explainers/world-kit/layout-checks.mjs');
  return { shots, lens, layout, fit, LC };
}

const CAM = { pos: [0, -600, 120], target: [0, 0, 60], fov: 40 };
const rect = '<rect width="1" height="1"/>';
function thing(lens: any, P: any, id: string, x: number, y: number, w = 80, h = 80) {
  return { id, at: [x, y, h / 2], svg: lens.entity(P, id, [x - w / 2, y - w / 2, 0], [w, w, h], rect) };
}

test('besideShots: the subject is fitted whole inside the left pane; the checks measure that pane', async () => {
  const { shots, lens, layout, fit, LC } = await kit();
  const S = layout.split({ axis: 'x' });
  const list = [{ at: 0, kind: 'medium', camera: CAM, subject: 'box', cast: ['box'], place: 'lab' }];
  const scene = {
    ground: 'room',
    shots: list,
    draw: (t: number) => shots.besideShots(t, list, {
      // far right of the camera's view: in the whole frame it would sit inside the right pane
      left: (shot: any, local: number, _i: number, { P }: any) => lens.render(P, { items: [thing(lens, P, 'box', 160, 0)], shot, local }),
      right: (_shot: any, _local: number, _i: number, { pane }: any) => `<rect x="${pane.safe.x0}" y="${pane.safe.y0}" width="200" height="200" fill="#123"/>`,
    }),
  };
  const svg = String(fit.prepareScene(scene, { duration: 2 }).draw(1));
  const box = lens.framedBoxes(svg).find((b: any) => b.who === 'box')?.box;
  assert.ok(box, 'the subject is drawn');
  const L = S.left.safe;
  assert.ok(box[0] >= L.x0 - 2 && box[2] <= L.x1 + 2 && box[1] >= L.y0 - 2 && box[3] <= L.y1 + 2, `box ${box.map(Math.round)} inside the left pane's safe ${JSON.stringify(L)}`);
  assert.match(svg, /data-pane="left"[^>]*data-pane-box=/);
  assert.deepEqual(LC.pictureRect(svg), [S.left.rect.x0, S.left.rect.y0, S.left.rect.x1, S.left.rect.y1]);
  // the fill: lens things in their pane plus the flat pieces beside it; a flat piece inside the lens pane is not counted
  const share = (els: number[][]) => LC.contentShare(svg, { framedOf: lens.framedBoxes, scanOf: () => ({ elements: els.map((b) => ({ box: b, opacity: 1 })) }) });
  const lensOnly = share([]);
  assert.ok(lensOnly > 0);
  assert.ok(share([[S.right.safe.x0, 700, S.right.safe.x0 + 200, 900]]) > lensOnly);
  assert.equal(share([[L.x0 + 10, 700, L.x0 + 90, 780]]), lensOnly);
  // a whole-frame lens picture is measured against the frame
  const whole = String(shots.shotFrame(1, list, (shot: any, local: number, _i: number, { P }: any) => [lens.render(P, { items: [thing(lens, P, 'box', 0, 0)], shot, local })]));
  assert.deepEqual(LC.pictureRect(whole), [0, 0, 1080, 1920]);
});

test('scene-fit never takes a framing that loses the subject: the frame keeps it in view', async () => {
  const { shots, lens, fit } = await kit();
  // a cast thing cut by the left edge: sliding the picture to clear it must not slide the subject out
  const list = [{ at: 0, kind: 'medium', camera: CAM, subject: 'box', cast: ['box', 'crate'], place: 'lab', fit: false }];
  const scene = {
    ground: 'room',
    shots: list,
    draw: (t: number) => shots.besideShots(t, list, {
      left: (shot: any, local: number, _i: number, { P }: any) => lens.render(P, { items: [thing(lens, P, 'box', 40, 0), thing(lens, P, 'crate', -150, 0, 120, 120)], shot, local }),
      right: () => '',
    }),
  };
  const ready = fit.prepareScene(scene, { duration: 2 });
  for (const t of [0.3, 1, 1.7]) assert.ok(lens.framedBoxes(String(ready.draw(t))).some((b: any) => b.who === 'box'), `the subject is in the picture at ${t}s`);
});
