declare global {
  interface Window {
    gtag?: (...args: unknown[]) => void;
  }
}

export function trackGooglePurchase(options: { transactionId: string; valueCents: number; items: Array<{ id: string; name: string; priceCents: number; quantity: number }> }) {
  if (typeof window === "undefined" || typeof window.gtag !== "function") return;
  window.gtag("event", "purchase", {
    transaction_id: options.transactionId,
    value: options.valueCents / 100,
    currency: "BRL",
    items: options.items.map((item) => ({ item_id: item.id, item_name: item.name, price: item.priceCents / 100, quantity: item.quantity })),
  });
}
