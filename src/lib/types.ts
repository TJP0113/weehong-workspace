export type Role = 'admin' | 'warehouse' | 'mechanic' | 'clerk';

export const ROLES: { key: Role; label: string }[] = [
  { key: 'admin', label: '管理员' },
  { key: 'warehouse', label: '货仓管理员' },
  { key: 'mechanic', label: '维修员' },
  { key: 'clerk', label: '文员' },
];
export const roleLabel = (r?: string) => ROLES.find((x) => x.key === r)?.label ?? r ?? '';

export type Tone = 'blue' | 'green' | 'amber' | 'red' | 'grey';

export interface Staff {
  id: string; // email (lower case)
  email: string;
  name: string;
  role: Role;
  phone?: string;
  active: boolean;
  lastLogin?: string;
  /** each person's own default sort per list (null = the system order) */
  /** each list's saved default: sort (k = '' for the system order) and, from the filter panel, the filters `f` */
  sortDefaults?: Record<string, { k: string; dir: 'asc' | 'desc'; f?: Record<string, string[]> } | null>;
}

export type FieldType = 'text' | 'number' | 'date' | 'select' | 'customer';
export type FieldRole = 'plate' | 'customer' | 'model' | 'serial' | 'mileage' | 'date' | '';
export interface FieldDef {
  id: string;
  label: string;
  type: FieldType;
  required: boolean;
  enabled: boolean;
  options?: string[];
  unit?: string;
  role?: FieldRole; // used for lists, search and print
  editors?: Role[];
}

export interface StatusDef {
  key: string;
  label: string;
  tone: Tone;
  owner: Role; // whose to-do list it lands in
  system?: boolean;
}

export interface PositionGroup {
  id: string;
  name: string;
  en?: string;
  options: string[];
}

export interface Part {
  id: string; // item code
  code: string;
  name: string;
  spec?: string;
  unit?: string;
  groups?: string[]; // position group ids
  category?: string;
  lastUsedIn?: string;
  /** lower-case name, for search */
  nameLower?: string;
  /** 搜索关键字（searchWords） */
  words?: string[];
  hasPos?: boolean;
  updatedAt?: string;
  updatedBy?: string;
}

export type WorksheetType = 'repair' | 'service' | 'inspection' | 'prerental' | 'maintenance' | 'lighting' | 'wheelbrake';
export const WS_TYPES: { key: WorksheetType; label: string; hint: string }[] = [
  { key: 'repair', label: '维修', hint: '一般故障维修' },
  { key: 'service', label: '保养', hint: '定期保养' },
  { key: 'inspection', label: '验车保养', hint: '保养后送去验车' },
  { key: 'prerental', label: '出租前检查', hint: '机械出租前检查' },
  { key: 'maintenance', label: '每月保养', hint: '租赁机械每月保养' },
  { key: 'lighting', label: '检查车灯', hint: '检查所有灯，坏的更换' },
  { key: 'wheelbrake', label: '轮胎刹车维修', hint: '轮胎、刹车维修' },
];
export const wsTypeLabel = (t?: string) => WS_TYPES.find((x) => x.key === t)?.label ?? '';
/** A worksheet can be assigned to several mechanics; older ones only have `assignee`. */
export const assigneesOf = (w: { assignee?: string; assignees?: string[] }) => (w.assignees?.length ? w.assignees : w.assignee ? [w.assignee] : []);
export const isAssignedTo = (w: { assignee?: string; assignees?: string[] }, id?: string) => !!id && assigneesOf(w).includes(id);

/** A worksheet can have several types; older ones only have `type`. */
export const wsTypesOf = (w: { type: WorksheetType; types?: WorksheetType[] }) => (w.types?.length ? w.types : [w.type]);
export const wsTypesLabel = (w: { type: WorksheetType; types?: WorksheetType[] }) => wsTypesOf(w).map(wsTypeLabel).join(' + ');

