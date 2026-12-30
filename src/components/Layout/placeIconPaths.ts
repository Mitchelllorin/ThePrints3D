/**
 * PLACE ICONS — every item in the Place column drawn as its plan symbol, the way
 * it reads on a print, in the rail's thin monochrome line.
 *
 * The column used emoji: a brown door for Door, Suite and Closet alike, the same
 * yellow-lamp sofa for Sofa and Armchair, a log for the coffee table. Colour
 * blobs of three different art styles down a column of thin marks, and on camera
 * it read as a toy. A framer reads plan symbols every day, so the icons are the
 * symbols: a door is its leaf and swing, a window three lines in the wall, a
 * stove four burners.
 *
 * Data only, so the test can check that every tray item has one. Drawn on a
 * 24 x 24 box by PlaceIcon.
 */
export type IconShape =
  | { d: string; dash?: string; fill?: number }
  | { rect: [number, number, number, number, number?]; dash?: string; fill?: number }
  | { circle: [number, number, number]; dash?: string; fill?: number }
  | { ellipse: [number, number, number, number]; fill?: number }

const DOOR_SWING: IconShape[] = [{ d: 'M2 20h3M20 20h2' }, { d: 'M5 20V5' }, { d: 'M5 5A15 15 0 0 1 20 20', dash: '1.6 1.6' }]

