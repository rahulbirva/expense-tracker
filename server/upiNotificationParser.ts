export interface ParsedUpiExpense {
  matched: true;
  amount: number;
  merchant: string;
  category: string;
  rawText: string;
}

export interface IgnoredUpiNotification {
  matched: false;
  reason: 'Not a debit transaction';
}

export type ParseUpiResult = ParsedUpiExpense | IgnoredUpiNotification;

const MERCHANT_CATEGORY_RULES: { category: string; pattern: RegExp }[] = [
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
];

const IGNORE_PATTERNS: RegExp[] = [
  // Incoming money / credits to user
  /\b(received|money\s+received|sent\s+you|added\s+to\s+(?:your\s+)?(?:wallet|bank|account)|deposited\s+(?:in|into|to)|refund(?:ed)?)\b/i,
  /\b(?:a\/c|acct|account|wallet|card)\b[^.\n]{0,40}\b(?:is\s+|has\s+been\s+)?credited\b/i,
  /^(?:₹|\u20B9|rs\.?|inr)\s*[\d,]+(?:\.\d{1,2})?\s+(?:is\s+|has\s+been\s+)?credited\b/i,
  // Payment requests / failures / reversals
  /\b(requested|requesting|collect\s+request|failed|declined|unsuccessful|cancelled|canceled|reversed|expired|pending\s+approval)\b/i,
  // Promotional / cashback / scratch card notifications
  /\b(cashback|scratch\s*card|reward|coupon|voucher|discount|offer\s+valid|claim\s+now|unlock\s+now|win\s+(?:up\s*to|flat)?|get\s+(?:up\s*to|flat)?\s*(?:₹|\u20B9|rs\.?|inr|\d+%))\b/i,
];

const DEBIT_PATTERNS: RegExp[] = [
  // "Paid ₹50 to Chai Point", "Paid ₹1,250.50 to Ramesh Kumar", "Sent ₹200 to Merchant Name",
  // "Money Sent: ₹50 to Merchant", "Money sent: ₹500.00 to UPI ID xyz@okaxis"
  /(?:^|\b)(?:you\s+(?:have\s+)?)?(?:money\s+sent|paid|sent|transferred)\s*(?::|-)?\s*(?:₹|\u20B9|rs\.?|inr)\s*([\d,]+(?:\.\d{1,2})?)\s*(?:to|towards|at|@)\s+(.+)/i,

  // "₹50 paid to Chai Point", "Rs. 200 sent to Merchant"
  /(?:₹|\u20B9|rs\.?|inr)\s*([\d,]+(?:\.\d{1,2})?)\s+(?:paid|sent|transferred)\s+(?:to|towards|at|@)\s+(.+)/i,

  // "Payment of ₹450 to Swiggy"
  /\bpayment\s+(?:of\s+)?(?:₹|\u20B9|rs\.?|inr)\s*([\d,]+(?:\.\d{1,2})?)\s+(?:to|towards|at)\s+(.+)/i,

  // Bank SMS: "Your A/c XX1234 is debited by Rs. 250.00 ..." / "debited for Rs 250 to VPA ..."
  /\bdebited\s+(?:by|for|with)?\s*(?:₹|\u20B9|rs\.?|inr)\s*([\d,]+(?:\.\d{1,2})?)(?:[^\n]*?\b(?:to\s+(?:vpa|upi(?:\s+id)?)|to|info\s*:\s*upi\/)\s*([^\n.;]+))?/i,

  // Bank SMS: "Rs 250 debited from A/c ... to VPA xyz@okaxis"
  /(?:₹|\u20B9|rs\.?|inr)\s*([\d,]+(?:\.\d{1,2})?)\s*(?:has\s+been\s+|is\s+)?debited\b(?:[^\n]*?\b(?:to\s+(?:vpa|upi(?:\s+id)?)|at|to|info\s*:\s*upi\/)\s*([^\n.;]+))?/i,

  // Generic "UPI payment/txn of ₹200 to ..."
  /\bupi\s+(?:txn|transaction|payment)\s+(?:of\s+)?(?:₹|\u20B9|rs\.?|inr)\s*([\d,]+(?:\.\d{1,2})?)\s+(?:to|at)\s+(.+)/i,
];

function parseAmount(raw: string): number {
  const cleaned = raw.replace(/,/g, '').trim();
  const value = Number(cleaned);
  return Number.isFinite(value) ? Number(value.toFixed(2)) : 0;
}

function cleanMerchant(raw?: string): string {
  if (!raw) return 'UPI Payment';

  let merchant = raw
    .trim()
    // Strip leading "UPI ID" / "VPA" labels
    .replace(/^(?:upi\s*id|vpa)\s*[:-]?\s*/i, '')
    // Strip trailing bank/app metadata
    .replace(
      /\s+(?:via|using|through|from)\s+(?:phonepe|gpay|google\s*pay|paytm|bhim|upi|a\/c|acct|account)\b.*$/i,
      ''
    )
    .replace(
      /\s+(?:on\s+\d{1,2}[-/]\d{1,2}[-/]\d{2,4}|ref\s*(?:no)?\.?|utr\b|upi\s*ref\b|avl\.?\s*bal\b|bal\b).*$/i,
      ''
    )
    .replace(/\s+(?:is\s+)?(?:successful|completed|done)\b.*$/i, '')
    .replace(/[.;,:\s-]+$/g, '')
    .trim();

  // Handle "Info: UPI/SWIGGY/..." or "SWIGGY/order"
  if (/^upi\//i.test(merchant)) {
    const parts = merchant
      .split('/')
      .map((p) => p.trim())
      .filter((p) => p && !/^(upi|dr|p2m|p2a|\d{6,})$/i.test(p));
    if (parts[0]) {
      merchant = parts[0];
    }
  }

  return merchant.slice(0, 100) || 'UPI Payment';
}

export function categorizeUpiMerchant(
  merchant: string,
  fullText: string = ''
): string {
  const combined = `${merchant} ${fullText}`;
  for (const rule of MERCHANT_CATEGORY_RULES) {
    if (rule.pattern.test(combined)) {
      return rule.category;
    }
  }
  return 'UPI';
}

export function parseUpiNotification(
  title: string = '',
  body: string = ''
): ParseUpiResult {
  const combined = [title, body]
    .map((part) => (typeof part === 'string' ? part.trim() : ''))
    .filter(Boolean)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!combined) {
    return { matched: false, reason: 'Not a debit transaction' };
  }

  for (const ignorePattern of IGNORE_PATTERNS) {
    if (ignorePattern.test(combined)) {
      return { matched: false, reason: 'Not a debit transaction' };
    }
  }

  for (const pattern of DEBIT_PATTERNS) {
    const match = combined.match(pattern);
    if (!match) continue;

    const amount = parseAmount(match[1]);
    if (amount <= 0) continue;

    const merchant = cleanMerchant(match[2]);
    const category = categorizeUpiMerchant(merchant, combined);

    return {
      matched: true,
      amount,
      merchant,
      category,
      rawText: combined,
    };
  }

  return { matched: false, reason: 'Not a debit transaction' };
}
