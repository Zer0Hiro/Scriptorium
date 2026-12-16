// Where everything stands on the desk. The same numbers are in CLAUDE.md ("Scene layout"); the
// preview reads them from here. Position is the object's origin in world metres, rotY in degrees.
export const LAYOUT = [
  { name: 'desk', pos: [0, 0, 0] },
  { name: 'parchment', pos: [0, 0, 0] },
  { name: 'paperweights', pos: [0, 0, 0] },
  { name: 'lamp', pos: [-0.33, 0, -0.06] },
  { name: 'lamp-chimney', pos: [-0.33, 0, -0.06] },
  { name: 'inkwell', pos: [0.3, 0, -0.19] },
  { name: 'quill', pos: [0, 0, 0] }, // moves
  // interactive
  { name: 'seal', pos: [0.3, 0, 0.172], rotY: -14 },
  { name: 'seal-impression', pos: [0, 0, 0] }, // moved to the parchment's seal_spot, hidden until sealed
  { name: 'coffer', pos: [0.3, 0, -0.05], rotY: -8 },
  { name: 'brazier', pos: [-0.262, 0, -0.225] },
  { name: 'candle', pos: [0.335, 0, 0.068] },
  { name: 'cup', pos: [0.212, 0, -0.215], rotY: -90 }, // it tips toward -X, along the top edge of the page
  // clutter
  { name: 'mat', pos: [-0.365, 0, 0.205], rotY: 7 },
  { name: 'books', pos: [-0.05, 0, -0.335], rotY: 4 },
  { name: 'lens', pos: [0.385, 0.004, 0.232], rotY: -35 },
  { name: 'scroll', pos: [0.155, 0, -0.295], rotY: 22 },
  { name: 'keys', pos: [-0.228, 0, 0.03], rotY: -62 },
  { name: 'snuffer', pos: [0.425, 0, -0.07], rotY: 100 },
  { name: 'papers', pos: [0.45, 0, 0.27], rotY: -17 },
];
// The inbox: copies of letter.glb in a loose pile on the mat. Offsets from LETTERS.pos.
export const LETTERS = {
  pos: [-0.315, 0.004, 0.155],
  pile: [ // [dx, dz, rotY degrees]; letter k lies at height k * 0.0042
    [0, 0, 12], [0.012, -0.008, -9], [-0.006, 0.006, 24], [0.008, 0.01, -3], [-0.01, -0.004, 15],
  ],
  rise: 0.0042,
};
export const INTERACTIVE = ['seal', 'letters', 'candle', 'coffer', 'cup', 'brazier']; // focus order after the editor
