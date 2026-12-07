import { Color } from 'three';

// Each color starts at an authored room or landing along the route.
function scenery(id, bands) {
  const prefix = 'bonus_' + id + '_';
  const ramp = bands.map(([, color]) => new Color(color));
  return {
    ground: prefix + 'floor', platform: prefix + 'deck', wall: prefix + 'wall', sky: prefix + 'sky',
    trackFloors: { inlay: prefix + 'inlay' }, wallLayerSize: 3,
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
};
