import type { BudgetMap, Transaction } from '../types';

function daysAgoISO(daysAgo: number): string {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function monthsAgoOnDayISO(monthsAgo: number, dayOfMonth: number): string {
  const now = new Date();
  const target = new Date(now.getFullYear(), now.getMonth() - monthsAgo, 1);
  const maxDay = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
  const safeDay = Math.min(dayOfMonth, maxDay);
  const year = target.getFullYear();
  const month = String(target.getMonth() + 1).padStart(2, '0');
  const day = String(safeDay).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function createDemoTransactions(): Transaction[] {
  const nowISO = new Date().toISOString();
  const todayDay = new Date().getDate();

  return [
    {
      id: 'demo-tx-1',
      type: 'income',
      amount: 95000,
      category: 'Salary',
      date: monthsAgoOnDayISO(0, Math.min(1, todayDay)),
      paymentMethod: 'UPI',
      note: 'Monthly salary',
      createdAt: nowISO,
    },
    {
      id: 'demo-tx-2',
      type: 'income',
      amount: 24500,
      category: 'Freelance',
      date: daysAgoISO(Math.min(4, todayDay - 1)),
      paymentMethod: 'UPI',
      note: 'Client invoice #14',
      createdAt: nowISO,
    },
    {
      id: 'demo-tx-3',
      type: 'expense',
      amount: 14800,
      category: 'Bills',
      date: monthsAgoOnDayISO(0, Math.min(3, todayDay)),
      paymentMethod: 'UPI',
      note: 'Electricity + ACT broadband',
      createdAt: nowISO,
    },
    {
      id: 'demo-tx-4',
      type: 'expense',
      amount: 4250,
      category: 'Food',
      date: daysAgoISO(Math.min(2, todayDay - 1)),
      paymentMethod: 'UPI',
      note: 'DMart groceries & milk',
      createdAt: nowISO,
    },
    {
      id: 'demo-tx-5',
      type: 'expense',
      amount: 3890,
      category: 'Food',
      date: daysAgoISO(Math.min(6, todayDay - 1)),
      paymentMethod: 'Card',
      note: 'Swiggy & weekend dinner',
      createdAt: nowISO,
    },
    {
      id: 'demo-tx-6',
      type: 'expense',
      amount: 8450,
      category: 'Shopping',
      date: daysAgoISO(Math.min(5, todayDay - 1)),
      paymentMethod: 'Card',
      note: 'Uniqlo jacket & running shoes',
      createdAt: nowISO,
    },
    {
      id: 'demo-tx-7',
      type: 'expense',
      amount: 2850,
      category: 'Transport',
      date: daysAgoISO(Math.min(1, todayDay - 1)),
      paymentMethod: 'UPI',
      note: 'Uber airport ride & metro card',
      createdAt: nowISO,
    },
    {
      id: 'demo-tx-8',
      type: 'expense',
      amount: 3400,
      category: 'Health',
      date: daysAgoISO(Math.min(8, todayDay - 1)),
      paymentMethod: 'Card',
      note: 'Apollo pharmacy & gym renewal',
      createdAt: nowISO,
    },
    {
      id: 'demo-tx-9',
      type: 'income',
      amount: 92000,
      category: 'Salary',
      date: monthsAgoOnDayISO(1, 2),
      paymentMethod: 'UPI',
      note: 'Last month salary',
      createdAt: nowISO,
    },
    {
      id: 'demo-tx-10',
      type: 'expense',
      amount: 36500,
      category: 'Bills',
      date: monthsAgoOnDayISO(1, 14),
      paymentMethod: 'Card',
      note: 'Rent & utilities',
      createdAt: nowISO,
    },
    {
      id: 'demo-tx-11',
      type: 'income',
      amount: 88000,
      category: 'Salary',
      date: monthsAgoOnDayISO(2, 2),
      paymentMethod: 'UPI',
      note: 'Salary credit',
      createdAt: nowISO,
    },
    {
      id: 'demo-tx-12',
      type: 'expense',
      amount: 29200,
      category: 'Shopping',
      date: monthsAgoOnDayISO(2, 18),
      paymentMethod: 'Card',
      note: 'Sony earbuds & home items',
      createdAt: nowISO,
    },
  ];
}

export const DEFAULT_BUDGETS: BudgetMap = {
  Food: 10000,
  Transport: 5000,
  Bills: 15000,
  Shopping: 8000,
  Health: 4500,
  UPI: 5000,
  Other: 3000,
};
