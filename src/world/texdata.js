/**
 * Scanned CC0 PBR texture data (Poly Haven) for the giant tree world.
 * Every image is embedded as a base64 WebP data URI so the game and the offline single-file build
 * never fetch anything at runtime. See docs/agent-b-notes.md for credits and sizes.
 *
 * The data lives in the split part files texdata-01.js .. texdata-78.js; this module joins them
 * into the single TEXDATA object used by scanned.js. A field split over several parts is stored
 * under "textureSet.field@n" keys and joined back together here.
 */
import { TEXDATA_PART_01 } from './texdata-01.js';
import { TEXDATA_PART_02 } from './texdata-02.js';
import { TEXDATA_PART_03 } from './texdata-03.js';
import { TEXDATA_PART_04 } from './texdata-04.js';
import { TEXDATA_PART_05 } from './texdata-05.js';
import { TEXDATA_PART_06 } from './texdata-06.js';
import { TEXDATA_PART_07 } from './texdata-07.js';
import { TEXDATA_PART_08 } from './texdata-08.js';
import { TEXDATA_PART_09 } from './texdata-09.js';
import { TEXDATA_PART_10 } from './texdata-10.js';
import { TEXDATA_PART_11 } from './texdata-11.js';
import { TEXDATA_PART_12 } from './texdata-12.js';
import { TEXDATA_PART_13 } from './texdata-13.js';
import { TEXDATA_PART_14 } from './texdata-14.js';
import { TEXDATA_PART_15 } from './texdata-15.js';
import { TEXDATA_PART_16 } from './texdata-16.js';
import { TEXDATA_PART_17 } from './texdata-17.js';
import { TEXDATA_PART_18 } from './texdata-18.js';
import { TEXDATA_PART_19 } from './texdata-19.js';
import { TEXDATA_PART_20 } from './texdata-20.js';
import { TEXDATA_PART_21 } from './texdata-21.js';
import { TEXDATA_PART_22 } from './texdata-22.js';
import { TEXDATA_PART_23 } from './texdata-23.js';
import { TEXDATA_PART_24 } from './texdata-24.js';
import { TEXDATA_PART_25 } from './texdata-25.js';
import { TEXDATA_PART_26 } from './texdata-26.js';
import { TEXDATA_PART_27 } from './texdata-27.js';
import { TEXDATA_PART_28 } from './texdata-28.js';
import { TEXDATA_PART_29 } from './texdata-29.js';
import { TEXDATA_PART_30 } from './texdata-30.js';
import { TEXDATA_PART_31 } from './texdata-31.js';
import { TEXDATA_PART_32 } from './texdata-32.js';
import { TEXDATA_PART_33 } from './texdata-33.js';
import { TEXDATA_PART_34 } from './texdata-34.js';
import { TEXDATA_PART_35 } from './texdata-35.js';
import { TEXDATA_PART_36 } from './texdata-36.js';
import { TEXDATA_PART_37 } from './texdata-37.js';
import { TEXDATA_PART_38 } from './texdata-38.js';
import { TEXDATA_PART_39 } from './texdata-39.js';
import { TEXDATA_PART_40 } from './texdata-40.js';
import { TEXDATA_PART_41 } from './texdata-41.js';
import { TEXDATA_PART_42 } from './texdata-42.js';
import { TEXDATA_PART_43 } from './texdata-43.js';
import { TEXDATA_PART_44 } from './texdata-44.js';
import { TEXDATA_PART_45 } from './texdata-45.js';
import { TEXDATA_PART_46 } from './texdata-46.js';
import { TEXDATA_PART_47 } from './texdata-47.js';
import { TEXDATA_PART_48 } from './texdata-48.js';
import { TEXDATA_PART_49 } from './texdata-49.js';
import { TEXDATA_PART_50 } from './texdata-50.js';
import { TEXDATA_PART_51 } from './texdata-51.js';
import { TEXDATA_PART_52 } from './texdata-52.js';
import { TEXDATA_PART_53 } from './texdata-53.js';
import { TEXDATA_PART_54 } from './texdata-54.js';
import { TEXDATA_PART_55 } from './texdata-55.js';
import { TEXDATA_PART_56 } from './texdata-56.js';
import { TEXDATA_PART_57 } from './texdata-57.js';
import { TEXDATA_PART_58 } from './texdata-58.js';
import { TEXDATA_PART_59 } from './texdata-59.js';
import { TEXDATA_PART_60 } from './texdata-60.js';
import { TEXDATA_PART_61 } from './texdata-61.js';
import { TEXDATA_PART_62 } from './texdata-62.js';
import { TEXDATA_PART_63 } from './texdata-63.js';
import { TEXDATA_PART_64 } from './texdata-64.js';
import { TEXDATA_PART_65 } from './texdata-65.js';
import { TEXDATA_PART_66 } from './texdata-66.js';
import { TEXDATA_PART_67 } from './texdata-67.js';
import { TEXDATA_PART_68 } from './texdata-68.js';
import { TEXDATA_PART_69 } from './texdata-69.js';
import { TEXDATA_PART_70 } from './texdata-70.js';
import { TEXDATA_PART_71 } from './texdata-71.js';
import { TEXDATA_PART_72 } from './texdata-72.js';
import { TEXDATA_PART_73 } from './texdata-73.js';
import { TEXDATA_PART_74 } from './texdata-74.js';
import { TEXDATA_PART_75 } from './texdata-75.js';
import { TEXDATA_PART_76 } from './texdata-76.js';
import { TEXDATA_PART_77 } from './texdata-77.js';
import { TEXDATA_PART_78 } from './texdata-78.js';