export interface Worksheet {
  id: string;
  no: string;
  type: WorksheetType;
  types?: WorksheetType[];
  status: string;
  statusSince: string;
  fields: Record<string, string>;
  plate?: string;
  customer?: string;
  /** AutoCount code of the customer (empty for walk-ins) */
  customerCode?: string;
  model?: string;
  serial?: string;
  mileage?: string;
  description?: string;
  assignee?: string; // first assigned mechanic (older worksheets only have this)
  assignees?: string[];
  assigneeName?: string; // all assigned names joined with 、
  /** picture shown at the top of the worksheet (key from lib/vehicles); empty = guessed */
  vehicleType?: string;
  /** 在厂维修 (in the workshop, default) or 出场维修 (mechanic goes out to the vehicle) */
  location?: WsLocation;
  /** DO 号码（字段名沿用 remark）；remarkBy 是填写的人，打印 Job Sheet 时显示在文员签名栏 */
  remark?: string;
  remarkBy?: string;
  remarkById?: string;
  remarkAt?: string;
  /** 出场维修: where to go — an address or a map link (Google Maps / Waze) */
  site?: string;
  /** marked 紧急: shown first and in red on every list */
  urgent?: boolean;
  urgentBy?: string;
  urgentAt?: string;
  createdBy: string;
  createdByName: string;
  createdAt: string;
  updatedAt: string;
  source?: { kind: 'inspection' | 'rental' | 'maintenance'; id: string; label: string };
  machineCode?: string;
  partsCount?: number;
  waitingParts?: number;
  /** driveId：已复制到 Google Drive；purged：满三个月后系统里的照片已删掉，只留 Drive */
  photos?: { url: string; path: string; at: string; by: string; /** 上传的人的账号（旧照片只有名字） */ byId?: string; driveId?: string; purged?: boolean }[];
  /** 维修完成后，管理员或货仓管理员确认工作表检查完毕，文员才可以开单；回到维修完成时清除 */
  checked?: { by: string; name: string; at: string } | null;
  review?: { result: 'pass' | 'reject'; note?: string; by: string; at: string; to?: 'mechanic' | 'warehouse' | 'clerk' };
  driveUrl?: string;
  archived?: boolean;
  archivedAt?: string;
  /** 这天以后，后端把已存到 Drive 的照片从系统删掉 */
  purgeAfter?: string | null;
}

export interface WsPart {
  id: string;
  code: string;
  name: string;
  position?: string;
  qty: number;
  unit?: string;
  note?: string;
  /** 零件流程：waiting 待料（仓库准备中 / 缺货订货中）→ ready 已备好，通知维修员领取 → issued 维修员已领取 */
  state: 'waiting' | 'ready' | 'issued';
  readyAt?: string;
  readyBy?: string;
  issuedAt?: string;
  issuedBy?: string;
  /** 从默认零件清单加入时：所属组（打印时分组用）和清单项目 */
  category?: string;
  tpl?: string;
}

export interface WsEntry {
  id: string;
  text: string;
  by: string;
  byName: string;
  role: Role;
  at: string;
  photos?: { url: string; path: string }[];
  editedAt?: string;
  /** 维修事项 that needs the customer's OK: pending until someone records the answer */
  confirm?: 'pending' | 'yes' | 'no';
  confirmBy?: string;
  confirmAt?: string;
  /** ✓ needs repair / ✗ no repair needed (set by the mechanic or admin after checking) */
  need?: 'yes' | 'no';
  needBy?: string;
  /** 从默认零件清单的服务事项加入时，对应的清单项目 */
  tpl?: string;
  needAt?: string;
}

