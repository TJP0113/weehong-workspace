import { initializeApp, type FirebaseApp } from 'firebase/app';
import { browserLocalPersistence, browserPopupRedirectResolver, indexedDBLocalPersistence, initializeAuth, type Auth } from 'firebase/auth';
import { initializeFirestore, memoryLocalCache, type Firestore } from 'firebase/firestore';

const env = import.meta.env;

export const firebaseConfig = {
  apiKey: env.VITE_FIREBASE_API_KEY as string,
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN as string,
  projectId: env.VITE_FIREBASE_PROJECT_ID as string,
  storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET as string,
  messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID as string,
  appId: env.VITE_FIREBASE_APP_ID as string,
};

/** Demo mode runs entirely in the browser with sample data, so the system can be tried before Firebase is set up. */
export const DEMO = env.VITE_DEMO === '1' || !firebaseConfig.apiKey;
export const API_URL = ((env.VITE_API_URL as string) || '').replace(/\/$/, '');
export const VAPID_KEY = env.VITE_FIREBASE_VAPID_KEY as string;

let app: FirebaseApp | null = null;
let auth: Auth | null = null;
let db: Firestore | null = null;

if (!DEMO) {
  app = initializeApp(firebaseConfig);
  // 登录状态先存 localStorage：iPhone / iPad（Safari、主画面 App）放到后台再回来时，IndexedDB 连线常会断掉，
  // 登录状态读不到就会被当成登出。localStorage 没有这个问题；IndexedDB 只当备用。
  auth = initializeAuth(app, { persistence: [browserLocalPersistence, indexedDBLocalPersistence], popupRedirectResolver: browserPopupRedirectResolver });
  // 资料只暂存在记忆体：每个分页自己连伺服器，打开一定是最新资料。
  // 之前存在 IndexedDB、多个分页共用：iPhone 回到前台时 IndexedDB 断线、或负责连线的分页被浏览器冻结，
  // 画面就停在旧资料，员工看到的和管理员不一样。断网时的修改在系统开着时照样会排队，连上网再送出。
  db = initializeFirestore(app, { localCache: memoryLocalCache() });
}

export { app, auth, db };
