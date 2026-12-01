import {
  ALL_CATEGORIES,
  type Category,
  type PaymentMethod,
  type Transaction,
  type TransactionInput,
  type TransactionType,
} from '../types';
import { getTodayISO } from './formatters';

export interface ParsedImportRow {
  tempId: string;
  transaction: TransactionInput;
  rawDescription: string;
  isDuplicate: boolean;
  selected: boolean;
}

export interface ParseCsvResult {
  rows: ParsedImportRow[];
  skippedRows: number;
  detectedFormat: string;
}

const MERCHANT_CATEGORY_RULES: { category: Category; pattern: RegExp }[] = [
  {
    category: 'Food',
    pattern:
      /\b(swiggy|zomato|blinkit|zepto|instamart|bigbasket|dmart|d-mart|dominos|mcdonalds|kfc|starbucks|chaayos|third wave|blue tokai|cafe|coffee|chai|bakery|restaurant|bistro|biryani|pizza|burger|eatclub|freshmenu|grocer|supermarket|milk|dairy|haldiram)\b/i,
  },
  {
    category: 'Transport',
    pattern:
      /\b(uber|ola|rapido|namma yatri|blusmart|irctc|indigo|air india|akasa|vistara|makemytrip|goibibo|redbus|metro|bmrc|dmrc|fastag|hpcl|bpcl|iocl|indian oil|petrol|fuel|diesel|parking|toll|cab|auto|rail)\b/i,
  },
  {
    category: 'Bills',
    pattern:
      /\b(bescom|tata power|adani electricity|mseb|tneb|electricity|act fibernet|airtel|jio|vi |vodafone|bsnl|broadband|wifi|internet|recharge|gas|indane|bharatgas|piped gas|water|rent|nobroker|cred|netflix|spotify|youtube|apple\.com|google play|icloud|prime video|hotstar|aws|vercel|utility|maintenance)\b/i,
  },
  {
    category: 'Shopping',
    pattern:
      /\b(amazon|flipkart|myntra|ajio|nykaa|meesho|croma|reliance digital|vijay sales|decathlon|ikea|zara|uniqlo|h&m|westside|zudio|lifestyle|shoppers stop|tata cliq|apple store|nike|adidas|puma|mall|store|mart)\b/i,
  },
  {
    category: 'Health',
    pattern:
      /\b(apollo|pharmeasy|1mg|tata 1mg|netmeds|medplus|pharmacy|chemist|hospital|clinic|doctor|practo|diagnostic|lal path|thyrocare|cult\.?fit|gym|fitness|dental|dentist|optical|lenskart|health)\b/i,
  },
  {
    category: 'Salary',
    pattern: /\b(salary|payroll|paycheck|stipend|bonus|neft.*sal|ach.*sal)\b/i,
  },
  {
    category: 'Freelance',
    pattern:
      /\b(freelance|invoice|consulting|upwork|fiverr|stripe|razorpay.*payout|client|retainer)\b/i,
  },
];