/** 维修地点：在厂维修；出场维修和拖车回厂都要填地点（地址或地图链接），可以导航过去 */
export type WsLocation = 'shop' | 'onsite' | 'towing';
export const LOCATIONS = [{ k: 'shop', l: '在厂维修' }, { k: 'onsite', l: '出场维修' }, { k: 'towing', l: '拖车回厂' }] as const;
export const locationLabel = (k?: string) => (k === 'onsite' ? '出场维修' : k === 'towing' ? '拖车回厂' : '在厂维修');
export const needsSite = (k?: string) => k === 'onsite' || k === 'towing';
/** 地点卡片和输入框的名称 */
export const siteLabel = (k?: string) => (k === 'towing' ? '拖车地点' : '出场地点');
/** A link that opens the place: the pasted link itself, or a Google Maps search for a typed address. */
export const siteHref = (s?: string) => {
  const t = (s || '').trim();
  if (!t) return '';
  const url = t.match(/https?:\/\/\S+/)?.[0];
  return url || `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(t)}`;
};

export interface WsLog {
  id: string;
  /** 'change' = any other change (text says what); otherwise a status change from → to */
  kind?: 'change';
  text?: string;
  from?: string;
  to?: string;
  by: string;
  byName: string;
  at: string;
  note?: string;
}

export type MachineStatus = 'rented' | 'idle' | 'repair';
export type RentRate = 'day' | 'week' | 'month' | 'year';
export const RATE_LABEL: Record<RentRate, string> = { day: '天', week: '周', month: '月', year: '年' };

export interface Machine {
  id: string;
  code: string;
  name: string;
  kind: string;
  serial?: string;
  provider: 'own' | 'supplier';
  supplierName?: string;
  status: MachineStatus;
  location?: string;
  client?: string;
  rentStart?: string;
  rentEnd?: string;
  rate?: RentRate;
  nextMaintenance?: string;
  syncedAt?: string;
  /** 在系统里手动新增（AutoCount 没有） */
  manual?: boolean;
}

/** 结束租赁（收回）记录 */
export interface MachineReturn {
  id: string;
  client: string;
  start?: string;
  end?: string;
  returnedOn: string;
  doNo: string;
  by: string;
  at: string;
}

export interface Renewal {
  id: string;
  from: string;
  to: string;
  rate: RentRate;
  note?: string;
  by: string;
  at: string;
  invoiceNo?: string;
  invoicedBy?: string;
  invoicedAt?: string;
}

/** A rented machine replaced by another one for the same customer (e.g. it broke down on site). */
export interface MachineSwap {
  id: string;
  date: string;
  from: string;
  fromName?: string;
  to: string;
  toName?: string;
  client?: string;
  location?: string;
  reason: string;
  oldTo: 'repair' | 'idle';
  by: string;
  at: string;
}

/** 取消的租赁订单（进行中是 1–3，完成是 4） */
export const ORDER_CANCELLED = 5;
export interface RentalOrder {
  id: string;
  no: string;
  client: string;
  /** AutoCount code of the client */
  customerCode?: string;
  machineCode: string;
  machineName: string;
  start: string;
  end: string;
  rate: RentRate;
  location: string;
  step: number; // 1 = 检查+工作表, 2 = 开单+运输, 3 = 交机, 4 = 完成
  mechanic?: string;
  mechanics?: string[];
  mechanicName?: string;
  invoiceNo?: string;
  worksheetId?: string;
  note?: string;
  log: { step: number; at: string; byName: string; note?: string }[];
  /** 最后一次修改订单 */
  edited?: { by: string; at: string };
  /** 取消的订单：step 改为 ORDER_CANCELLED，不再出现在进行中；step 是取消前的步骤，撤销时用 */
  cancelled?: { by: string; at: string; reason: string; step: number } | null;
  createdAt: string;
}

