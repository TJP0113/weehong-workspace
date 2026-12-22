// 默认零件清单（来自 ITEM.docx）。每种工作表类型对应几组；在工作表里勾选后加入零件清单（状态：待料）。
// specs：每一组只能选一个（例如机油 4L / 5L / 18L）；pos：位置，可多选，每个位置各加一行。
import type { Part, WorksheetType } from './types';

/** kind 'service'：服务 / 工作项目（例如洗车、喷漆、检查线路），勾选后加入维修事项，不进零件清单 */
export interface TplItem { key: string; name: string; kind?: 'service'; specs?: string[][]; pos?: string[]; hint?: string; /** 仓库自己新增的零件 */ code?: string; unit?: string }
export interface TplGroup { key: string; name: string; items: TplItem[] }

const LR = ['LH', 'RH'];
const FR = ['FRONT', 'REAR'];
const FRLR = ['FRONT LH', 'FRONT RH', 'REAR LH', 'REAR RH'];

const sv = (g: string, name: string): TplItem => ({ key: `${g}:${name}`, name, kind: 'service' });
const it = (g: string, name: string, o: Partial<Omit<TplItem, 'name'>> = {}): TplItem => ({ key: `${g}:${name}`, name, ...o });

const S = 'services';
const W = 'wheelbrake';
const R = 'repair';
const I = 'inspection';
const L = 'lighting';

export const TPL_GROUPS: TplGroup[] = [
  { key: S, name: 'SERVICES', items: [
    it(S, 'AIR FILTER'), it(S, 'OIL FILTER'), it(S, 'FUEL FILTER'),
    it(S, 'ENGINE OIL', { specs: [['4L', '5L', '18L', '32L']] }),
    it(S, 'GEAR OIL 80W90'), it(S, 'GEAR OIL 140'), it(S, 'BATTERY WATER'), it(S, 'GREASING'),
    it(S, 'POWER STEERING FLUID'),
    it(S, 'TRANSMISSION OIL', { specs: [['ATF', 'CVT', 'DEXRON']] }),
    it(S, 'HYDRAULIC OIL'), it(S, 'ENGINE FLUSH'), it(S, 'FUEL SYSTEM CLEANER'), it(S, 'DIESEL SYSTEM CLEANER'),
  ] },
  { key: W, name: 'REPAIR WHEEL BRAKE', items: [
    it(W, 'NEW TYRE', { pos: FRLR }), it(W, 'TYRE TUBE'), it(W, 'TYRE FLAP'), it(W, 'BRAKE DRUM'),
    it(W, 'BRAKE SHOES / LINING', { pos: FR }), it(W, 'DISC PAD', { pos: FR }),
    it(W, 'BRAKE PUMP', { pos: FRLR }), it(W, 'WHEEL OIL SEAL', { pos: FRLR }), it(W, 'WHEEL BEARING', { pos: FRLR }),
    it(W, 'BEARING GREASE'), it(W, 'BRAKE MASTER PUMP'), it(W, 'BRAKE BOOSTER'), it(W, 'BRAKE FLUID'),
  ] },
  { key: R, name: 'REPAIR', items: [
    it(R, 'TOP CLUTCH PUMP'), it(R, 'LOW CLUTCH PUMP'), it(R, 'CLUTCH COVER'), it(R, 'CLUTCH PLATE'), it(R, 'CLUTCH BEARING'),
    it(R, 'HANDBRAKE SHOES'), it(R, 'HANDBRAKE CABLE'), it(R, 'LONGSHAFT MOUNTING'), it(R, 'EXHAUST GASKET'), it(R, 'EXHAUST PIPE'),
    it(R, 'ABSORBER', { pos: FR }), it(R, 'DRAG LINK'),
    it(R, 'TIE ROD END', { hint: 'MUST WHEEL ALIGNMENT' }),
    it(R, 'KING PIN', { hint: 'MUST PRESS IN & OUT KING PIN' }),
    sv(R, 'FLUSHING, PRESSURE TEST, REPAIR LEAKS ON RADIATOR'),
    it(R, 'RADIATOR (NEW)'), it(R, 'RADIATOR CAP'), it(R, 'RADIATOR COOLANT'), it(R, 'TOP RADIATOR HOSE'), it(R, 'LOW RADIATOR HOSE'),
    it(R, 'BY PASS HOSE'), it(R, 'HOSE'), it(R, 'BELT'), it(R, 'CABLE'),
    it(R, 'ALTERNATOR (NEW)'), sv(R, 'CHECK ALTERNATOR WIRING'), it(R, 'STARTER (NEW)'), sv(R, 'CHECK STARTER WIRING'),
    it(R, 'BATTERY (NEW)'), it(R, 'BATTERY TERMINAL', { pos: ['+', '-'] }),
  ] },
  { key: I, name: 'INSPECTION', items: [
    sv(I, 'WASH COMPLETE'), sv(I, 'BODY PAINTING'), sv(I, 'CHASSIS PAINTING'),
    it(I, 'STICKER', { specs: [['VC600', 'VC450', 'VC300']] }),
    it(I, 'STICKER', { key: `${I}:STICKER 70/80`, specs: [['70/80', '80/90']] }),
    it(I, 'NUMBER PLATE', { pos: FR }),
    it(I, 'MUDFLAP', { pos: FRLR }), it(I, 'MUDGUARD'), it(I, 'MUDGUARD PLASTIC', { pos: LR }),
    it(I, 'FOOTSTEP', { pos: LR }), it(I, 'PEDAL PAD'), it(I, 'CARPET'), it(I, 'SIDE MIRROR', { pos: LR }),
    it(I, 'DOOR HANDLE', { pos: ['LH INNER', 'LH OUTER', 'RH INNER', 'RH OUTER'] }),
    it(I, 'WINDOW HANDLE', { pos: LR }), it(I, 'WINDOW REGULATOR GEAR', { pos: LR }),
    it(I, 'WIPER'), it(I, 'WIPER ARM'), it(I, 'WIPER LINK'), it(I, 'WIPER MOTOR'),
  ] },
  { key: L, name: 'CHECK LIGHTING', items: [
    it(L, 'NUMBER PLATE LAMP'),
    it(L, 'SIGNAL LAMP', { specs: [['COVER', 'ASSY']], pos: LR }),
    it(L, 'BRAKE LAMP', { specs: [['COVER', 'ASSY']], pos: LR }),
    it(L, 'BULB', { specs: [['12V', '24V']] }),
    it(L, 'HEAD LAMP BULB', { specs: [['H1', 'H3', 'H4', 'H7', 'H11'], ['12V', '24V']] }),
    it(L, 'SEALED BEAM', { specs: [['12V', '24V']] }),
    it(L, 'LED SIDE LAMP', { specs: [['1"', '2"'], ['RED', 'WHITE', 'YELLOW']] }),
    it(L, 'LED LAMP 27 (BACK TO BACK)'), it(L, 'FUSE'),
    it(L, 'HORN', { specs: [['12V', '24V']] }),
  ] },
];

