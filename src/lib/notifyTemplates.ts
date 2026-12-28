/* 通知内容范本：每种通知一则标题 + 内文，管理员在「设置 · 通知内容」改；没改的用这里的默认（和原本的文字一样）。
   {车牌} 这样的变数在发通知时换成资料；没有资料的变数会变空，多出来的「·」和空格会自动清掉。
   这个档案不依赖浏览器：后端 Worker（每日提醒）也 import 它，两边用同一份默认和同一个填写规则。 */

export interface NotifyText { title: string; body: string }
export type NotifyTemplates = Record<string, Partial<NotifyText>>;

export interface NotifyDef {
  key: string;
  group: '工作表' | '零件' | '租赁' | '验车' | '运输' | '每日提醒';
  label: string;
  /** 谁会收到（说明用） */
  to: string;
  vars: string[];
  title: string;
  body: string;
}

/** 变数和预览用的示范资料 */
export const NOTIFY_SAMPLE: Record<string, string> = {
  工作表号: 'JS2612-51', 车牌: 'WYM 9508', 顾客: 'TNG SUPPLIES SDN BHD', 车型: 'HINO XZU414', 操作的人: 'FLORENCE', 状态: '维修完成',
  原因: '刹车还有声', 紧急标记: '（紧急）', 零件: 'BRAKE PAD（前）、OIL FILTER', 零件进度: '零件都备好了', 项目: 'HEAD LAMP',
  订单号: 'RO-2026-031', 机械代号: 'EX-07', 机械名称: 'KOBELCO SK200', 新代号: 'EX-08', 日期: '22/12', 时间: '09:00',
  起: '01/01/2027', 止: '31/01/2027', 计费: '月', 行程号: 'T-0012', 行程标题: '送货到士乃', 地点数: '3', 开单提示: '在工作表开单',
  验车地点: 'PUSPAKOM 新山', 哪天: '明天', 保养方式: '派人到现场：士乃工地', 数量: '4', 事项: '张工作表待维修',
};

