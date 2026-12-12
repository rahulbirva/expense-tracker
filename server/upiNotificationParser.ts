export type ParsedPaymentMethod = 'UPI' | 'Bank Transfer';
export type ParsedTransactionType = 'expense' | 'income';

export interface ParsedUpiExpense {
  matched: true;
  type: ParsedTransactionType;
  amount: number;
  merchant: string;
  category: string;
  paymentMethod: ParsedPaymentMethod;
  upiRef?: string;
  rawText: string;
}

export interface IgnoredUpiNotification {
  matched: false;
  reason: 'Not a debit or credit transaction';
}

export type ParseUpiResult = ParsedUpiExpense | IgnoredUpiNotification;

const INVESTMENT_KEYWORDS =
  /\b(sip|nach|mutual\s*fund|mf\b|folio|cdsl|nsdl|allotted|units|shares|zerodha|groww|kuvera|coin\b|upstox|angel\s*one|cams|kfintech|amc\b|demat|nav\b|etf|elss|nifty|sensex|index\s*fund|equity\s*fund|liquid\s*fund|debt\s*fund|sbimf|hdfcmf|icicipru|nippon|mirae|parag\s*parikh|ppfas|axis\s*mf|kotak\s*mf|quant\s*mf|amfi)\b/i;

const MERCHANT_CATEGORY_RULES: { category: string; pattern: RegExp }[] = [
  {
    category: 'Investments',
    pattern: INVESTMENT_KEYWORDS,
  },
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
  // Payment requests / failures / OTPs / reversals that didn't move funds into bank
  /\b(requested|requesting|collect\s+request|failed|declined|unsuccessful|cancelled|canceled|expired|pending\s+approval|one\s*time\s*password|otp\b)\b/i,
  // Promotional / cashback / scratch card notifications
  /\b(cashback|scratch\s*card|reward|coupon|voucher|discount|offer\s+valid|claim\s+now|unlock\s+now|win\s+(?:up\s*to|flat)?|get\s+(?:up\s*to|flat)?\s*(?:₹|\u20B9|rs\.?|inr|\d+%))\b/i,
];

const CREDIT_PATTERNS: { pattern: RegExp; amountIndex: number; senderIndex?: number }[] = [
  // "Rahul sent you ₹250" / "Money Received: Rahul sent you ₹250"
  {
    pattern:
      /(?:^|\b)(?:money\s+received\s*[:-]?\s*)?([a-z0-9._-]+(?:\s+[a-z0-9._-]+){0,3})\s+sent\s+you\s+(?:₹|\u20B9|rs\.?|inr)\s*([\d,]+(?:\.\d{1,2})?)/i,
    amountIndex: 2,
    senderIndex: 1,
  },
  // "Received ₹1,500 from Rahul", "Received Rs.500.00 in Kotak Bank A/c X0659 from PRAPTHI on 12-12-26"
  {
    pattern:
      /(?:^|\b)(?:money\s+received\s*(?::|-)?\s*)?(?:you\s+(?:have\s+)?)?(?:received|got)\s+(?:a\s+payment\s+of\s+)?(?:₹|\u20B9|rs\.?|inr)\s*([\d,]+(?:\.\d{1,2})?)(?:[^\n]*?\b(?:from|by|via)\s+([^\n.;]+))?/i,
    amountIndex: 1,
    senderIndex: 2,
  },
  // "Added ₹500 to your bank/account/wallet from Rahul"
  {
    pattern:
      /\badded\s+(?:₹|\u20B9|rs\.?|inr)\s*([\d,]+(?:\.\d{1,2})?)\s+(?:to|into|in)\s+(?:your\s+)?(?:bank|account|a\/c|acct|wallet)\b(?:[^\n]*?\b(?:from|by|via)\s+([^\n.;]+))?/i,
    amountIndex: 1,
    senderIndex: 2,
  },
  // "Rs. 2,000.00 credited to A/c XX1234 ... from ..." / "INR 5000 deposited in A/c ... from ..." / "₹1,500 received from Rahul"
  {
    pattern:
      /(?:₹|\u20B9|rs\.?|inr)\s*([\d,]+(?:\.\d{1,2})?)\s*(?:has\s+been\s+|is\s+|was\s+)?(?:received|credited|deposited|refunded)\b(?:[^\n]*?\b(?:from|by|via|info\s*:\s*upi\/)\s+([^\n.;]+))?/i,
    amountIndex: 1,
    senderIndex: 2,
  },
  // "Your A/c XX1234 is credited by Rs. 2,000.00 ..." / "Credited Rs. 500 to A/c ... from ..."
  {
    pattern:
      /\b(?:credited|deposited|refunded)\s+(?:to\s+(?:your\s+)?(?:a\/c|acct|account)\s*[x*\d]+\s+)?(?:by|for|with|of)?\s*(?:₹|\u20B9|rs\.?|inr)\s*([\d,]+(?:\.\d{1,2})?)(?:[^\n]*?\b(?:from|by|via|info\s*:\s*upi\/)\s+([^\n.;]+))?/i,
    amountIndex: 1,
    senderIndex: 2,
  },
  // Generic fallback when "credited" or "deposited" appears with an amount
  {
    pattern:
      /\b(?:credited|deposited)\b[^.\n]{0,60}?(?:₹|\u20B9|rs\.?|inr)\s*([\d,]+(?:\.\d{1,2})?)/i,
    amountIndex: 1,
  },
];

