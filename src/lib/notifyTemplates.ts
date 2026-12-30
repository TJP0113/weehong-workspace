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

/** 变数和预览用的示范资料。人打的资料（原因、行程、地点）用英文，哪种语言的画面看都不会夹中文；系统的字写中文，由翻译处理 */
export const NOTIFY_SAMPLE: Record<string, string> = {
  工作表号: 'JS2612-51', 车牌: 'WYM 9508', 顾客: 'TNG SUPPLIES SDN BHD', 车型: 'HINO XZU414', 操作的人: 'FLORENCE', 状态: '维修完成',
  原因: 'BRAKE STILL NOISY', 紧急标记: '（紧急）', 零件: 'BRAKE PAD（前）、OIL FILTER', 零件进度: '零件都备好了', 项目: 'HEAD LAMP',
  订单号: 'RO-2026-031', 机械代号: 'EX-07', 机械名称: 'KOBELCO SK200', 新代号: 'EX-08', 日期: '22/12', 时间: '09:00',
  起: '01/01/2027', 止: '31/01/2027', 计费: '月', 行程号: 'T-0012', 行程标题: 'DELIVERY TO SENAI', 地点数: '3', 开单提示: '在工作表开单',
  验车地点: 'PUSPAKOM JOHOR BAHRU', 天数: '8', 哪天: '明天', 保养方式: '派人到现场：SENAI SITE', 数量: '4', 事项: '张工作表待维修',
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
  { key: 'parts.ready', group: '零件', label: '零件已备好，请领取', to: '这张单的维修员', vars: [...W, '零件', '零件进度'], title: '{工作表号} 零件已备好，请到货仓领取', body: '{零件} · {零件进度}' },
  { key: 'rent.check', group: '租赁', label: '出租前检查', to: '委派的维修员（没委派就所有维修员）', vars: ['订单号', '机械代号', '机械名称', '顾客', '日期'], title: '{订单号} 出租前检查 {机械代号}', body: '{顾客} · {日期} 起' },
  { key: 'rent.needWs', group: '租赁', label: '要开出租前检查工作表', to: '货仓管理员', vars: ['订单号', '机械代号', '机械名称', '顾客'], title: '{订单号} 需要开出租前检查工作表', body: '{机械代号} {机械名称}' },
  { key: 'rent.ship', group: '租赁', label: '检查完成，开单并安排运输', to: '文员', vars: ['订单号', '机械代号', '机械名称', '顾客', '日期'], title: '{订单号} 检查完成，请开单并安排运输', body: '{机械代号} 交给 {顾客} · {日期}' },
  { key: 'rent.renew', group: '租赁', label: '续租，请开单', to: '文员', vars: ['机械代号', '机械名称', '顾客', '起', '止', '计费'], title: '{机械代号} 续租，请开单', body: '{顾客} · {起} → {止} · 按{计费}' },
  { key: 'rent.swap', group: '租赁', label: '换机', to: '文员', vars: ['机械代号', '新代号', '顾客', '原因'], title: '{机械代号} 换机为 {新代号}', body: '{顾客} · {原因}' },
  { key: 'rent.edit', group: '租赁', label: '租赁订单有修改', to: '文员、委派的维修员', vars: ['订单号', '机械代号', '机械名称', '顾客', '日期'], title: '{订单号} 租赁订单有修改', body: '{机械代号} · {顾客} · {日期} 起' },
  { key: 'rent.cancel', group: '租赁', label: '租赁订单取消', to: '文员、货仓管理员、委派的维修员', vars: ['订单号', '机械代号', '顾客', '原因'], title: '{订单号} 租赁订单已取消', body: '{机械代号} · {顾客} · {原因}' },
  { key: 'insp.arrived', group: '验车', label: '车已送到厂', to: '货仓管理员', vars: ['车牌', '顾客', '日期'], title: '{车牌} 已送到厂，请开保养工作表', body: '{顾客} · {日期} 验车' },
  { key: 'insp.pass', group: '验车', label: '验车通过（给管理员）', to: '管理员', vars: ['车牌', '顾客', '操作的人'], title: '{车牌} 验车通过', body: '{顾客} · {操作的人}' },
  { key: 'insp.passInvoice', group: '验车', label: '验车通过，请开单', to: '文员', vars: ['车牌', '顾客', '开单提示'], title: '{车牌} 验车通过，请开单', body: '{顾客} · {开单提示}' },
  { key: 'insp.failBack', group: '验车', label: '验车不通过，退回原工作表', to: '货仓管理员', vars: ['车牌', '顾客', '工作表号', '原因'], title: '{车牌} 验车不通过，退回 {工作表号} 继续维修', body: '{原因} · 需要零件请在这张工作表准备' },
  { key: 'insp.failNew', group: '验车', label: '验车不通过，请开维修工作表', to: '货仓管理员', vars: ['车牌', '顾客', '原因'], title: '{车牌} 验车不通过，请开维修工作表', body: '{原因}' },
  { key: 'insp.fail', group: '验车', label: '验车不通过（给管理员）', to: '管理员', vars: ['车牌', '顾客', '原因'], title: '{车牌} 验车不通过', body: '{顾客} · {原因}' },
  { key: 'insp.renewed', group: '验车', label: '保险 / 路税已更新，请开单', to: '文员', vars: ['车牌', '顾客', '开单提示'], title: '{车牌} 保险 / 路税已更新，请开单', body: '{顾客} · {开单提示}' },
  { key: 'insp.tiNoTax', group: '验车', label: 'TrustInsure 办好保险，路税还没办', to: '文员', vars: ['车牌', '顾客'], title: '{车牌} 保险已更新，路税还没办', body: '{顾客} · 请向 TrustInsure 确认路税' },
  { key: 'insp.tiLost', group: '验车', label: 'TrustInsure 没有办成', to: '文员', vars: ['车牌', '顾客', '原因'], title: '{车牌} TrustInsure 没有办成保险', body: '{顾客} · {原因}' },
  { key: 'trip.new', group: '运输', label: '新行程', to: '司机', vars: ['行程号', '行程标题', '日期', '时间', '地点数'], title: '新行程 {行程号}：{行程标题}', body: '{日期} {时间} · 点开看路线' },
  { key: 'trip.resend', group: '运输', label: '再次通知行程', to: '司机', vars: ['行程号', '行程标题', '日期', '时间', '地点数'], title: '行程 {行程号}：{行程标题}', body: '{日期} {时间} · {地点数} 个地点 · 点开看路线' },
  { key: 'trip.edit', group: '运输', label: '行程有更改', to: '司机', vars: ['行程号', '行程标题', '日期', '时间', '地点数'], title: '行程有更改 {行程号}：{行程标题}', body: '{日期} {时间} · {地点数} 个地点 · 点开看路线' },
  { key: 'trip.cancel', group: '运输', label: '行程取消或改派', to: '原本的司机', vars: ['行程号', '行程标题', '日期', '时间'], title: '不用去了：{行程号} {行程标题}', body: '{日期} {时间} · 行程已取消或改派给别人' },
  { key: 'due.insp', group: '每日提醒', label: '今天验车（早上 8 点）', to: '文员', vars: ['车牌', '顾客', '验车地点'], title: '今天验车：{车牌}', body: '{顾客} · {验车地点}' },
  { key: 'due.maint', group: '每日提醒', label: '每月保养（早上 8 点）', to: '所有维修员', vars: ['机械代号', '机械名称', '哪天', '保养方式'], title: '{机械代号} {哪天}要每月保养', body: '{保养方式}' },
  { key: 'due.rentEnd', group: '每日提醒', label: '租期快到（早上 8 点）', to: '文员', vars: ['机械代号', '顾客', '哪天'], title: '{机械代号} 租期{哪天}到期', body: '{顾客} · 可问顾客是否续租' },
  { key: 'due.maintOver', group: '每日提醒', label: '保养已过期（第 1 天，之后每 7 天）', to: '所有维修员', vars: ['机械代号', '机械名称', '天数', '保养方式'], title: '{机械代号} 每月保养已过期 {天数} 天', body: '{保养方式}' },
  { key: 'due.rentOver', group: '每日提醒', label: '租期已过期（第 1 天，之后每 7 天）', to: '文员', vars: ['机械代号', '顾客', '天数'], title: '{机械代号} 租期已过期 {天数} 天', body: '{顾客} · 请问顾客续租或归还' },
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

/* ---------- 语言 ----------
   范本里存的变数一律是中文名（{状态}）；画面上按语言显示成 {Status}，存回去时再换成中文名。 */
export type NotifyLang = 'zh' | 'en' | 'ms';
const TAGS: Record<string, [string, string]> = {
  工作表号: ['Sheet no.', 'No. helaian'], 车牌: ['No. plate', 'No. plat'], 顾客: ['Customer', 'Pelanggan'], 车型: ['Model', 'Model'],
  操作的人: ['Staff', 'Kakitangan'], 状态: ['Status', 'Status'], 原因: ['Reason', 'Sebab'], 紧急标记: ['Urgent mark', 'Tanda segera'],
  零件: ['Parts', 'Alat ganti'], 零件进度: ['Parts progress', 'Kemajuan alat ganti'], 项目: ['Item', 'Perkara'], 订单号: ['Rental no.', 'No. sewaan'],
  机械代号: ['Machine code', 'Kod mesin'], 机械名称: ['Machine name', 'Nama mesin'], 新代号: ['New code', 'Kod baharu'], 日期: ['Date', 'Tarikh'], 时间: ['Time', 'Masa'],
  起: ['From', 'Dari'], 止: ['To', 'Hingga'], 计费: ['Billing', 'Kadar bil'], 行程号: ['Trip no.', 'No. perjalanan'], 行程标题: ['Trip title', 'Tajuk perjalanan'],
  天数: ['Days', 'Bilangan hari'], 地点数: ['Stops', 'Bilangan hentian'], 开单提示: ['Invoice note', 'Nota invois'], 验车地点: ['Inspection place', 'Tempat pemeriksaan'], 哪天: ['Day', 'Hari'],
  保养方式: ['Service place', 'Tempat servis'], 数量: ['Quantity', 'Kuantiti'], 事项: ['To-do', 'Tugasan'],
};
export const tagLabel = (v: string, lang: NotifyLang) => (lang === 'zh' ? v : TAGS[v]?.[lang === 'en' ? 0 : 1] || v);
/** {状态} → {Status} */
export const showTags = (tpl: string, lang: NotifyLang) => tpl.replace(/\{([^{}]+)\}/g, (_, k: string) => `{${tagLabel(k, lang)}}`);
/** {Status} → {状态}；认不得的照原样 */
export const storeTags = (tpl: string, lang: NotifyLang) => (lang === 'zh' ? tpl
  : tpl.replace(/\{([^{}]+)\}/g, (all, k: string) => { const v = Object.keys(TAGS).find((x) => tagLabel(x, lang) === k); return v ? `{${v}}` : all; }));

/** 默认文字的英文 / 马来文：[英文标题, 英文内文, 马来文标题, 马来文内文]。新增通知种类时这里也要加一行。 */
const DEF_TEXT: Record<string, [string, string, string, string]> = {
  "ws.new": ["New job sheet {工作表号}", "{顾客} · {车牌}", "Helaian kerja baharu {工作表号}", "{顾客} · {车牌}"],
  "ws.assigned": ["{工作表号} assigned to you {紧急标记}", "{顾客} · {车牌}", "{工作表号} ditugaskan kepada anda {紧急标记}", "{顾客} · {车牌}"],
  "ws.repaired": ["{工作表号} repaired, please check the job sheet", "{操作的人} changed the status to “{状态}” · {顾客} {车牌}", "{工作表号} siap dibaiki, sila semak helaian kerja", "{操作的人} menukar status kepada “{状态}” · {顾客} {车牌}"],
  "ws.checked": ["{工作表号} checked, ready to invoice", "Confirmed by {操作的人} · {顾客} {车牌}", "{工作表号} sudah disemak, boleh dibuat invois", "Disahkan oleh {操作的人} · {顾客} {车牌}"],
  "ws.status": ["{工作表号} is your turn", "{操作的人} changed the status to “{状态}” · {顾客} {车牌}", "{工作表号} giliran anda", "{操作的人} menukar status kepada “{状态}” · {顾客} {车牌}"],
  "ws.returned": ["{工作表号} returned", "{原因}", "{工作表号} dipulangkan", "{原因}"],
  "ws.urgent": ["Urgent: {工作表号} {车牌}", "Marked urgent by {操作的人} · {顾客}", "Segera: {工作表号} {车牌}", "Ditanda segera oleh {操作的人} · {顾客}"],
  "ws.lighting": ["{工作表号} needs parts replaced", "{项目} faulty · {车牌} · Check with the mechanic, then add and prepare the parts", "{工作表号} perlu tukar alat ganti", "{项目} rosak · {车牌} · Sahkan dengan mekanik, kemudian tambah dan sediakan alat ganti"],
  "parts.short": ["{工作表号} short of parts, please order", "{零件} · {车牌} {顾客} · Mark as ready on the job sheet once prepared", "{工作表号} alat ganti tidak cukup, sila pesan", "{零件} · {车牌} {顾客} · Tanda sebagai sedia pada helaian kerja apabila siap"],
  "parts.ready": ["{工作表号} parts ready, please collect from the store", "{零件} · {零件进度}", "{工作表号} alat ganti sedia, sila ambil di stor", "{零件} · {零件进度}"],
  "rent.check": ["{订单号} pre-rental check {机械代号}", "{顾客} · from {日期}", "{订单号} pemeriksaan sebelum sewa {机械代号}", "{顾客} · mulai {日期}"],
  "rent.needWs": ["{订单号} needs a pre-rental check job sheet", "{机械代号} {机械名称}", "{订单号} perlu helaian kerja pemeriksaan sebelum sewa", "{机械代号} {机械名称}"],
  "rent.ship": ["{订单号} checked, please invoice and arrange transport", "{机械代号} for {顾客} · {日期}", "{订单号} siap diperiksa, sila buat invois dan atur pengangkutan", "{机械代号} untuk {顾客} · {日期}"],
  "rent.renew": ["{机械代号} rental renewed, please invoice", "{顾客} · {起} → {止} · Billing: {计费}", "Sewaan {机械代号} disambung, sila buat invois", "{顾客} · {起} → {止} · Kadar bil: {计费}"],
  "rent.edit": ["{订单号} rental order changed", "{机械代号} · {顾客} · from {日期}", "Pesanan sewa {订单号} diubah", "{机械代号} · {顾客} · mulai {日期}"],
  "rent.cancel": ["{订单号} rental order cancelled", "{机械代号} · {顾客} · {原因}", "Pesanan sewa {订单号} dibatalkan", "{机械代号} · {顾客} · {原因}"],
  "rent.swap": ["{机械代号} swapped for {新代号}", "{顾客} · {原因}", "{机械代号} ditukar kepada {新代号}", "{顾客} · {原因}"],
  "insp.arrived": ["{车牌} is in the workshop, please open a service job sheet", "{顾客} · Inspection {日期}", "{车牌} sudah sampai di bengkel, sila buka helaian kerja servis", "{顾客} · Pemeriksaan {日期}"],
  "insp.pass": ["{车牌} passed inspection", "{顾客} · {操作的人}", "{车牌} lulus pemeriksaan", "{顾客} · {操作的人}"],
  "insp.passInvoice": ["{车牌} passed inspection, please invoice", "{顾客} · {开单提示}", "{车牌} lulus pemeriksaan, sila buat invois", "{顾客} · {开单提示}"],
  "insp.failBack": ["{车牌} failed inspection, back to {工作表号} for repair", "{原因} · Prepare any parts needed on this job sheet", "{车牌} gagal pemeriksaan, kembali ke {工作表号} untuk dibaiki", "{原因} · Sediakan alat ganti yang perlu pada helaian kerja ini"],
  "insp.failNew": ["{车牌} failed inspection, please open a repair job sheet", "{原因}", "{车牌} gagal pemeriksaan, sila buka helaian kerja pembaikan", "{原因}"],
  "insp.fail": ["{车牌} failed inspection", "{顾客} · {原因}", "{车牌} gagal pemeriksaan", "{顾客} · {原因}"],
  "insp.renewed": ["{车牌} insurance / road tax renewed, please invoice", "{顾客} · {开单提示}", "Insurans / cukai jalan {车牌} sudah diperbaharui, sila buat invois", "{顾客} · {开单提示}"],
  "insp.tiNoTax": ["{车牌} insurance renewed, road tax not done yet", "{顾客} · Please check the road tax with TrustInsure", "Insurans {车牌} sudah diperbaharui, cukai jalan belum", "{顾客} · Sila semak cukai jalan dengan TrustInsure"],
  "insp.tiLost": ["{车牌} insurance not done by TrustInsure", "{顾客} · {原因}", "Insurans {车牌} tidak diuruskan oleh TrustInsure", "{顾客} · {原因}"],
  "trip.new": ["New trip {行程号}: {行程标题}", "{日期} {时间} · Tap to see the route", "Perjalanan baharu {行程号}: {行程标题}", "{日期} {时间} · Tekan untuk lihat laluan"],
  "trip.edit": ["Trip changed {行程号}: {行程标题}", "{日期} {时间} · Stops: {地点数} · Tap to see the route", "Perjalanan diubah {行程号}: {行程标题}", "{日期} {时间} · Hentian: {地点数} · Tekan untuk lihat laluan"],
  "trip.cancel": ["No need to go: {行程号} {行程标题}", "{日期} {时间} · Trip cancelled or given to someone else", "Tidak perlu pergi: {行程号} {行程标题}", "{日期} {时间} · Perjalanan dibatalkan atau diberi kepada orang lain"],
  "trip.resend": ["Trip {行程号}: {行程标题}", "{日期} {时间} · Stops: {地点数} · Tap to see the route", "Perjalanan {行程号}: {行程标题}", "{日期} {时间} · Hentian: {地点数} · Tekan untuk lihat laluan"],
  "due.insp": ["Inspection today: {车牌}", "{顾客} · {验车地点}", "Pemeriksaan hari ini: {车牌}", "{顾客} · {验车地点}"],
  "due.maint": ["{机械代号} monthly service: {哪天}", "{保养方式}", "{机械代号} servis bulanan: {哪天}", "{保养方式}"],
  "due.rentEnd": ["{机械代号} rental ends: {哪天}", "{顾客} · Ask if the customer wants to renew", "Sewaan {机械代号} tamat: {哪天}", "{顾客} · Tanya pelanggan sama ada mahu sambung sewa"],
  "due.maintOver": ["{机械代号} monthly service overdue (days: {天数})", "{保养方式}", "{机械代号} servis bulanan lewat (hari: {天数})", "{保养方式}"],
  "due.rentOver": ["{机械代号} rental overdue (days: {天数})", "{顾客} · Ask the customer to renew or return it", "Sewaan {机械代号} lewat tamat (hari: {天数})", "{顾客} · Tanya pelanggan sama ada mahu sambung atau pulangkan"],
  "due.trip": ["Today's trip {行程号}", "Stops: {地点数} · Tap for the Google Maps route", "Perjalanan hari ini {行程号}", "Hentian: {地点数} · Tekan untuk laluan Google Maps"],
  "due.digest": ["Good morning, today: {数量} {事项}", "Tap to see “My work”", "Selamat pagi, hari ini: {数量} {事项}", "Tekan untuk lihat “Kerja saya”"],
};
/** 这一种通知在某个语言的默认文字 */
export function defaultText(key: string, lang: NotifyLang): NotifyText {
  const d = DEF[key], x = DEF_TEXT[key];
  if (lang === 'zh' || !x) return { title: d?.title || key, body: d?.body || '' };
  return lang === 'en' ? { title: x[0], body: x[1] } : { title: x[2], body: x[3] };
}
/** 某个语言实际用的范本：没改过的栏位用该语言的默认文字，改过的照管理员写的 */
export function templateIn(key: string, saved: NotifyTemplates | undefined, lang: NotifyLang): NotifyText {
  const t = notifyTemplate(key, saved), zh = defaultText(key, 'zh'), d = defaultText(key, lang);
  return { title: t.title === zh.title ? d.title : t.title, body: t.body === zh.body ? d.body : t.body };
}

/** 系统自己产生的字（状态、进度…）才跟着语言翻译；顾客、原因、地点等人打的字保持原文。 */
const SYSTEM_VARS = new Set(['状态', '紧急标记', '零件', '零件进度', '项目', '计费', '开单提示', '哪天', '保养方式', '事项']);
/** 原因通常是人打的；没填时系统放的这句才翻译 */
const isSystem = (k: string, v: string) => SYSTEM_VARS.has(k) || (k === '原因' && (v === '管理员检查不通过' || v === '那边已经删除这张单'));
type Tr = (value: string, lang: 'en' | 'ms') => string;
/** 管理员改过的句子本身是中文就整句保持中文，免得一句里中英混在一起 */
const zhSentence = (tpl: string) => /[一-鿿]/.test(tpl.replace(/\{[^{}]+\}/g, ''));

export function fillNotifyIn(tpl: string, vars: Record<string, string | number | null | undefined>, lang: NotifyLang, tr: Tr) {
  if (lang === 'zh' || zhSentence(tpl)) return fillNotify(tpl, vars);
  return fillNotify(tpl, Object.fromEntries(Object.entries(vars).map(([k, v]) => [k, typeof v === 'string' && isSystem(k, v) ? tr(v, lang) : v])));
}

export type NotifyI18n = Partial<Record<'en' | 'ms', NotifyText>>;
/** 每种语言的通知文字；和中文收件人看到的一样就不存 */
export function notifyI18n(key: string, vars: Record<string, string | number | null | undefined>, saved: NotifyTemplates | undefined, tr: Tr): NotifyI18n | undefined {
  const base = renderNotify(key, vars, saved);
  const out: NotifyI18n = {};
  for (const l of ['en', 'ms'] as const) {
    const t = templateIn(key, saved, l);
    const x = { title: fillNotifyIn(t.title, vars, l, tr) || base.title, body: fillNotifyIn(t.body, vars, l, tr) };
    if (x.title !== base.title || x.body !== base.body) out[l] = x;
  }
  return Object.keys(out).length ? out : undefined;
}
/** 收件人的语言看到的文字 */
export function noteText(n: { title: string; body?: string; i18n?: NotifyI18n }, lang?: string): NotifyText {
  const x = n.i18n?.[lang as 'en' | 'ms'];
  return { title: x?.title || n.title, body: x ? x.body : n.body || '' };
}