const W = ['工作表号', '车牌', '顾客', '车型'];
export const NOTIFY_DEFS: NotifyDef[] = [
  { key: 'ws.new', group: '工作表', label: '新工作表', to: '派到的维修员（没派工就所有维修员）', vars: W, title: '新工作表 {工作表号}', body: '{顾客} · {车牌}' },
  { key: 'ws.assigned', group: '工作表', label: '派工给你', to: '新派到的维修员', vars: [...W, '紧急标记'], title: '{工作表号} 派给你了{紧急标记}', body: '{顾客} · {车牌}' },
  { key: 'ws.repaired', group: '工作表', label: '维修完成，请检查', to: '管理员、货仓管理员', vars: [...W, '操作的人', '状态'], title: '{工作表号} 维修完成，请检查工作表', body: '{操作的人} 把状态改为「{状态}」· {顾客} {车牌}' },
  { key: 'ws.checked', group: '工作表', label: '检查完毕，可以开单', to: '文员', vars: [...W, '操作的人'], title: '{工作表号} 已检查完毕，可以开单', body: '{操作的人} 确认 · {顾客} {车牌}' },
  { key: 'ws.status', group: '工作表', label: '其他状态改变（轮到你处理）', to: '下一步负责的人', vars: [...W, '操作的人', '状态'], title: '{工作表号} 轮到你处理', body: '{操作的人} 把状态改为「{状态}」· {顾客} {车牌}' },
  { key: 'ws.returned', group: '工作表', label: '被退回', to: '维修员、货仓或文员', vars: [...W, '操作的人', '原因'], title: '{工作表号} 被退回', body: '{原因}' },
  { key: 'ws.urgent', group: '工作表', label: '标为紧急', to: '这张单的维修员、管理员', vars: [...W, '操作的人'], title: '紧急：{工作表号} {车牌}', body: '{操作的人} 标为紧急 · {顾客}' },
  { key: 'ws.lighting', group: '工作表', label: '检查后要换零件（CHECK LIGHTING）', to: '货仓管理员', vars: [...W, '项目'], title: '{工作表号} 需要更换零件', body: '{项目} 有坏的 · {车牌} · 请向维修员确认后加入零件并准备' },
  { key: 'parts.short', group: '零件', label: '零件不足，需要订货', to: '货仓管理员', vars: [...W, '零件'], title: '{工作表号} 零件不足，需要订货', body: '{零件} · {车牌} {顾客} · 备好后在工作表标为已备好' },
  { key: 'parts.ready', group: '零件', label: '零件已备好，请领取', to: '这张单的维修员', vars: [...W, '零件', '零件进度'], title: '{工作表号} 零件已备好，请到仓库领取', body: '{零件} · {零件进度}' },
  { key: 'rent.check', group: '租赁', label: '出租前检查', to: '委派的维修员（没委派就所有维修员）', vars: ['订单号', '机械代号', '机械名称', '顾客', '日期'], title: '{订单号} 出租前检查 {机械代号}', body: '{顾客} · {日期} 起' },
  { key: 'rent.needWs', group: '租赁', label: '要开出租前检查工作表', to: '货仓管理员', vars: ['订单号', '机械代号', '机械名称', '顾客'], title: '{订单号} 需要开出租前检查工作表', body: '{机械代号} {机械名称}' },
  { key: 'rent.ship', group: '租赁', label: '检查完成，开单并安排运输', to: '文员', vars: ['订单号', '机械代号', '机械名称', '顾客', '日期'], title: '{订单号} 检查完成，请开单并安排运输', body: '{机械代号} 交给 {顾客} · {日期}' },
  { key: 'rent.renew', group: '租赁', label: '续租，请开单', to: '文员', vars: ['机械代号', '机械名称', '顾客', '起', '止', '计费'], title: '{机械代号} 续租，请开单', body: '{顾客} · {起} → {止} · 按{计费}' },
  { key: 'rent.swap', group: '租赁', label: '换机', to: '文员', vars: ['机械代号', '新代号', '顾客', '原因'], title: '{机械代号} 换机为 {新代号}', body: '{顾客} · {原因}' },
  { key: 'insp.arrived', group: '验车', label: '车已送到厂', to: '货仓管理员', vars: ['车牌', '顾客', '日期'], title: '{车牌} 已送到厂，请开保养工作表', body: '{顾客} · {日期} 验车' },
  { key: 'insp.pass', group: '验车', label: '验车通过（给管理员）', to: '管理员', vars: ['车牌', '顾客', '操作的人'], title: '{车牌} 验车通过', body: '{顾客} · {操作的人}' },
  { key: 'insp.passInvoice', group: '验车', label: '验车通过，请开单', to: '文员', vars: ['车牌', '顾客', '开单提示'], title: '{车牌} 验车通过，请开单', body: '{顾客} · {开单提示}' },
  { key: 'insp.failBack', group: '验车', label: '验车不通过，退回原工作表', to: '货仓管理员', vars: ['车牌', '顾客', '工作表号', '原因'], title: '{车牌} 验车不通过，退回 {工作表号} 继续维修', body: '{原因} · 需要零件请在这张工作表准备' },
  { key: 'insp.failNew', group: '验车', label: '验车不通过，请开维修工作表', to: '货仓管理员', vars: ['车牌', '顾客', '原因'], title: '{车牌} 验车不通过，请开维修工作表', body: '{原因}' },
  { key: 'insp.fail', group: '验车', label: '验车不通过（给管理员）', to: '管理员', vars: ['车牌', '顾客', '原因'], title: '{车牌} 验车不通过', body: '{顾客} · {原因}' },
  { key: 'insp.renewed', group: '验车', label: '保险 / 路税已更新，请开单', to: '文员', vars: ['车牌', '顾客', '开单提示'], title: '{车牌} 保险 / 路税已更新，请开单', body: '{顾客} · {开单提示}' },
  { key: 'trip.new', group: '运输', label: '新行程', to: '司机', vars: ['行程号', '行程标题', '日期', '时间', '地点数'], title: '新行程 {行程号}：{行程标题}', body: '{日期} {时间} · 点开看路线' },
  { key: 'trip.resend', group: '运输', label: '再次通知行程', to: '司机', vars: ['行程号', '行程标题', '日期', '时间', '地点数'], title: '行程 {行程号}：{行程标题}', body: '{日期} {时间} · {地点数} 个地点 · 点开看路线' },
  { key: 'due.insp', group: '每日提醒', label: '今天验车（早上 8 点）', to: '文员', vars: ['车牌', '顾客', '验车地点'], title: '今天验车：{车牌}', body: '{顾客} · {验车地点}' },
  { key: 'due.maint', group: '每日提醒', label: '每月保养（早上 8 点）', to: '所有维修员', vars: ['机械代号', '机械名称', '哪天', '保养方式'], title: '{机械代号} {哪天}要每月保养', body: '{保养方式}' },
  { key: 'due.rentEnd', group: '每日提醒', label: '租期快到（早上 8 点）', to: '文员', vars: ['机械代号', '顾客', '哪天'], title: '{机械代号} 租期{哪天}到期', body: '{顾客} · 可问顾客是否续租' },
  { key: 'due.trip', group: '每日提醒', label: '今天的行程（早上 8 点）', to: '司机', vars: ['行程号', '行程标题', '地点数'], title: '今天的行程 {行程号}', body: '{地点数} 个地点 · 点开查看 Google Maps 路线' },
  { key: 'due.digest', group: '每日提醒', label: '早安摘要（早上 8 点）', to: '各角色', vars: ['数量', '事项'], title: '早安，今天有 {数量} {事项}', body: '点开看“我的工作”' },
];

const DEF = Object.fromEntries(NOTIFY_DEFS.map((d) => [d.key, d]));

/** 把 {变数} 换成资料，清掉因为没资料而多出来的「·」和空格。 */
export function fillNotify(tpl: string, vars: Record<string, string | number | null | undefined>) {
  return tpl
    .replace(/\{([^{}]+)\}/g, (_, k: string) => (vars[k] ?? '').toString().trim())
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/(\s*·\s*){2,}/g, ' · ')
    .replace(/^\s*·\s*|\s*·\s*$/g, '')
    .trim();
}

/** 这种通知现在用的范本（改过的用改过的，空的栏位用默认）。 */
export function notifyTemplate(key: string, saved?: NotifyTemplates): NotifyText {
  const d = DEF[key];
  const s = saved?.[key] || {};
  return { title: s.title?.trim() || d?.title || key, body: s.body?.trim() ? s.body : d?.body || '' };
}

export function renderNotify(key: string, vars: Record<string, string | number | null | undefined>, saved?: NotifyTemplates): NotifyText {
  const t = notifyTemplate(key, saved);
  return { title: fillNotify(t.title, vars) || fillNotify(DEF[key]?.title || key, vars), body: fillNotify(t.body, vars) };
}