const DEBIT_PATTERNS: RegExp[] = [
  // Investment / SIP / Mutual Fund allotment & NACH debit formats:
  // "Allotted 45.2 units in HDFC Mid-Cap Fund for Rs.2,500..."
  // "SIP of Rs.5,000 in Parag Parikh Flexi Cap Fund..." / "NACH debit of Rs.2000 towards Zerodha..."
  /\b(?:allotted\s+[\d.,]+\s+(?:units|shares)\s+(?:in|of|under)\s+(.+?)\s+(?:for|of|worth|amount)\s*(?:₹|\u20B9|rs\.?|inr)\s*([\d,]+(?:\.\d{1,2})?))/i,

  // "SIP/NACH/Mutual Fund ... of Rs.X in/for/towards <Fund/Broker>"
  /\b(?:sip|nach(?:\s+debit)?|mutual\s*fund|investment|purchase)\b[^.\n]{0,45}?\b(?:of|for|amount)?\s*(?:₹|\u20B9|rs\.?|inr)\s*([\d,]+(?:\.\d{1,2})?)(?:[^\n]*?\b(?:in|for|towards|to|at|via)\s+([^\n.;]+))?/i,

  // Bank / Kotak / UPI SMS:
  // "Sent Rs.1.00 from Kotak Bank A/c X0659 to PRAPTHI PRAVEEN HEGD on 10-12-26. UPI Ref 671016989277"
  // "Paid ₹50 to Chai Point", "Sent ₹200 to Merchant Name", "Money sent: ₹500.00 to UPI ID xyz@okaxis"
  /(?:^|\b)(?:you\s+(?:have\s+)?)?(?:money\s+sent|paid|sent|transferred)\s*(?::|-)?\s*(?:₹|\u20B9|rs\.?|inr)\s*([\d,]+(?:\.\d{1,2})?)\s+(?:from\s+[^.\n]*?\s+)?(?:to|towards|at|@)\s+(.+)/i,

  // "₹50 paid to Chai Point", "Rs. 200 sent to Merchant"
  /(?:₹|\u20B9|rs\.?|inr)\s*([\d,]+(?:\.\d{1,2})?)\s+(?:paid|sent|transferred)\s+(?:from\s+[^.\n]*?\s+)?(?:to|towards|at|@)\s+(.+)/i,

  // "Payment of ₹450 to Swiggy"
  /\bpayment\s+(?:of\s+)?(?:₹|\u20B9|rs\.?|inr)\s*([\d,]+(?:\.\d{1,2})?)\s+(?:to|towards|at|for)\s+(.+)/i,

  // Bank SMS: "Your A/c XX1234 is debited by Rs. 250.00 ..." / "A/c X0659 debited for Rs 250 to ..."
  /\bdebited\s+(?:by|for|with|of)?\s*(?:₹|\u20B9|rs\.?|inr)\s*([\d,]+(?:\.\d{1,2})?)(?:[^\n]*?\b(?:to\s+(?:vpa|upi(?:\s+id)?)|towards|at|for|to|info\s*:\s*upi\/)\s*([^\n.;]+))?/i,

  // Bank SMS: "Rs.250.00 debited from A/c XX1234 ... to VPA xyz@okaxis" / "Rs.500 debited from A/c ... on 10-12-26 to ..."
  /(?:₹|\u20B9|rs\.?|inr)\s*([\d,]+(?:\.\d{1,2})?)\s*(?:has\s+been\s+|is\s+)?debited\b(?:[^\n]*?\b(?:to\s+(?:vpa|upi(?:\s+id)?)|towards|at|for|to|info\s*:\s*upi\/)\s*([^\n.;]+))?/i,

  // Card / Bank spent SMS: "INR 499.00 spent on HDFC Card XX4321 at Amazon on ..."
  /(?:₹|\u20B9|rs\.?|inr)\s*([\d,]+(?:\.\d{1,2})?)\s*(?:has\s+been\s+|was\s+)?spent\b(?:[^\n]*?\bon\s+(?:[^\n]*?\b)?card\b[^\n]*?)?(?:[^\n]*?\b(?:at|towards|to|for|on)\s+([^\n.;]+))?/i,

  // Generic "spent INR 499 at Amazon"
  /\bspent\s+(?:₹|\u20B9|rs\.?|inr)\s*([\d,]+(?:\.\d{1,2})?)(?:[^\n]*?\bon\s+(?:[^\n]*?\b)?card\b[^\n]*?)?(?:[^\n]*?\b(?:at|towards|to|for|on)\s+([^\n.;]+))?/i,

  // Generic "UPI payment/txn of ₹200 to ..."
  /\bupi\s+(?:txn|transaction|payment)\s+(?:of\s+)?(?:₹|\u20B9|rs\.?|inr)\s*([\d,]+(?:\.\d{1,2})?)\s+(?:to|at|for)\s+(.+)/i,

  // Generic bank fallback when "debited" / "withdrawn" / "SIP" appears anywhere with an amount
  /\b(?:debited|withdrawn)\b[^.\n]{0,60}?(?:₹|\u20B9|rs\.?|inr)\s*([\d,]+(?:\.\d{1,2})?)/i,
];