export type InspectionResult = 'unbooked' | 'booked' | 'pass' | 'fail';
/** 员工自己的验车注意名单（id = 验车单 id） */
export interface InspMark { id: string; note?: string; at: string }
export type InspStage = 'notify' | 'book' | 'service' | 'inspect' | 'renew' | 'handover' | 'invoice' | 'done';
export interface InspFile { url: string; path: string; name: string; type?: string }
/** 开单资料（Billing details）：六项都是金额（RM），没填就不存 */
export type InspService = 'inspection' | 'insurance' | 'roadtax';
export interface InspBilling {
  inspectionFee?: number;
  /** 帮顾客更新保险的金额 */
  insurance?: number;
  /** 第二张收据（2nd receipt）的金额 */
  receipt2?: number;
  roadtax?: number;
  serviceCharge?: number;
  driver?: number;
  other?: number;
  otherNote?: string;
  total: number;
  by: string;
  at: string;
}
/** 送去 TrustInsure 办保险（和路税）的进度：由后端 worker/src/trustinsure.ts 更新，网页只负责排队 / 取消 */
export interface InspTrust {
  /** queued 等着送 · sent 办理中 · files 办好了、还在拿文件 · done 完成 · lost 顾客不要 / 那边删了 · cancel 等着通知那边取消 · off 不用送 */
  state: 'queued' | 'sent' | 'files' | 'done' | 'lost' | 'cancel' | 'off';
  /** 两边对单用的编号 */
  ref: string;
  /** TrustInsure 的第几步（1–8） */
  step?: number;
  paused?: boolean;
  sentAt?: string;
  doneAt?: string;
  expiry?: string;
  reason?: string;
  error?: string;
  tries?: number;
  files?: InspFile[];
}
export interface Inspection {
  id: string;
  /** 登记时选的服务；旧资料没有这一栏 = 只做验车 */
  services?: InspService[];
  plate: string;
  customer: string;
  /** AutoCount code of the customer */
  customerCode?: string;
  model?: string;
  /** WhatsApp number of the customer */
  phone?: string;
  /** 验车到期日 (PUSPAKOM due date) — drives the reminder */
  expiry?: string;
  receivedAt?: string;
  worksheetId?: string;
  /** 顾客确认要验车、想要的日期（CLERK 拿去 PUSPAKOM 网站预约） */
  wantDate?: string;
  wantNote?: string;
  /** PUSPAKOM 预约好的验车日期、地点和预约编号 */
  date?: string;
  place?: string;
  bookingNo?: string;
  /** last time the booked date / place was changed */
  rebookedAt?: string;
  rebookedBy?: string;
  bookedAt?: string;
  bookedBy?: string;
  /** kept for the calendar and older screens: booked = has a test date and not passed yet */
  result: InspectionResult;
  /** 取消这次验车（顾客不验了）：stage 变成 done */
  cancelled?: { by: string; at: string } | null;
  stage?: InspStage;
  note?: string;
  attempt: number;
  prevId?: string;
  history?: { date: string; result: 'pass' | 'fail'; note?: string; reports?: InspFile[]; by?: string }[];
  notified?: { at: string; by: string; kind: string }[];
  /** when the vehicle was sent to the test centre (验车中) */
  sentAt?: string;
  /** after passing: does insurance / road tax need renewing, and is it done */
  renew?: { insurance?: 'todo' | 'done'; roadtax?: 'todo' | 'done'; insuranceExpiry?: string; roadtaxExpiry?: string };
  ti?: InspTrust;
  /** next 验车到期日, recorded when invoicing a passed vehicle; updates the customer roster */
  nextExpiry?: string;
  /** 不用在 PUSPAKOM 预约（顾客自己约好或直接去验） */
  noBooking?: boolean;
  /** older records only (the 完成交车 step was removed) */
  handedAt?: string;
  invoiceNo?: string;
  invoicedAt?: string;
  billing?: InspBilling;
  createdAt: string;
}

export interface TripStop {
  kind: string;
  place: string;
  address: string;
  task?: string;
  contact?: string;
  done?: boolean;
}
export interface Trip {
  id: string;
  no: string;
  date: string;
  time?: string;
  title: string;
  driver?: string;
  driverName?: string;
  vehicle?: string;
  status: 'planned' | 'active' | 'done' | 'cancelled';
  cancelled?: { by: string; at: string } | null;
  stops: TripStop[];
  createdAt: string;
}

