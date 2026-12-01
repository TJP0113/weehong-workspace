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
  stock?: number;
  groups?: string[]; // position group ids
  category?: string;
  lastUsedIn?: string;
  syncedAt?: string;
}

export type WorksheetType = 'repair' | 'service' | 'inspection' | 'prerental' | 'maintenance';
export const WS_TYPES: { key: WorksheetType; label: string; hint: string }[] = [
  { key: 'repair', label: '维修', hint: '一般故障维修' },
  { key: 'service', label: '保养', hint: '定期保养' },
  { key: 'inspection', label: '验车保养', hint: '保养后送去验车' },
  { key: 'prerental', label: '出租前检查', hint: '机械出租前检查' },
  { key: 'maintenance', label: '每月保养', hint: '租赁机械每月保养' },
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
  model?: string;
  serial?: string;
  mileage?: string;
  description?: string;
  assignee?: string; // first assigned mechanic (older worksheets only have this)
  assignees?: string[];
  assigneeName?: string; // all assigned names joined with 、
  createdBy: string;
  createdByName: string;
  createdAt: string;
  updatedAt: string;
  source?: { kind: 'inspection' | 'rental' | 'maintenance'; id: string; label: string };
  machineCode?: string;
  partsCount?: number;
  waitingParts?: number;
  photos?: { url: string; path: string; at: string; by: string }[];
  review?: { result: 'pass' | 'reject'; note?: string; by: string; at: string };
  driveUrl?: string;
  archived?: boolean;
}

export interface WsPart {
  id: string;
  code: string;
  name: string;
  position?: string;
  qty: number;
  unit?: string;
  note?: string;
  state: 'issued' | 'waiting';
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
}

export interface WsLog {
  id: string;
  from?: string;
  to: string;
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

export interface RentalOrder {
  id: string;
  no: string;
  client: string;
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
  createdAt: string;
}

export type InspectionResult = 'unbooked' | 'booked' | 'pass' | 'fail';
export type InspStage = 'notify' | 'book' | 'service' | 'inspect' | 'renew' | 'handover' | 'invoice' | 'done';
export interface InspFile { url: string; path: string; name: string; type?: string }
export interface Inspection {
  id: string;
  plate: string;
  customer: string;
  model?: string;
  /** WhatsApp number of the customer */
  phone?: string;
  /** 验车到期日 (PUSPAKOM due date) — drives the reminder */
  expiry?: string;
  receivedAt?: string;
  worksheetId?: string;
  date?: string;
  place?: string;
  /** kept for the calendar and older screens: booked = has a test date and not passed yet */
  result: InspectionResult;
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
  /** next 验车到期日 after passing, so the next reminder is ready */
  nextExpiry?: string;
  handedAt?: string;
  invoiceNo?: string;
  invoicedAt?: string;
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
  status: 'planned' | 'active' | 'done';
  stops: TripStop[];
  createdAt: string;
}

export interface AppNotification {
  id: string;
  to: string; // email or role:xxx
  title: string;
  body?: string;
  href?: string;
  tone?: Tone;
  createdAt: string;
  readBy?: string[];
  pushed?: boolean;
}

export interface Customer {
  id: string;
  name: string;
  phone?: string;
}

export interface GeneralSettings {
  companyName: string;
  companyAddress?: string;
  companyPhone?: string;
  depotAddress: string;
  vehicles: string[];
  machineKinds: string[];
  partCategories: string[];
  overdueDays: number;
}

export type Perm =
  | 'ws.create'
  | 'ws.parts'
  | 'ws.entry'
  | 'ws.status'
  | 'ws.review'
  | 'rent.order'
  | 'rent.ship'
  | 'rent.renew'
  | 'inspection.edit'
  | 'parts.order'
  | 'transport.edit'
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
    ],
  },
  {
    group: '机械租赁 · 验车 · 运输',
    items: [
      { key: 'rent.order', label: '接收订单、委派维修员' },
      { key: 'rent.ship', label: '开单完成、安排运输' },
      { key: 'rent.renew', label: '续租' },
      { key: 'inspection.edit', label: '登记验车、记录结果' },
      { key: 'transport.edit', label: '安排运输行程' },
    ],
  },
  {
    group: '仓库',
    items: [
      { key: 'parts.order', label: '向供应商订零件、记录到货' },
    ],
  },
  {
    group: '设置',
    items: [
      { key: 'settings.edit', label: '工作表字段、零件位置、状态、公司资料' },
      { key: 'users.edit', label: '人员与角色' },
    ],
  },
];

export type Permissions = Record<Perm, Role[]>;

/* ---------- 仓库：供应商订货 ---------- */
export type POStatus = 'draft' | 'ordered' | 'partial' | 'received' | 'cancelled';
export interface POItem {
  name: string;
  code?: string;
  position?: string;
  qty: number;
  unit?: string;
  received?: number;
  /** worksheet part line this item was ordered for (待料) */
  wsId?: string;
  wsNo?: string;
  partId?: string;
}
export interface PurchaseOrder {
  id: string;
  no: string;
  supplier: string;
  phone?: string;
  status: POStatus;
  items: POItem[];
  eta?: string;
  note?: string;
  createdAt: string;
  createdBy: string;
  orderedAt?: string;
  receivedAt?: string;
}
export interface Supplier { id: string; name: string; phone?: string; contact?: string }