/** 每种工作表类型用哪几组 */
export const TYPE_GROUPS: Record<WorksheetType, string[]> = {
  service: [S],
  prerental: [S],
  maintenance: [S],
  repair: [R],
  inspection: [I],
  lighting: [L],
  wheelbrake: [W],
};

export const tplGroupsFor = (types: WorksheetType[]) => {
  const keys = [...new Set(types.flatMap((t) => TYPE_GROUPS[t] || []))];
  return TPL_GROUPS.filter((g) => keys.includes(g.key));
};

/** 规格选好后的零件名称，例如 ENGINE OIL 5L、HEAD LAMP BULB H4 24V */
export const tplName = (item: TplItem, specs: string[]) => [item.name, ...specs.filter(Boolean)].join(' ');

/** 常用单位（UOM）的默认值；仓库可以在「仓库 · 常用单位」自己增减（settings/uoms） */
export const DEFAULT_UOMS = ['PC', 'SET', 'TIN', 'LTR', 'CAN', 'LENGTH'];

/** 零件分类 = 默认清单的组名（大写比较），选了分类的零件会出现在那一组 */
export const catKey = (s?: string) => (s || '').trim().toUpperCase();
export const TPL_CATEGORIES = TPL_GROUPS.map((g) => g.name);

/** 仓库在「仓库 · 默认清单规格」改过的规格（item key → 规格组）；没改的照用上面的默认 */
export type SpecOverrides = Record<string, string[][]>;
export const cleanSpecs = (specs: string[][]) => specs.map((o) => [...new Set(o.map((v) => v.trim().toUpperCase()).filter(Boolean))]).filter((o) => o.length);
export function withSpecs(groups: TplGroup[], over: SpecOverrides): TplGroup[] {
  if (!Object.keys(over).length) return groups;
  return groups.map((g) => ({ ...g, items: g.items.map((it) => {
    if (!(it.key in over)) return it;
    const specs = cleanSpecs(over[it.key] || []);
    return { ...it, specs: specs.length ? specs : undefined };
  }) }));
}

/** 把仓库新增、有分类的零件放进对应的组（名字和清单里已有的重复就不再加） */
export function withCustomParts(groups: TplGroup[], parts: Part[]): TplGroup[] {
  return groups.map((g) => {
    const have = new Set(g.items.map((it) => catKey(it.name)));
    const extra = parts
      .filter((p) => catKey(p.category) === g.name && !have.has(catKey(p.name)))
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((p): TplItem => ({ key: `${g.key}:part:${p.id}`, name: p.name.toUpperCase(), code: p.code, unit: p.unit, hint: p.spec || undefined }));
    return extra.length ? { ...g, items: [...g.items, ...extra] } : g;
  });
}

/** CHECK LIGHTING 和 REPAIR WHEEL BRAKE 现在是工作表类型（不再自动加成维修事项）。
 *  选了这两个类型，默认清单就列出对应的零件，坏的由货仓处理。 */
export const LIGHTING_GROUP = L;
export const checkEntriesFor = (_types: WorksheetType[]): { text: string; tpl: string }[] => [];