export interface AppNotification {
  id: string;
  to: string; // email or role:xxx
  title: string;
  body?: string;
  /** 其他语言的文字（状态等跟着收件人的语言） */
  i18n?: { en?: { title: string; body: string }; ms?: { title: string; body: string } };
  href?: string;
  tone?: Tone;
  createdAt: string;
  readBy?: string[];
  pushed?: boolean;
}

/** 顾客精简索引：从 AutoCount 同步，只读。顾客资料要在 AutoCount 改。 */
export interface Customer {
  id: string;
  /** AutoCount debtor code (AccNo) */
  code?: string;
  name: string;
  nameLower?: string;
  /** 搜索关键字（searchWords） */
  words?: string[];
  /** phone from AutoCount */
  phone?: string;
  /** WhatsApp number kept in this system only (filled in when AutoCount has none or a different one); never written back */
  phoneOwn?: string;
  phoneOwnBy?: string;
  phoneOwnAt?: string;
  /** false when the debtor is gone or inactive in AutoCount (hidden from the picker) */
  active?: boolean;
  syncedAt?: string;
}

export interface GeneralSettings {
  companyName: string;
  companyAddress?: string;
  companyPhone?: string;
  depotAddress: string;
  vehicles: string[];
  machineKinds: string[];
  partCategories: string[];
  /** PUSPAKOM 预约网站（CLERK 在这里预约验车） */
  puspakomUrl?: string;
  /** 验车当天拿 QR Code 的网址（空白就开 GiCheck 首页，登录后在「我的预约」拿） */
  gicheckQrUrl?: string;
  /** WhatsApp 讯息范本（kind.lang → 文字），空的用系统默认 */
  waTemplates?: Partial<Record<string, string>>;
  /** 通知内容范本（key → 标题 / 内文），没改的用 notifyTemplates.ts 的默认 */
  notifyTemplates?: Record<string, { title?: string; body?: string }>;
}

export type Perm =
  | 'ws.create'
  | 'ws.parts'
  | 'ws.entry'
  | 'ws.status'
  | 'ws.review'
  | 'ws.assign'
  | 'ws.check'
  | 'board.view'
  | 'rent.view'
  | 'rent.order'
  | 'rent.ship'
  | 'rent.renew'
  | 'inspection.edit'
  | 'transport.edit'
  | 'parts.edit'
  | 'settings.edit'
  | 'users.edit';

export const PERM_GROUPS: { group: string; items: { key: Perm; label: string }[] }[] = [
  {
    group: '工作表',
    items: [
      { key: 'ws.create', label: '创建工作表' },
      { key: 'ws.parts', label: '编辑零件清单' },
      { key: 'ws.entry', label: '输入维修事项' },
      { key: 'ws.status', label: '更新工作状态' },
      { key: 'ws.review', label: '检查工作表、结案' },
      { key: 'ws.assign', label: '更换维修员、标为紧急' },
      { key: 'ws.check', label: '确认工作表检查完毕（文员开单前）' },
      { key: 'board.view', label: '查看看板' },
    ],
  },
  {
    group: '机械租赁 · 验车 · 运输',
    items: [
      { key: 'rent.view', label: '查看机械租赁' },
      { key: 'rent.order', label: '接收订单、委派维修员' },
      { key: 'rent.ship', label: '开单完成、安排运输' },
      { key: 'rent.renew', label: '续租' },
      { key: 'inspection.edit', label: '登记验车、记录结果' },
      { key: 'transport.edit', label: '安排运输行程' },
    ],
  },
  {
    group: '货仓',
    items: [
      { key: 'parts.edit', label: '新增、修改、删除零件资料' },
    ],
  },
  {
    group: '设置',
    items: [
      { key: 'settings.edit', label: '工作表字段、零件位置、状态、公司资料' },
      { key: 'users.edit', label: '人员与权限' },
    ],
  },
];

export type Permissions = Record<Perm, Role[]>;


/** 网站维护模式（settings/maintenance）：开启后只有管理员能使用系统 */
export interface Maintenance { on: boolean; message?: string; until?: string; by?: string; byName?: string; at?: string }
