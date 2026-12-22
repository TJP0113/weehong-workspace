/* The part names already in use (kept when parts stopped coming from AutoCount).
   Used by the demo data and by the one-time import on the warehouse page of the real system. */
import { searchWords } from './searchWords';
import type { Part } from './types';

/** [code, name, spec, unit, position groups, category] */
export const SEED_PARTS: [string, string, string, string, string[], string][] = [
  ['TY-1100', 'Tyres', '10.00-20', '条', ['fb', 'lr'], 'Repair Wheel Brake'],
  ['TBN-0200', 'Tyres Bolt & Nut', 'M22', '套', ['fb', 'lr'], 'Repair Wheel Brake'],
  ['BD-0420', 'Brake Drum', 'Hino 300', '个', ['fb'], 'Repair Wheel Brake'],
  ['BS-2200', 'Brake Shoes / Disc Pad', 'Hino 300 系列', '套', ['fb'], 'Repair Wheel Brake'],
  ['BP-3100', 'Brake Pump', 'Hino 300 系列', '个', ['fb', 'lr'], 'Repair Wheel Brake'],
  ['BPS-3101', 'Brake Pump Seal', '通用型', '个', ['fb', 'lr'], 'Repair Wheel Brake'],
  ['WOS-0870', 'Wheel Oil Seal', '通用型', '个', ['fb', 'lr'], 'Repair Wheel Brake'],
  ['WB-6205', 'Wheel Bearing', '6205-2RS', '个', ['fb', 'lr'], 'Repair Wheel Brake'],
  ['BG-0001', 'Bearing Grease', '1 公斤', '罐', [], 'Repair Wheel Brake'],
  ['BMP-0700', 'Brake Master Pump / Booster', 'Hino 300 / 500', '个', [], 'Repair Wheel Brake'],
  ['BF-0010', 'Brake Fluid', 'DOT 3 · 1 公升', '瓶', [], 'Repair Wheel Brake'],
  ['CP-0300', 'Top / Low Clutch Pump', '通用型', '个', ['tl'], 'Repair'],
  ['CB-0310', 'Clutch Booster', 'Isuzu NPR', '个', [], 'Repair'],
  ['CC-0320', 'Clutch Cover / Plate / Bearing', 'Isuzu NPR', '套', [], 'Repair'],
  ['LS-1400', 'Leaf Spring', 'Isuzu NPR', '片', ['fb', 'lr'], 'Repair'],
  ['AB-0900', 'Absorber', 'Fuso Canter', '支', ['fb'], 'Repair'],
  ['TRE-0450', 'Tie Rod End', '通用型', '个', [], 'Repair'],
  ['RC-0050', 'Radiator Coolant', '4 公升', '瓶', [], '电器与冷却'],
  ['RH-0330', 'Radiator Hose', 'Scania P 系列', '条', ['tl'], '电器与冷却'],
  ['ST-0100', 'Starter', 'Hino 300', '个', [], '电器与冷却'],
  ['AL-0110', 'Alternator', 'Hino 300', '个', [], '电器与冷却'],
  ['BAT-N70', 'New Battery', 'N70', '个', [], '电器与冷却'],
  ['BT-0012', 'Battery Terminal', '铜质', '个', ['pn'], '电器与冷却'],
  ['OF-4471', 'Oil Filter', '通用型 M20', '个', [], 'Repair'],
  ['EO-1540', 'Engine Oil 15W-40', '18 公升装', '公升', [], 'Repair'],
];

export const seedPart = ([code, name, spec, unit, groups, category]: (typeof SEED_PARTS)[number]): Omit<Part, 'id'> => ({
  code, name, spec, unit, groups, category, nameLower: name.toLowerCase(), words: searchWords(name, code), hasPos: groups.length > 0,
});