const TEXDATA = {};
const fragments = new Map();
for (const part of [
  TEXDATA_PART_01,
  TEXDATA_PART_02,
  TEXDATA_PART_03,
  TEXDATA_PART_04,
  TEXDATA_PART_05,
  TEXDATA_PART_06,
  TEXDATA_PART_07,
  TEXDATA_PART_08,
  TEXDATA_PART_09,
  TEXDATA_PART_10,
  TEXDATA_PART_11,
  TEXDATA_PART_12,
  TEXDATA_PART_13,
  TEXDATA_PART_14,
  TEXDATA_PART_15,
  TEXDATA_PART_16,
  TEXDATA_PART_17,
  TEXDATA_PART_18,
  TEXDATA_PART_19,
  TEXDATA_PART_20,
  TEXDATA_PART_21,
  TEXDATA_PART_22,
  TEXDATA_PART_23,
  TEXDATA_PART_24,
  TEXDATA_PART_25,
  TEXDATA_PART_26,
  TEXDATA_PART_27,
  TEXDATA_PART_28,
  TEXDATA_PART_29,
  TEXDATA_PART_30,
  TEXDATA_PART_31,
  TEXDATA_PART_32,
  TEXDATA_PART_33,
  TEXDATA_PART_34,
  TEXDATA_PART_35,
  TEXDATA_PART_36,
  TEXDATA_PART_37,
  TEXDATA_PART_38,
  TEXDATA_PART_39,
  TEXDATA_PART_40,
  TEXDATA_PART_41,
  TEXDATA_PART_42,
  TEXDATA_PART_43,
  TEXDATA_PART_44,
  TEXDATA_PART_45,
  TEXDATA_PART_46,
  TEXDATA_PART_47,
  TEXDATA_PART_48,
  TEXDATA_PART_49,
  TEXDATA_PART_50,
  TEXDATA_PART_51,
  TEXDATA_PART_52,
  TEXDATA_PART_53,
  TEXDATA_PART_54,
  TEXDATA_PART_55,
  TEXDATA_PART_56,
  TEXDATA_PART_57,
  TEXDATA_PART_58,
  TEXDATA_PART_59,
  TEXDATA_PART_60,
  TEXDATA_PART_61,
  TEXDATA_PART_62,
  TEXDATA_PART_63,
  TEXDATA_PART_64,
  TEXDATA_PART_65,
  TEXDATA_PART_66,
  TEXDATA_PART_67,
  TEXDATA_PART_68,
  TEXDATA_PART_69,
  TEXDATA_PART_70,
  TEXDATA_PART_71,
  TEXDATA_PART_72,
  TEXDATA_PART_73,
  TEXDATA_PART_74,
  TEXDATA_PART_75,
  TEXDATA_PART_76,
  TEXDATA_PART_77,
  TEXDATA_PART_78,
 ]) {
  for (const [key, value] of Object.entries(part)) {
    const at = key.indexOf('@');
    const id = at === -1 ? key : key.slice(0, at);
    let list = fragments.get(id);
    if (!list) fragments.set(id, (list = []));
    list.push(at === -1 ? value : [Number(key.slice(at + 1)), value]);
  }
}
for (const [id, list] of fragments) {
  const dot = id.indexOf('.');
  const name = id.slice(0, dot);
  const field = id.slice(dot + 1);
  let value = list[0];
  if (typeof value !== 'string') {
    value = list.sort((a, b) => a[0] - b[0]).map((x) => x[1]).join('');
  }
  TEXDATA[name] = Object.assign(TEXDATA[name] || {}, { [field]: value });
}

export { TEXDATA };
