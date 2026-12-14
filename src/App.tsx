import { Suspense } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { Layout } from './components/Layout';
import { PageError } from './components/PageError';
import MaintenancePage from './pages/MaintenancePage';
import { Loading } from './components/ui';
import { useApp } from './lib/app';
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

export default function App() {
  const { ready, authUser, staff, can, maintenance } = useApp();
  const loc = useLocation();
  if (!ready) return <Loading page />;
  if (!authUser) return <Login />;
  if (!authUser.verified) return <VerifyEmail />;
  if (!staff) return <NoAccess />;
  // 维护模式：管理员以外只看到维护页面（数据库规则也同样挡住读写）
  if (maintenance.on && staff.role !== 'admin') return <MaintenancePage />;
  if (loc.pathname.endsWith('/print')) {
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