function parseAmount(raw: string): number {
  const cleaned = raw.replace(/,/g, '').trim();
  const value = Number(cleaned);
  return Number.isFinite(value) ? Number(value.toFixed(2)) : 0;
}

export function inferNotificationPaymentMethod(
  text: string
): ParsedPaymentMethod {
  if (
    /\b(upi(?:\s*ref|\s*id|\s*txn)?|vpa|gpay|google\s*pay|phonepe|paytm|bhim)\b/i.test(
      text
    ) ||
    /[a-z0-9._-]+@[a-z]{2,}/i.test(text)
  ) {
    return 'UPI';
  }
  if (
    /\b(a\/c|ac\s*[x*\d]+|acct|account|bank|card|neft|imps|rtgs|nach|ecs|sip|mutual\s*fund|folio|cdsl|nsdl|debited|withdrawn|atm|spent\s+on)\b/i.test(
      text
    )
  ) {
    return 'Bank Transfer';
  }
  return 'UPI';
}

function cleanMerchant(
  raw: string | undefined,
  fallbackLabel: string = 'Bank Debit'
): string {
  if (!raw) return fallbackLabel;

  let merchant = raw
    .trim()
    // Strip leading "UPI ID" / "VPA" labels
    .replace(/^(?:upi\s*id|vpa)\s*[:-]?\s*/i, '')
    // Strip trailing bank/app/date/security metadata
    .replace(
      /\s+(?:via|using|through|from)\s+(?:phonepe|gpay|google\s*pay|paytm|bhim|upi|nach|ecs|mandate|a\/c|acct|account)\b.*$/i,
      ''
    )
    .replace(
      /\s+(?:on\s+\d{1,2}[-/]\d{1,2}[-/]\d{2,4}|on\s+\d{1,2}\s+[a-z]{3,9}(?:\s+\d{2,4})?|ref\s*(?:no)?\.?|utr\b|upi\s*ref\b|avl\.?\s*bal\b|bal\b|folio(?:\s*no)?\.?|nav\b|not\s+you\b|if\s+not\b|call\s+\d+).*$/i,
      ''
    )
    .replace(/\s+(?:is\s+)?(?:successful|completed|done|processed)\b.*$/i, '')
    .replace(/[.;,:\s-]+$/g, '')
    .trim();

  // Avoid keeping bare card/account references if they slipped in as merchant
  if (/^(?:your\s+)?(?:hdfc|kotak|sbi|icici|axis)?\s*(?:bank\s*)?(?:card|a\/c|ac|acct|account)\s*[x*\d]+$/i.test(merchant)) {
    return fallbackLabel;
  }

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

  return merchant.slice(0, 100) || fallbackLabel;
}

