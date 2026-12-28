/* The vehicle / machine pictures (public/vehicles, transparent backgrounds; t/ = small versions for the picker).
   A worksheet stores the picked key in `vehicleType`; without one, the picture is guessed from the model name
   (machines) or a medium box truck is shown (vehicles with a plate). */

export interface VehicleDef { k: string; label: string; group: '车辆' | '机械'; w: number; h: number; words?: RegExp }

export const VEHICLES: VehicleDef[] = [
  { k: 'box-s', label: '箱型货车 · 短', group: '车辆', w: 1385, h: 777 },
  { k: 'box-m', label: '箱型货车', group: '车辆', w: 1400, h: 621 },
  { k: 'box-l', label: '箱型货车 · 长', group: '车辆', w: 1400, h: 567 },
  { k: 'box-xl', label: '箱型货车 · 三轴', group: '车辆', w: 1400, h: 567 },
  { k: 'reefer', label: '冷冻货车', group: '车辆', w: 1400, h: 673, words: /冷冻|冷藏|reefer|refriger/i },
  { k: 'curtain', label: '帆布货车', group: '车辆', w: 1400, h: 557, words: /帆布|curtain/i },
  { k: 'curtain-l', label: '帆布货车 · 大', group: '车辆', w: 1400, h: 626 },
  { k: 'flatbed', label: '平板货车', group: '车辆', w: 1400, h: 583, words: /平板|flatbed|cargo/i },
  { k: 'kargo-s', label: 'Kargo Am 货车 · 1–2.5 吨', group: '车辆', w: 1400, h: 686 },
  { k: 'kargo', label: 'Kargo Am 货车 · 3 吨', group: '车辆', w: 1400, h: 491, words: /kargo|general cargo/i },
  { k: 'crane', label: '吊车货车', group: '车辆', w: 1400, h: 684, words: /吊车|crane|hiab|unic|palfinger/i },
  { k: 'crane-l', label: '吊车货车 · 三轴', group: '车辆', w: 1223, h: 728 },
  { k: 'tipper', label: '翻斗车', group: '车辆', w: 1400, h: 646, words: /翻斗|tipper|dump/i },
  { k: 'hooklift', label: '钩臂车（Hooklift）', group: '车辆', w: 1400, h: 696, words: /钩臂|勾臂|hook ?-?lift|arm ?-?roll/i },
  { k: 'aerial', label: '高空作业车', group: '车辆', w: 1400, h: 705, words: /高空|aerial|skylift|bucket/i },
  { k: 'prime', label: '拖车头', group: '车辆', w: 1400, h: 861, words: /拖车头|prime ?mover|tractor head/i },
  { k: 'container', label: '拖车 + 货柜', group: '车辆', w: 1400, h: 392, words: /货柜|container|trailer/i },
  { k: 'van', label: '厢型车', group: '车辆', w: 1400, h: 606, words: /\bvan\b|厢型|hiace|transit|urvan/i },
  { k: 'pickup', label: '皮卡', group: '车辆', w: 1400, h: 506, words: /皮卡|pick ?up|hilux|ranger|navara|triton|d-max/i },
  { k: 'excavator', label: '挖掘机', group: '机械', w: 1400, h: 709, words: /挖|excavator|\bPC\d|\bSK\d|\bEC\d|\bZX\d/i },
  { k: 'forklift', label: '叉车（柴油）', group: '机械', w: 1400, h: 717, words: /叉车|forklift|\bFD\d/i },
  { k: 'forklift-gas', label: '叉车（燃气）', group: '机械', w: 1400, h: 762, words: /\bFG\d|LPG|燃气/i },
  { k: 'telehandler', label: '伸缩臂叉装机', group: '机械', w: 1400, h: 727, words: /伸缩臂|telehandler|manitou|\bMT\d/i },
  { k: 'skidsteer', label: '滑移装载机', group: '机械', w: 1386, h: 831, words: /滑移|skid ?steer|bobcat/i },
  { k: 'generator', label: '发电机', group: '机械', w: 1397, h: 900, words: /发电|generator|genset|\bkva\b/i },
  { k: 'lighttower', label: '照明灯塔', group: '机械', w: 788, h: 900, words: /照明|light ?tower|floodlight/i },
];

export const vehicleDef = (k?: string) => VEHICLES.find((v) => v.k === k);
export const vehicleImg = (k: string, small = false) => `/vehicles/${small ? 't/' : ''}${k}.webp`;

/** Best guess from the model / machine name (more specific kinds first, e.g. LPG forklift before forklift). */
export function guessVehicle(text: string): string {
  const order = ['forklift-gas', 'telehandler', 'reefer', 'hooklift', 'crane', 'aerial', 'tipper', 'container', 'prime', 'curtain', 'kargo', 'flatbed', 'van', 'pickup', 'skidsteer', 'excavator', 'forklift', 'generator', 'lighttower'];
  for (const k of order) if (vehicleDef(k)?.words?.test(text)) return k;
  return '';
}

/** The picture for a worksheet: the one picked, else a guess from the model, else a box truck for plated vehicles.
 *  Machines with nothing to go on get no picture rather than a wrong one. */
export function vehicleFor(w: { vehicleType?: string; model?: string; plate?: string; machineCode?: string }): VehicleDef | undefined {
  return vehicleDef(w.vehicleType) || vehicleDef(guessVehicle(`${w.model || ''} ${w.machineCode || ''}`)) || (w.plate && !w.machineCode ? vehicleDef('box-m') : undefined);
}