export const PLACE_ICONS: Record<string, IconShape[]> = {
  // ── doors and windows ──
  door: DOOR_SWING,
  'suite-entry-door': [{ d: 'M2 20h3M20 20h2' }, { rect: [4, 5, 2.2, 15], fill: 0.45 }, { d: 'M6.2 5A13.8 13.8 0 0 1 20 20', dash: '1.6 1.6' }],
  // A glazed leaf: the frame drawn round the glass, on its swing.
  'balcony-door': [{ d: 'M2 20h3M20 20h2' }, { d: 'M4 20V5h2.6v15' }, { d: 'M6.6 5A13.4 13.4 0 0 1 20 20', dash: '1.6 1.6' }],
  'patio-door': [{ d: 'M2 12h2.5M19.5 12h2.5' }, { d: 'M4.5 10.2h9' }, { d: 'M10.5 13.8h9' }, { d: 'M4.5 9v2.4M19.5 12.6V15' }],
  'closet-door': [{ d: 'M2 18h2M20 18h2' }, { d: 'M4 18l4-6 4 6 4-6 4 6' }],
  window: [{ d: 'M2 8.5v7M22 8.5v7' }, { d: 'M2 10h20M2 12h20M2 14h20' }],
  // ── living ──
  sofa: [{ rect: [3, 7.5, 18, 10, 1.5] }, { d: 'M5.5 10.5h13M5.5 10.5v7M18.5 10.5v7' }],
  armchair: [{ rect: [6, 6.5, 12, 11, 1.5] }, { d: 'M8.5 9.5h7M8.5 9.5v8M15.5 9.5v8' }],
  chair: [{ rect: [7, 9, 10, 9, 1] }, { d: 'M7 6.5h10' }],
  'coffee-table': [{ rect: [4, 8.5, 16, 7, 2.5] }],
  tv: [{ rect: [3, 10, 18, 2.6, 0.6], fill: 0.35 }, { d: 'M9 16h6M12 12.6V16' }],
  bookshelf: [{ rect: [3, 9, 18, 6] }, { d: 'M7.5 9v6M12 9v6M16.5 9v6' }],
  desk: [{ rect: [3, 5.5, 18, 9, 0.6] }, { rect: [9, 16.5, 6, 4.5, 1] }],
  'dining-table': [{ rect: [5, 8, 14, 8, 1] }, { d: 'M7 5.2h3M14 5.2h3M7 18.8h3M14 18.8h3' }],
  // ── bedroom ──
  'bed-double': [{ rect: [4, 3, 16, 18, 1] }, { rect: [6, 5, 5, 3, 0.8] }, { rect: [13, 5, 5, 3, 0.8] }, { d: 'M4 10h16' }],
  'bed-single': [{ rect: [7, 3, 10, 18, 1] }, { rect: [9, 5, 6, 3, 0.8] }, { d: 'M7 10h10' }],
  nightstand: [{ rect: [6.5, 6.5, 11, 11, 1] }, { circle: [12, 12, 2.4] }],
  dresser: [{ rect: [3, 8, 18, 8, 0.6] }, { d: 'M9 8v8M15 8v8' }],
  wardrobe: [{ rect: [3, 7, 18, 10, 0.6] }, { d: 'M4.5 12h15', dash: '1.4 1.4' }],
  // ── kitchen ──
  'kitchen-counter': [{ rect: [2, 8.5, 20, 7] }, { d: 'M2 11h20', dash: '1.6 1.4' }],
  'base-cabinet': [{ rect: [5.5, 5.5, 13, 13, 0.6] }, { d: 'M12 5.5v13M10.4 11v2M13.6 11v2' }],
  'upper-cabinet': [{ rect: [5.5, 5.5, 13, 13, 0.6], dash: '1.8 1.4' }, { d: 'M5.5 5.5l13 13', dash: '1.8 1.4' }],
  'tall-cabinet': [{ rect: [6.5, 4, 11, 16, 0.6] }, { d: 'M6.5 4l11 16M17.5 4l-11 16' }],
  refrigerator: [{ rect: [5, 4, 14, 16, 1.2] }, { d: 'M5 9h14M16 11.5v4' }],
  stove: [{ rect: [4, 4, 16, 16, 1] }, { circle: [9, 9, 2.2] }, { circle: [15, 9, 2.2] }, { circle: [9, 15, 2.2] }, { circle: [15, 15, 2.2] }],
  'range-hood': [{ d: 'M4 7h16l-3 10H7z', dash: '1.8 1.4' }, { d: 'M10 12h4' }],
  dishwasher: [{ rect: [5, 5, 14, 14, 1] }, { d: 'M5 8.5h14' }, { circle: [12, 13.5, 2.6] }],
  'kitchen-sink': [{ rect: [3, 6, 18, 12, 1.5] }, { rect: [5, 8, 6.2, 8, 1.2] }, { rect: [12.8, 8, 6.2, 8, 1.2] }],
  // ── bath and laundry ──
  toilet: [{ rect: [7, 3, 10, 4, 1] }, { ellipse: [12, 14, 4.5, 6] }],
  bathtub: [{ rect: [2, 6, 20, 12, 2] }, { rect: [4, 8, 16, 8, 3.5] }, { circle: [6.6, 12, 0.9], fill: 1 }],
  shower: [{ rect: [4, 4, 16, 16, 0.6] }, { d: 'M4 4l16 16M20 4 4 20' }, { circle: [12, 12, 1.4], fill: 1 }],
  'bathroom-sink': [{ rect: [3, 7, 18, 10, 0.8] }, { ellipse: [12, 12, 4.2, 3] }],
  washer: [{ rect: [5, 5, 14, 14, 1] }, { circle: [12, 12.8, 4] }],
  dryer: [{ rect: [5, 5, 14, 14, 1] }, { circle: [12, 12.8, 4], dash: '1.6 1.3' }],
  'stacked-washer-dryer': [{ rect: [6, 2.5, 12, 9, 1] }, { rect: [6, 12.5, 12, 9, 1] }, { circle: [12, 7, 2.6], dash: '1.4 1.2' }, { circle: [12, 17, 2.6] }],
  'water-heater': [{ circle: [12, 12, 7.5] }, { circle: [12, 12, 2.2] }],
  // ── building ──
  stairs: [{ rect: [6.5, 3, 11, 18, 0.4] }, { d: 'M6.5 6.6h11M6.5 10.2h11M6.5 13.8h11M6.5 17.4h11' }, { d: 'M12 19V5M10 7l2-2 2 2' }],
  'front-entry': [{ d: 'M4 20V10.5L12 4l8 6.5V20' }, { d: 'M10 20v-5.5h4V20' }],
  elevator: [{ rect: [5, 4, 14, 16, 0.6] }, { d: 'M12 4v16' }, { d: 'M8.5 14V9.6M7 11.1l1.5-1.5 1.5 1.5M15.5 10v4.4M14 12.9l1.5 1.5 1.5-1.5' }],
  'parkade-entrance': [{ d: 'M2 17h3M19 17h3' }, { rect: [5, 13.5, 14, 3.5], dash: '1.8 1.4' }, { d: 'M5 9.5v7.5M19 9.5v7.5' }],
  'parkade-ramp': [{ rect: [6.5, 2.5, 11, 19, 0.4] }, { d: 'M9 8.5l3 3 3-3M9 13.5l3 3 3-3' }],
  // ── trades: the symbols on an electrical or mechanical sheet ──
  // Plumbing: the stack as a pipe in section (circle and its centre), the
  // water heater as it was.
  'drain-stack': [{ circle: [12, 12, 5.5] }, { circle: [12, 12, 1.6], fill: 1 }, { d: 'M12 2.5v4M12 17.5v4' }],
  // Electrical: a receptacle is a circle with two lines through it; GFCI the
  // same with a bar under; a switch is an S; a light a circle with an X; a
  // recessed light a circle in a circle; the panel a box half filled.
  'duplex-outlet': [{ circle: [12, 12, 5] }, { d: 'M10 6v12M14 6v12' }, { d: 'M12 17v4' }],
  'gfci-outlet': [{ circle: [12, 11, 5] }, { d: 'M10 5v12M14 5v12' }, { d: 'M7 20h10' }],
  switch: [{ d: 'M15.5 7.5c-.8-1.6-2.2-2.5-3.8-2.5-2 0-3.5 1.3-3.5 3 0 4 7.5 2.7 7.5 7 0 1.9-1.6 3.5-3.8 3.5-1.8 0-3.3-1-4-2.7' }],
  'ceiling-light': [{ circle: [12, 12, 6.5] }, { d: 'M7.4 7.4l9.2 9.2M16.6 7.4l-9.2 9.2' }],
  'recessed-light': [{ circle: [12, 12, 7] }, { circle: [12, 12, 3.4], dash: '1.4 1.2' }],
  'exhaust-fan': [{ rect: [5, 5, 14, 14, 1] }, { d: 'M12 12c0-3 1.5-4.5 3-4.5M12 12c3 0 4.5 1.5 4.5 3M12 12c0 3-1.5 4.5-3 4.5M12 12c-3 0-4.5-1.5-4.5-3' }],
  'panel-box': [{ rect: [5, 8, 14, 8, 0.6] }, { d: 'M5 16l14-8L19 16z', fill: 0.8 }],
  'device-box': [{ rect: [8.5, 7, 7, 10, 0.8] }, { circle: [12, 9.5, 0.7], fill: 1 }, { circle: [12, 14.5, 0.7], fill: 1 }],
  'junction-box': [{ rect: [6.5, 6.5, 11, 11, 0.8] }, { d: 'M13.5 9.5v4.2c0 1.2-.8 1.8-1.8 1.8s-1.7-.6-1.7-1.6' }],
  'light-box': [{ d: 'M9 5h6l4 4v6l-4 4H9l-4-4V9z' }, { circle: [12, 12, 1], fill: 1 }],
  // HVAC: the furnace as equipment (a box with its X), a supply register as
  // its grille slats with the arrow out, the return as a grid.
  furnace: [{ rect: [4, 5, 16, 14, 0.8] }, { d: 'M4 5l16 14M20 5 4 19' }],
  'supply-register': [{ rect: [3, 8.5, 18, 7, 0.6] }, { d: 'M6 10.5v3M9 10.5v3M12 10.5v3M15 10.5v3M18 10.5v3' }, { d: 'M12 8.5V4M10 6l2-2 2 2' }],
  'return-grille': [{ rect: [4, 6, 16, 12, 0.6] }, { d: 'M4 10h16M4 14h16M9.3 6v12M14.7 6v12' }],
}

/** A plain box, for an item that is not in the list (never a tray item). */
export const FALLBACK_ICON: IconShape[] = [{ rect: [5, 5, 14, 14, 1] }]

export function hasPlaceIcon(type: string): boolean {
  return Object.prototype.hasOwnProperty.call(PLACE_ICONS, type)
}
