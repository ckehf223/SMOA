import './theme';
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
import { createMenuRouter } from './lib/menuRouter';
import { RouterProvider } from 'react-router/dom';
import { queryClient } from './api/queries';
import { App } from './App';

const router = createMenuRouter([{ path: '*', element: <App /> }]);
createRoot(document.getElementById('root')!).render(
  <StrictMode><QueryClientProvider client={queryClient}><RouterProvider router={router} /></QueryClientProvider></StrictMode>,
);
