import { Suspense, useEffect } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { Layout } from './components/Layout';
import { PageError } from './components/PageError';
import MaintenancePage from './pages/MaintenancePage';
import { Loading } from './components/ui';
import { useApp } from './lib/app';
import { setPageTitle } from './lib/autoTranslate';
import { t } from './lib/i18n';
import { lazyPage } from './lib/lazyPage';
import Login, { NoAccess, VerifyEmail } from './pages/Login';

const Board = lazyPage(() => import('./pages/Board'));
const CalendarPage = lazyPage(() => import('./pages/CalendarPage'));
const Home = lazyPage(() => import('./pages/Home'));
const InspectionDetail = lazyPage(() => import('./pages/InspectionDetail'));
const Inspections = lazyPage(() => import('./pages/Inspections'));
const NewWorksheet = lazyPage(() => import('./pages/NewWorksheet'));
const Parts = lazyPage(() => import('./pages/Parts'));
const PrintWorksheet = lazyPage(() => import('./pages/PrintWorksheet'));
const RentalDetail = lazyPage(() => import('./pages/RentalDetail'));
const Rentals = lazyPage(() => import('./pages/Rentals'));
const Search = lazyPage(() => import('./pages/Search'));
const Customers = lazyPage(() => import('./pages/Customers'));
const CustomerDetail = lazyPage(() => import('./pages/CustomerDetail'));
const Settings = lazyPage(() => import('./pages/settings/Settings'));
const Transport = lazyPage(() => import('./pages/Transport'));
const WorksheetDetail = lazyPage(() => import('./pages/WorksheetDetail'));
const Worksheets = lazyPage(() => import('./pages/Worksheets'));
const NotFound = lazyPage(() => import('./pages/NotFound'));

// 浏览器分页的标题（开很多个分页时分得出是哪一页）
const TITLES: [RegExp, string][] = [
  [/^\/$/, '我的工作'], [/^\/board$/, '工作表看板'], [/^\/worksheets\/new$/, '新建工作表'], [/^\/worksheets\/[^/]+\/print$/, '打印工作表'], [/^\/worksheets(\/[^/]+)?$/, '工作表'],
  [/^\/parts$/, '货仓'], [/^\/rentals(\/[^/]+)?$/, '机械租赁'], [/^\/inspections(\/[^/]+)?$/, '验车服务'], [/^\/transport$/, '交通运输'], [/^\/calendar$/, '日历'],
  [/^\/search$/, '搜索'], [/^\/customers?$/, '顾客'], [/^\/settings(\/|$)/, '设置'],
];
const PRINT = /^\/worksheets\/[^/]+\/print$/;

export default function App() {
  const { ready, authUser, staff, can, maintenance } = useApp();
  const loc = useLocation();
  useEffect(() => {
    if (!ready) return;
    const name = !authUser || !authUser.verified || !staff ? '登录' : TITLES.find(([re]) => re.test(loc.pathname))?.[1] || '找不到这个页面';
    setPageTitle(() => t(name)); // 先用导航的叫法（顾客 = Customers），没有的再查翻译表
  }, [ready, authUser, staff, loc.pathname]);
  if (!ready) return <Loading page />;
  if (!authUser) return <Login />;
  if (!authUser.verified) return <VerifyEmail />;
  if (!staff) return <NoAccess />;
  // 维护模式：管理员以外只看到维护页面（数据库规则也同样挡住读写）
  if (maintenance.on && staff.role !== 'admin') return <MaintenancePage />;
  if (PRINT.test(loc.pathname)) {
    return <Suspense fallback={<Loading page />}><Routes><Route path="/worksheets/:id/print" element={<PrintWorksheet />} /></Routes></Suspense>;
  }
  return (
    <Layout>
      {/* each page is its own file, loaded the first time it is opened */}
      <PageError key={loc.pathname}>
      <Suspense fallback={<Loading page />}>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/board" element={can('board.view') ? <Board /> : <Navigate to="/" replace />} />
        <Route path="/worksheets" element={<Worksheets />} />
        <Route path="/worksheets/new" element={<NewWorksheet />} />
        <Route path="/worksheets/:id" element={<WorksheetDetail />} />
        <Route path="/parts" element={<Parts />} />
        <Route path="/rentals" element={can('rent.view') ? <Rentals /> : <Navigate to="/" replace />} />
        <Route path="/rentals/:code" element={can('rent.view') ? <RentalDetail /> : <Navigate to="/" replace />} />
        <Route path="/inspections" element={<Inspections />} />
        <Route path="/inspections/:id" element={<InspectionDetail />} />
        <Route path="/transport" element={<Transport />} />
        <Route path="/calendar" element={<CalendarPage />} />
        <Route path="/search" element={<Search />} />
        <Route path="/customers" element={<Customers />} />
        <Route path="/customer" element={<CustomerDetail />} />
        <Route path="/settings/*" element={<Settings />} />
        <Route path="*" element={<NotFound />} />
      </Routes>
      </Suspense>
      </PageError>
    </Layout>
  );
}
