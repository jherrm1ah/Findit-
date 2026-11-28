// Spots the usual ways a scammer tries to take a buyer's payment off FindIt (where it isn't
// protected): a bank account number with payment words, "pay me directly" phrasing, or a link
// to WhatsApp/Telegram/a link shortener/another website. Lightweight on purpose: nothing is
// blocked. A flagged message is delivered with a warning to the person receiving it; a flagged
// listing goes to review and stays visible (lib/repo.ts). Returns the reason, or null.

const SAFE_HOSTS = ["shopwithfindit.com", "www.shopwithfindit.com"];

const OFF_PLATFORM_PHRASES: RegExp[] = [
  /\b(pay|send|transfer)\s+(the\s+)?(money|payment|cash|it)?\s*(directly|straight)\b/i,
  /\b(pay|transfer|send)\b[^.!?\n]{0,40}\b(my|this|our)\s+(bank\s+)?(account|acct|acc|opay|palmpay|moniepoint|kuda)\b/i,
  /\b(outside|off)\s+(of\s+)?(findit|the\s+app|this\s+app)\b/i,
  /\b(don'?t|do\s+not|no\s+need\s+to)\s+(pay|use)\s+(through|on|via|with)\s+(findit|the\s+app|this\s+app)\b/i,
];

const MONEY_WORDS = /\b(account|acct|acc|bank|transfer|pay|payment|opay|palmpay|moniepoint|kuda|gtb|gtbank|zenith|access|uba|first\s*bank)\b/i;
// A Nigerian bank account number (NUBAN) is 10 digits; allow spaces or dashes between groups.
const ACCOUNT_NUMBER = /(?<!\d)\d(?:[\s-]?\d){9}(?!\d)/;
const LINK = /\b((?:https?:\/\/|www\.)[^\s]+|wa\.me\/\S*|t\.me\/\S*|chat\.whatsapp\.com\/\S*|bit\.ly\/\S*|tinyurl\.com\/\S*|cutt\.ly\/\S*)/gi;

export function offPlatformSignal(text: string | null | undefined): string | null {
  if (!text) return null;
  const t = String(text);

  for (const m of t.match(LINK) ?? []) {
    const host = m
      .replace(/^https?:\/\//i, "")
      .replace(/^www\./i, "www.")
      .split(/[/?#]/)[0]
      .toLowerCase();
    if (!SAFE_HOSTS.includes(host)) return "Contains a link that leaves FindIt.";
  }
  if (OFF_PLATFORM_PHRASES.some((re) => re.test(t))) return "Asks for payment outside FindIt.";
  if (ACCOUNT_NUMBER.test(t) && MONEY_WORDS.test(t)) return "Contains a bank account number for payment.";
  return null;
}
