// Which pictures go on the 1v1 to 4v4 boxes in Exhibition, so they match the game you chose.

import type { ModeId } from '../sim/modes.ts';

// YOUR SPOT: a look-up table. It works like a dictionary in Python: the game you chose is on the left, and the place its
// pictures show is on the right. The places are:
//   grass    the normal field           beach    sand, palm trees and a beach ball
//   court    a wooden indoor floor      city     neon lights at night
// Hoops is done: it says court. Volleyball and Floor Break still say grass. Which place should each of them have?
// Change only the word between the quote marks.
const PLACE: Record<ModeId, string> = {
  soccer: 'grass',
  homing: 'homing', // the grass field too, with the curving ball
  hoops: 'court',
  volleyball: 'beach',
  floor: 'city',
};

// Look up the place, then add the size. In Python this would be: PLACE[mode] + "-" + ...
// sizePic('soccer', 2) gives 'grass-2v2', and the picture is game/public/modes/grass-2v2.webp.
export const sizePic = (mode: ModeId, size: number): string => `${PLACE[mode]}-${size}v${size}`;