function parseCsvLine(line: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

function normalizeDate(raw: string): string {
  const cleaned = raw.trim().replace(/^['"]|['"]$/g, '');
  if (!cleaned) return getTodayISO();

  // YYYY-MM-DD or YYYY/MM/DD
  const isoMatch = cleaned.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (isoMatch) {
    const [, y, m, d] = isoMatch;
    return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  }

  // DD/MM/YYYY or DD-MM-YYYY or DD/MM/YY
  const dmyMatch = cleaned.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/);
  if (dmyMatch) {
    const [, d, m, rawY] = dmyMatch;
    const y = rawY.length === 2 ? `20${rawY}` : rawY;
    return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  }

  // DD-MMM-YYYY or DD MMM YYYY (e.g., 24-Nov-2026 or 24 Nov 26)
  const months: Record<string, string> = {
    jan: '01',
    feb: '02',
    mar: '03',
    apr: '04',
    may: '05',
    jun: '06',
    jul: '07',
    aug: '08',
    sep: '09',
    oct: '10',
    nov: '11',
    dec: '12',
  };
  const dMonY = cleaned.match(/^(\d{1,2})[-\s]([a-zA-Z]{3,9})[-\s,]?(\d{2,4})/);
  if (dMonY) {
    const [, d, monRaw, rawY] = dMonY;
    const m = months[monRaw.slice(0, 3).toLowerCase()];
    if (m) {
      const y = rawY.length === 2 ? `20${rawY}` : rawY;
      return `${y}-${m}-${d.padStart(2, '0')}`;
    }
  }

  // Fallback to native Date
  const parsed = new Date(cleaned);
  if (!Number.isNaN(parsed.getTime())) {
    const y = parsed.getFullYear();
    const m = String(parsed.getMonth() + 1).padStart(2, '0');
    const d = String(parsed.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  return getTodayISO();
}

function parseAmount(raw: string | undefined): number {
  if (!raw) return 0;
  const cleaned = raw.replace(/[₹$€,\s]/g, '').replace(/(cr|dr)$/i, '');
  const val = Number(cleaned);
  return Number.isFinite(val) ? val : 0;
}

function cleanUpiNarration(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return 'UPI Transaction';

  // Common Indian bank UPI formats:
  // UPI/DR/432819283/SWIGGY/YESB/swiggy@ybl/Order
  // UPI-SWIGGY-swiggy@okaxis-1234567890
  if (/^upi[/-]/i.test(trimmed)) {
    const parts = trimmed
      .split(/[/-]/)
      .map((p) => p.trim())
      .filter(
        (p) =>
          p.length > 1 &&
          !/^(upi|dr|cr|p2m|p2a|pay|imps|neft)$/i.test(p) &&
          !/^\d{6,}$/.test(p) &&
          !p.includes('@') &&
          !/^[A-Z]{4}0[A-Z0-9]{6}$/i.test(p) &&
          !/^(yesb|hdfc|icic|sbin|utib|kkbk|idfb|cnrb|barb|pytm|okaxis|okicici|okhdfcbank|oksbi)$/i.test(
            p
          )
      );

    if (parts.length > 0) {
      const merchant = parts[0]
        .toLowerCase()
        .replace(/\b\w/g, (c) => c.toUpperCase());
      const extra = parts[1] && parts[1].length <= 28 ? ` — ${parts[1]}` : '';
      return `${merchant}${extra}`.slice(0, 80);
    }
  }

  return trimmed.slice(0, 80);
}

function inferPaymentMethod(raw: string, explicitMethod?: string): PaymentMethod {
  const combined = `${explicitMethod ?? ''} ${raw}`.toLowerCase();
  if (/\b(upi|vpa|gpay|phonepe|paytm|bhim)\b|@/.test(combined)) return 'UPI';
  if (/\b(card|pos|visa|mastercard|rupay|debit card|credit card|atm)\b/.test(combined)) {
    return 'Card';
  }
  if (/\b(cash)\b/.test(combined)) return 'Cash';
  return 'UPI';
}

function inferCategory(
  description: string,
  type: TransactionType,
  explicitCategory?: string
): Category {
  if (explicitCategory) {
    const exact = ALL_CATEGORIES.find(
      (c) => c.toLowerCase() === explicitCategory.trim().toLowerCase()
    );
    if (exact) return exact;
  }

  for (const rule of MERCHANT_CATEGORY_RULES) {
    if (rule.pattern.test(description)) {
      return rule.category;
    }
  }

  return type === 'income' ? 'Salary' : 'Other';
}

export function parseUpiBankCsv(
  csvText: string,
  existingTransactions: Transaction[]
): ParseCsvResult {
  const lines = csvText
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (lines.length < 2) {
    throw new Error('CSV file appears empty or has no transaction rows.');
  }

  // Locate header row (Indian bank CSVs often have 3-15 metadata lines before headers)
  let headerIdx = -1;
  let headers: string[] = [];

  for (let i = 0; i < Math.min(lines.length, 30); i++) {
    const cols = parseCsvLine(lines[i]).map((c) => c.toLowerCase());
    const hasDate = cols.some((c) => /date/.test(c));
    const hasMoney = cols.some((c) =>
      /(debit|credit|withdrawal|deposit|amount|amt)/.test(c)
    );
    if (hasDate && hasMoney) {
      headerIdx = i;
      headers = cols;
      break;
    }
  }

  if (headerIdx === -1) {
    throw new Error(
      'Could not detect Date and Amount/Debit/Credit columns. Make sure you uploaded a valid bank or UPI CSV statement.'
    );
  }

  const findCol = (regex: RegExp) => headers.findIndex((h) => regex.test(h));

  const dateCol = findCol(/^(txn\s*|transaction\s*|value\s*|posted\s*)?date$/i) !== -1
    ? findCol(/^(txn\s*|transaction\s*|value\s*|posted\s*)?date$/i)
    : findCol(/date/i);
  const descCol = findCol(
    /(narration|description|particulars|remarks|note|merchant|details)/i
  );
  const debitCol = findCol(/(debit|withdrawal|dr\b)/i);
  const creditCol = findCol(/(credit|deposit|cr\b)/i);
  const amountCol = findCol(/(amount|amt)/i);
  const typeCol = findCol(/(^type$|dr\/cr|cr\/dr|txn\s*type)/i);
  const categoryCol = findCol(/category/i);
  const methodCol = findCol(/(payment\s*method|method|mode)/i);

  const hasSplitDebitCredit =
    debitCol !== -1 && creditCol !== -1 && debitCol !== creditCol;
  const detectedFormat = hasSplitDebitCredit
    ? 'Bank Statement (Split Debit / Credit)'
    : 'Unified Amount Statement';

  // Existing signature set for fast duplicate detection
  const existingSignatures = new Set(
    existingTransactions.map(
      (tx) => `${tx.date}|${tx.type}|${tx.amount.toFixed(2)}`
    )
  );

  const rows: ParsedImportRow[] = [];
  let skippedRows = 0;

  for (let i = headerIdx + 1; i < lines.length; i++) {
    const cols = parseCsvLine(lines[i]);
    if (cols.length < 2) {
      skippedRows++;
      continue;
    }

    const rawDate = dateCol !== -1 ? cols[dateCol] : '';
    if (!rawDate || /total|closing balance|opening balance/i.test(lines[i])) {
      skippedRows++;
      continue;
    }

    const rawDesc = descCol !== -1 ? cols[descCol] || '' : '';
    let type: TransactionType = 'expense';
    let amount = 0;

    if (hasSplitDebitCredit) {
      const debitVal = Math.abs(parseAmount(cols[debitCol]));
      const creditVal = Math.abs(parseAmount(cols[creditCol]));
      if (debitVal > 0) {
        type = 'expense';
        amount = debitVal;
      } else if (creditVal > 0) {
        type = 'income';
        amount = creditVal;
      }
    } else if (amountCol !== -1) {
      const rawAmtStr = cols[amountCol] || '';
      const signed = parseAmount(rawAmtStr);
      const rawType = typeCol !== -1 ? (cols[typeCol] || '').toLowerCase() : '';

      if (rawType.includes('cr') || rawType.includes('income') || rawType.includes('deposit')) {
        type = 'income';
        amount = Math.abs(signed);
      } else if (rawType.includes('dr') || rawType.includes('expense') || rawType.includes('debit')) {
        type = 'expense';
        amount = Math.abs(signed);
      } else if (/\bcr$/i.test(rawAmtStr.trim())) {
        type = 'income';
        amount = Math.abs(signed);
      } else if (signed < 0) {
        type = 'expense';
        amount = Math.abs(signed);
      } else {
        type = signed > 0 && /salary|credit|refund|received|cashback/i.test(rawDesc)
          ? 'income'
          : 'expense';
        amount = Math.abs(signed);
      }
    }

    if (amount <= 0) {
      skippedRows++;
      continue;
    }

    const date = normalizeDate(rawDate);
    const note = cleanUpiNarration(rawDesc);
    const paymentMethod = inferPaymentMethod(
      rawDesc,
      methodCol !== -1 ? cols[methodCol] : undefined
    );
    const category = inferCategory(
      `${rawDesc} ${note}`,
      type,
      categoryCol !== -1 ? cols[categoryCol] : undefined
    );

    const sig = `${date}|${type}|${amount.toFixed(2)}`;
    const isDuplicate = existingSignatures.has(sig);

    rows.push({
      tempId: `imp-${i}-${Math.random().toString(36).slice(2, 7)}`,
      rawDescription: rawDesc,
      isDuplicate,
      selected: !isDuplicate,
      transaction: {
        type,
        amount: Number(amount.toFixed(2)),
        category,
        date,
        paymentMethod,
        note,
      },
    });
  }

  return { rows, skippedRows, detectedFormat };
}

export function downloadSampleUpiCsv(): void {
  const today = new Date();
  const fmt = (daysAgo: number) => {
    const d = new Date(today);
    d.setDate(d.getDate() - daysAgo);
    return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
  };

  const sample = [
    'Date,Narration,Withdrawal Amt.,Deposit Amt.',
    `${fmt(1)},UPI/DR/432910481/SWIGGY/YESB/swiggy@ybl/Dinner Order,640.00,`,
    `${fmt(1)},UPI/DR/432910992/UBER INDIA/HDFC/uber@okhdfcbank/Office Ride,285.00,`,
    `${fmt(2)},UPI/DR/432891003/BLINKIT/ICIC/blinkit@icici/Groceries,1120.00,`,
    `${fmt(3)},UPI/DR/432811442/ACT FIBERNET/UTIB/act@okaxis/Broadband Bill,1178.00,`,
    `${fmt(4)},UPI/DR/432790112/APOLLO PHARMACY/SBIN/apollo@sbi/Medicines,490.00,`,
    `${fmt(5)},UPI/CR/432710004/CLIENT INVOICE 15/HDFC/client@okhdfcbank/Design Sprint,,18500.00`,
    `${fmt(6)},UPI/DR/432699231/AMAZON PAY/ICIC/amazon@apl/USB-C Hub,1899.00,`,
  ].join('\n');

  const blob = new Blob([sample], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', 'sample-upi-bank-statement.csv');
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

