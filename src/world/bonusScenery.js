import { Color } from 'three';

// Each color starts at an authored room or landing along the route.
function scenery(id, bands, extraFloors = {}) {
  const prefix = 'bonus_' + id + '_';
  const ramp = bands.map(([, color]) => new Color(color));
  return {
    ground: prefix + 'floor', platform: prefix + 'deck', wall: prefix + 'wall', sky: prefix + 'sky',
    trackFloors: { inlay: prefix + 'inlay', ...extraFloors }, wallLayerSize: 3,
    terrainColorStarts: bands.map(([distance]) => distance),
    terrainColors: { ground: ramp, platform: ramp, wall: ramp, bank: ramp, inlay: ramp },
  };
}

export const BONUS_SCENERY = {
  ride: scenery('ride', [
    [0, 0xffebcc], [94, 0xd2e6ea], [130, 0xd1dcc0], [180, 0xe8d4bb],
    [251, 0xf8bc94], [295, 0xe8b2be], [379, 0xb6dfef], [419, 0xfbdda5], [447, 0xc6dbc5],
  ]),
  cave: scenery('cave', [
    [0, 0xc1cbe9], [34, 0x91d9c9], [120, 0xbeabf9], [135, 0x9bcffb],
    [180, 0xd7b2bf], [227, 0xb6e8a3], [270, 0x97cac6], [283, 0xdcc5b0], [319, 0xdca6f4], [359, 0xb1c6de],
  ]),
  g1: scenery('g1', [
    [0, 0xf8dec0], [36.5, 0xacdfab], [61, 0xe9b288], [86.5, 0xa5d6d1],
    [113, 0xeaca84], [147, 0xd6ae9f],
  ], { bank: 'bark_jungle_grass' }),
  g2: scenery('g2', [
    [0, 0xbdd5f5], [28.5, 0x9bdbc8], [53, 0xffcf91], [84, 0xc3a4e9],
    [114, 0xd8c9a6], [141, 0xa3d8e5], [169.5, 0xe5a299],
  ]),
  g3: {
    // Frame the washer and folded linens from the low landing cameras.
    skyHorizon: 0.46, skyYaw: -0.95,
    ...scenery('g3', [
      [0, 0xfbe3b9], [29.5, 0xabcce7], [57.6, 0xb1dcc4], [80, 0xe0afd0],
      [110, 0xf2c693], [144.5, 0xc8b6e6], [175.5, 0xb0d7d8],
    ]),
  },
};