export function extractUpiRef(text: string): string | undefined {
  const match = text.match(
    /\b(?:upi\s*ref(?:\s*no\.?)?|utr(?:\s*no\.?)?|rrn(?:\s*no\.?)?|ref(?:\s*no\.?)?)[:\s#-]*([a-zA-Z0-9]{6,36})\b/i
  );
  return match ? match[1].trim() : undefined;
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

const KNOWN_BRAND_EXTRA_PATTERN =
  /\b(zomato|swiggy|uber|ola|blinkit|amazon|irctc|zepto|bigbasket|dmart|d-mart|flipkart|myntra|ajio|nykaa|meesho|rapido|namma yatri|blusmart|airtel|jio|vodafone|bsnl|bescom|apollo|pharmeasy|1mg|medplus|netflix|spotify|hotstar|prime video|starbucks|mcdonalds|kfc|dominos|chaayos|blue tokai|chai point|cred|zerodha|groww|upstox|croma|decathlon|ikea|zara|westside|zudio|bookmyshow|makemytrip|goibibo|redbus|hpcl|bpcl|iocl|fastag|mutual fund|sip|nach|cdsl|nsdl|pvt ltd|private limited|llp|mart|store|supermarket|pharmacy|hospital|bakery|restaurant|travels|motors|enterprises)\b/i;

export function extractUpiVpa(text: string): string | undefined {
  const match = text.match(/\b([a-z0-9._-]+@[a-z0-9]{2,})\b/i);
  return match ? match[1].toLowerCase() : undefined;
}

export function isKnownBrandMerchant(
  merchant: string,
  fullText: string = ''
): boolean {
  const trimmed = merchant.trim();
  if (!trimmed) return false;

  // Check if merchant itself or its VPA handle prefix matches a known brand rule
  const handlePrefix = trimmed.includes('@') ? trimmed.split('@')[0] : trimmed;
  for (const rule of MERCHANT_CATEGORY_RULES) {
    if (rule.pattern.test(trimmed) || rule.pattern.test(handlePrefix)) {
      return true;
    }
  }
  if (
    KNOWN_BRAND_EXTRA_PATTERN.test(trimmed) ||
    KNOWN_BRAND_EXTRA_PATTERN.test(handlePrefix)
  ) {
    return true;
  }

  // Also check fullText for known brand category match only if recipient isn't a plain VPA
  if (!trimmed.includes('@') && fullText) {
    for (const rule of MERCHANT_CATEGORY_RULES) {
      if (rule.pattern.test(fullText)) {
        return true;
      }
    }
  }

  return false;
}

export function isPersonalOrGenericRecipient(
  merchant: string,
  fullText: string = ''
): boolean {
  const trimmed = merchant.trim();
  if (!trimmed) return true;
  if (isKnownBrandMerchant(trimmed, fullText)) return false;

  // Generic placeholders, VPA handles (name@okaxis, q123@ybl), phone numbers, or personal names
  if (
    /^(upi payment|bank debit|merchant|merchant name|unknown)$/i.test(trimmed) ||
    /^[a-z0-9._-]+@[a-z]{2,}$/i.test(trimmed) ||
    /^(?:\+?91[-\s]?)?\d{8,12}$/.test(trimmed)
  ) {
    return true;
  }

  // Any remaining unknown payee name without a matched brand is likely personal/local
  return true;
}

function cleanCreditSender(
  raw: string | undefined,
  fallbackLabel: string
): string {
  if (!raw) return fallbackLabel;
  // Prefer explicit `from <sender>` over transfer rail prefixes like `NEFT from ACME CORP`
  const fromMatch = raw.match(/\bfrom\s+(.+)$/i);
  let candidate = (fromMatch ? fromMatch[1] : raw)
    .trim()
    .replace(/^(?:money\s+received|payment\s+received|gpay|google\s*pay|phonepe|paytm|bhim)\s*[:-]?\s*/i, '')
    .replace(/^(?:neft|imps|rtgs|upi|ach|nach|transfer)(?:\s*\/\s*[a-z0-9_-]+)?\s*(?:from|by|via)?\s*/i, '')
    .replace(/\b(?:into|to)\s+(?:your\s+)?(?:kotak|hdfc|sbi|icici|axis)?\s*(?:bank\s*)?(?:a\/c|acct|account)\b.*$/i, '')
    .trim();

  if (!candidate) return fallbackLabel;
  return cleanMerchant(candidate, fallbackLabel);
}

function categorizeCreditSender(
  sender: string,
  fullText: string,
  paymentMethod: ParsedPaymentMethod
): string {
  const combined = `${sender} ${fullText}`;
  if (/\b(salary|payroll|paycheck|stipend|bonus|wages)\b/i.test(combined)) {
    return 'Salary';
  }
  if (/\b(freelance|invoice|client|consulting|payout)\b/i.test(combined)) {
    return 'Freelance';
  }
  return paymentMethod === 'UPI' ? 'UPI' : 'Other';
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
    return { matched: false, reason: 'Not a debit or credit transaction' };
  }

  const isInvestment = INVESTMENT_KEYWORDS.test(combined);
  for (const ignorePattern of IGNORE_PATTERNS) {
    if (ignorePattern.test(combined)) {
      // Do not ignore mutual fund / SIP allotment notifications containing "units credited" unless it's a refund
      if (isInvestment && !/\b(failed|declined|reversed|cancelled|canceled|refund)\b/i.test(combined)) {
        continue;
      }
      return { matched: false, reason: 'Not a debit or credit transaction' };
    }
  }

  const paymentMethod = inferNotificationPaymentMethod(combined);

  const isExplicitDebitSignal =
    /\b(debited|spent|withdrawn|paid\s+(?:₹|\u20B9|rs\.?|inr)|sent\s+(?:₹|\u20B9|rs\.?|inr)|money\s+sent)\b/i.test(
      combined
    ) ||
    (isInvestment && /\b(sip|nach|allotted|purchase)\b/i.test(combined));

  if (!isExplicitDebitSignal) {
    for (const rule of CREDIT_PATTERNS) {
      const match = combined.match(rule.pattern);
      if (!match) continue;

      const amount = parseAmount(match[rule.amountIndex] ?? '');
      if (amount <= 0) continue;

      const rawSender =
        rule.senderIndex !== undefined ? match[rule.senderIndex] : undefined;
      const fallbackLabel =
        paymentMethod === 'UPI' ? 'Money Received' : 'Bank Credit';
      const merchant = cleanCreditSender(rawSender, fallbackLabel);
      const category = categorizeCreditSender(merchant, combined, paymentMethod);
      const upiRef = extractUpiRef(combined);

      return {
        matched: true,
        type: 'income',
        amount,
        merchant,
        category,
        paymentMethod,
        upiRef,
        rawText: combined,
      };
    }
  }

  for (let i = 0; i < DEBIT_PATTERNS.length; i++) {
    const pattern = DEBIT_PATTERNS[i];
    const match = combined.match(pattern);
    if (!match) continue;

    // Pattern 0 captures (merchant/fund, amount) in reverse order ("Allotted X units in <fund> for Rs.<amount>")
    const rawAmount = i === 0 ? match[2] : match[1];
    const rawMerchant = i === 0 ? match[1] : match[2];

    const amount = parseAmount(rawAmount);
    if (amount <= 0) continue;

    const fallbackLabel = isInvestment
      ? 'SIP / Investment'
      : paymentMethod === 'UPI'
        ? 'UPI Payment'
        : 'Bank Debit';

    const merchant = cleanMerchant(rawMerchant, fallbackLabel);
    const category = categorizeUpiMerchant(merchant, combined);
    const upiRef = extractUpiRef(combined);

    return {
      matched: true,
      type: 'expense',
      amount,
      merchant,
      category,
      paymentMethod,
      upiRef,
      rawText: combined,
    };
  }

  return { matched: false, reason: 'Not a debit or credit transaction' };
}
