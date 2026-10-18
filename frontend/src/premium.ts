export type BillingPeriod = "monthly" | "yearly";
export type BillingCurrency = "usd" | "rub";

const FIXED_PREVIEW_PRICES = {
  usd: { monthly: 12, yearly: 96, symbol: "$", locale: "en-US" },
  rub: { monthly: 1200, yearly: 9600, symbol: "₽", locale: "ru-RU" }
} as const;

export function premiumQuote(currency: BillingCurrency, period: BillingPeriod) {
  const catalog = FIXED_PREVIEW_PRICES[currency];
  const amount = catalog[period];
  const perMonth = period === "yearly" ? amount / 12 : amount;
  const savingsPercent = Math.round(100 * (1 - catalog.yearly / (catalog.monthly * 12)));
  return {
    amount,
    perMonth,
    period,
    currency,
    symbol: catalog.symbol,
    savingsPercent,
    label: new Intl.NumberFormat(catalog.locale, {
      style: "currency", currency: currency === "usd" ? "USD" : "RUB",
      maximumFractionDigits: 0
    }).format(amount),
    perMonthLabel: new Intl.NumberFormat(catalog.locale, {
      style: "currency", currency: currency === "usd" ? "USD" : "RUB",
      maximumFractionDigits: 0
    }).format(perMonth)
  };
}
