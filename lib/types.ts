export type Product = {
  id: string;
  name: string;
  description: string;
  price: number;
  imageUrl?: string;
  active: boolean;
  createdAt: string;
  updatedAt: string;
};

export type CartItem = {
  productId: string;
  quantity: number;
};

/** Estados internos persistidos para cada tentativa de checkout. */
export type CheckoutStatus =
  | "CHECKOUT_STARTED"
  | "PIX_GENERATED"
  | "PAYMENT_PENDING"
  | "PAID"
  | "EXPIRED"
  | "CANCELLED"
  | "ABANDONED"
  | "ERROR"
  // Compatibilidade de pedidos produzidos pela versão anterior.
  | "pending_payment"
  | "confirmed"
  | "processing"
  | "completed"
  | "cancelled";

export type OrderPayment = {
  provider: "marcha";
  marchaUuid?: string;
  status: string;
  pix?: {
    copyAndPaste: string;
    qrCodeImageBase64: string | null;
  };
};

export type Order = {
  id: string;
  /** Idempotency key criada no navegador e reutilizada ao recarregar a página. */
  checkoutId?: string;
  customerToken: string;
  buyer: {
    name: string;
    instagram: string;
    /** E-mail e CPF são exigidos pela Marcha para cobranças avulsas. */
    email?: string;
    phone?: string;
    taxId?: string;
  };
  items: Array<{
    productId: string;
    name: string;
    price: number;
    quantity: number;
  }>;
  total: number;
  status: CheckoutStatus;
  paymentStatus?: string;
  payment?: OrderPayment;
  paidAt?: string;
  marchaCreatedAt?: string;
  source?: string;
  utm?: {
    source?: string;
    medium?: string;
    campaign?: string;
  };
  marketingConsent?: boolean;
  consentedAt?: string;
  /** IDs de entrega da Marcha processados; usados para deduplicar webhooks. */
  processedWebhookEventIds?: string[];
  lastError?: string;
  createdAt: string;
  updatedAt: string;
};

export type Settings = {
  store: {
    name: string;
    description: string;
    supportEmail: string;
    currency: "BRL";
  };
  /** Empty means the ADMIN_PASSWORD environment variable is used. */
  adminPassword: string;
  notifications: {
    notifyOnNewOrder: boolean;
    discordWebhookUrl: string;
    pushcutUrl: string;
    pushcutApiKey: string;
  };
};

export type SafeSettings = Omit<Settings, "adminPassword"> & {
  hasAdminPassword: boolean;
  hasMarchaApiKey: boolean;
};

export type BankPlayer = {
  id: string;
  name: string;
  color: string;
  balance: number;
  joinedAt: string;
};

export type BankTransaction = {
  id: string;
  kind: "transfer" | "adjustment" | "system";
  from?: string;
  to?: string;
  amount: number;
  note: string;
  createdAt: string;
};

export type BankGame = {
  id: string;
  name: string;
  code: string;
  adminKey: string;
  initialBalance: number;
  createdAt: string;
  players: BankPlayer[];
  transactions: BankTransaction[];
};
