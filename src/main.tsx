import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { AppLockProvider } from './context/AppLockContext';
import { FinanceProvider } from './context/FinanceContext';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <FinanceProvider>
      <AppLockProvider>
        <App />
      </AppLockProvider>
    </FinanceProvider>
  </StrictMode>
);

