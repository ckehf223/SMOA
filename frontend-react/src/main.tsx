import './theme';
import { SPRING_BUILD } from './api/readonly';
import '@design/theme.css';
import '@legacy-css/app.css';
import '@design/navigation.css';
import '@design/dashboard.css';
import '@legacy-css/desktop-details.css';
import '@legacy-css/workspace-layout.css';
import '@legacy-css/date-picker.css';
import '@legacy-css/table-viewport.css';
import '@legacy-css/record-workspace.css';
import '@legacy-css/daily-conversion.css';
import '@legacy-css/workspace-details.css';
import '@legacy-css/design-refresh.css';
import '@legacy-css/status-tabs.css';
import '@legacy-css/workspace-tabs.css';
import '@legacy-css/mobile-record-list.css';
import './styles/local.css';
import './styles/navigation.css';
import '@legacy-css/login.css';
import { QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter, createHashRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { queryClient } from './api/queries';
import { App } from './App';

// 로그인 직후에는 공개 양식 캐시와 분리된 세션 전용 문서를 받는다.
if (SPRING_BUILD && location.pathname === '/index.html') {
  history.replaceState(history.state, '', '/' + location.search + location.hash);
}

// 기존 화면에서 저장해 둔 #/메뉴?조건 주소도 같은 메뉴로 연다.
const legacyAddress = /^#\/([A-Za-z0-9][A-Za-z0-9_-]{0,63})(\?.*)?$/.exec(location.hash);
if (!SPRING_BUILD && legacyAddress) history.replaceState(null, '', '/' + legacyAddress[1] + (legacyAddress[2] ?? ''));
const router = (SPRING_BUILD ? createHashRouter : createBrowserRouter)([{ path: '*', element: <App /> }]);
createRoot(document.getElementById('root')!).render(
  <StrictMode><QueryClientProvider client={queryClient}><RouterProvider router={router} /></QueryClientProvider></StrictMode>,
);
