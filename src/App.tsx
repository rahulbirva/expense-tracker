import { useEffect, useState } from 'react';
import {
  LayoutDashboard,
  Loader2,
  LogOut,
  MessageSquare,
  Moon,
  Plus,
  ReceiptText,
  Settings,
  Smartphone,
  Sun,
  Target,
} from 'lucide-react';
import { AppLockScreen } from './components/AppLockScreen';
import { AuthScreen } from './components/AuthScreen';
import { BalanceModal } from './components/BalanceModal';
import { ConnectPhoneModal } from './components/ConnectPhoneModal';
import { Dashboard } from './components/Dashboard';
import { FinanceChat } from './components/FinanceChat';
import { SettingsModal } from './components/SettingsModal';
import { Toast } from './components/Toast';
import { TransactionForm } from './components/TransactionForm';
import { useFinance } from './context/FinanceContext';

type NavTab = 'overview' | 'transactions' | 'budgets';

export function App() {
  const {
    user,
    authLoading,
    logout,
    settings,
    toggleTheme,
    openAddModal,
    openSettingsModal,
    openConnectPhoneModal,
    isTransactionModalOpen,
    isSettingsOpen,
    isConnectPhoneOpen,
  } = useFinance();

  const [activeTab, setActiveTab] = useState<NavTab>('overview');
  const [isChatOpen, setIsChatOpen] = useState(false);

  // Press "/" to open quick chat when not typing in an input
  useEffect(() => {
    if (!user) return;
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isEditable =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if (
        !isEditable &&
        e.key === '/' &&
        !isTransactionModalOpen &&
        !isSettingsOpen &&
        !isConnectPhoneOpen &&
        !isChatOpen
      ) {
        e.preventDefault();
        setIsChatOpen(true);
      }
    };

    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [user, isTransactionModalOpen, isSettingsOpen, isConnectPhoneOpen, isChatOpen]);

  if (authLoading) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#FAFAFA] text-neutral-600 dark:bg-[#050505] dark:text-neutral-300">
        <div className="inline-flex items-center gap-2 text-xs font-semibold">
          <Loader2 className="h-4 w-4 animate-spin text-red-600" />
          Loading LedgerFlow…
        </div>
      </main>
    );
  }

  if (!user) {
    return (
      <>
        <AuthScreen />
        <Toast />
      </>
    );
  }

  const navItems: { id: NavTab; label: string; icon: typeof LayoutDashboard }[] = [
    { id: 'overview', label: 'Overview', icon: LayoutDashboard },
    { id: 'transactions', label: 'Transactions', icon: ReceiptText },
    { id: 'budgets', label: 'Budgets', icon: Target },
  ];

  return (
    <div className="min-h-screen bg-[#FAFAFA] pb-24 text-neutral-950 dark:bg-[#050505] dark:text-white sm:pb-12">
      {/* Crisp Red / Black / White Header */}
      <header className="sticky top-0 z-30 border-b border-neutral-200 bg-white/95 backdrop-blur-sm dark:border-neutral-800 dark:bg-[#050505]/95">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
          {/* Left: Brand + Inline Tabs */}
          <div className="flex items-center gap-7">
            <button
              type="button"
              onClick={() => setActiveTab('overview')}
              className="flex items-center rounded-lg transition hover:opacity-90 dark:bg-white/95 dark:px-2 dark:py-1"
              aria-label="Expense Tracker home"
            >
              <img
                src="/logo.png"
                alt="Expense Tracker"
                className="h-9 w-auto object-contain sm:h-10"
              />
            </button>

            <nav
              aria-label="Primary navigation"
              className="hidden items-center gap-1 md:flex"
            >
              {navItems.map((item) => {
                const isActive = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveTab(item.id)}
                    className={`rounded-md px-3 py-1.5 text-xs font-semibold transition ${isActive
                      ? 'bg-neutral-950 text-white dark:bg-white dark:text-neutral-950'
                      : 'text-neutral-500 hover:bg-neutral-100 hover:text-neutral-950 dark:text-neutral-400 dark:hover:bg-neutral-900 dark:hover:text-white'
                      }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </nav>
          </div>

          {/* Right: Controls */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={openConnectPhoneModal}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-neutral-200 bg-white px-2.5 text-xs font-semibold text-neutral-800 transition hover:border-red-600/40 hover:bg-neutral-50 dark:border-neutral-800 dark:bg-neutral-950 dark:text-neutral-200 dark:hover:border-red-500/40 dark:hover:bg-neutral-900"
              aria-label="Connect Phone"
            >
              <Smartphone className="h-3.5 w-3.5 text-red-600 dark:text-red-500" />
              <span className="hidden sm:inline">Connect Phone</span>
            </button>

            <button
              type="button"
              onClick={() => setIsChatOpen(true)}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-neutral-200 bg-white px-2.5 text-xs font-semibold text-neutral-800 transition hover:border-red-600/40 hover:bg-neutral-50 dark:border-neutral-800 dark:bg-neutral-950 dark:text-neutral-200 dark:hover:border-red-500/40 dark:hover:bg-neutral-900"
            >
              <MessageSquare className="h-3.5 w-3.5 text-red-600 dark:text-red-500" />
              <span>Chat</span>
              <kbd className="hidden rounded border border-neutral-200 bg-neutral-50 px-1 py-0.2 font-mono text-[10px] text-neutral-400 lg:inline dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-400">
                /
              </kbd>
            </button>

            <button
              type="button"
              onClick={toggleTheme}
              aria-label={`Switch to ${settings.theme === 'dark' ? 'light' : 'dark'} mode`}
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-neutral-200 bg-white text-neutral-700 transition hover:bg-neutral-50 hover:text-neutral-950 dark:border-neutral-800 dark:bg-neutral-950 dark:text-neutral-300 dark:hover:bg-neutral-900 dark:hover:text-white"
            >
              {settings.theme === 'dark' ? (
                <Sun className="h-3.5 w-3.5" />
              ) : (
                <Moon className="h-3.5 w-3.5" />
              )}
            </button>

            <button
              type="button"
              onClick={openSettingsModal}
              aria-label="Open settings"
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-neutral-200 bg-white text-neutral-700 transition hover:bg-neutral-50 hover:text-neutral-950 dark:border-neutral-800 dark:bg-neutral-950 dark:text-neutral-300 dark:hover:bg-neutral-900 dark:hover:text-white"
            >
              <Settings className="h-3.5 w-3.5" />
            </button>

            <button
              type="button"
              onClick={openAddModal}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-red-600 px-3 text-xs font-semibold text-white transition hover:bg-red-700 focus:ring-2 focus:ring-red-600/30 focus:outline-none dark:bg-red-600 dark:hover:bg-red-500"
            >
              <Plus className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Add</span>
              <kbd className="hidden rounded bg-red-700/80 px-1 font-mono text-[10px] text-red-100 lg:inline">
                N
              </kbd>
            </button>

            <button
              type="button"
              onClick={() => void logout()}
              aria-label="Sign out"
              title={`Signed in as ${user.email} — Sign out`}
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-neutral-200 bg-white text-neutral-700 transition hover:bg-neutral-50 hover:text-red-600 dark:border-neutral-800 dark:bg-neutral-950 dark:text-neutral-300 dark:hover:bg-neutral-900 dark:hover:text-red-400"
            >
              <LogOut className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto max-w-7xl px-4 pt-6 sm:px-6 lg:px-8">
        <Dashboard activeTab={activeTab} />
      </main>

      {/* Mobile Bottom Navigation */}
      <nav
        aria-label="Mobile navigation"
        className="fixed bottom-0 left-0 right-0 z-30 border-t border-neutral-200 bg-white/95 px-4 py-1.5 backdrop-blur-md dark:border-neutral-800 dark:bg-[#050505]/95 md:hidden"
      >
        <div className="mx-auto flex max-w-md items-center justify-around">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`flex flex-col items-center gap-0.5 rounded-lg px-4 py-1.5 text-[11px] font-semibold transition ${isActive
                  ? 'text-red-600 dark:text-red-500'
                  : 'text-neutral-400 dark:text-neutral-500'
                  }`}
              >
                <Icon className="h-4 w-4" />
                {item.label}
              </button>
            );
          })}
        </div>
      </nav>

      {/* Modals, Chat & Notifications */}
      <TransactionForm />
      <BalanceModal />
      <SettingsModal />
      <ConnectPhoneModal />
      <FinanceChat
        isOpen={isChatOpen}
        onOpen={() => setIsChatOpen(true)}
        onClose={() => setIsChatOpen(false)}
      />
      <AppLockScreen />
      <Toast />
    </div>
  );
}

export default App;
