import { promises as fs } from "fs";
import path from "path";
import { getStore } from "@netlify/blobs";

import type { Order, Product, Settings } from "@/lib/types";

const dataDirectory = path.join(process.cwd(), "data");
const files = {
  products: path.join(dataDirectory, "products.json"),
  orders: path.join(dataDirectory, "orders.json"),
  settings: path.join(dataDirectory, "settings.json"),
};

// Netlify Functions have an ephemeral, read-only project filesystem. Keep the
// local JSON files for development, but use a site-wide Blobs store in a
// deployed Netlify runtime so changes survive function restarts and deploys.
const blobStoreName = "kngstores-data";
// Netlify exposes this context inside Functions at runtime. `NETLIFY` is a
// build-time flag and is not guaranteed to be available once a Function runs.
const isNetlifyRuntime = Boolean(process.env.NETLIFY_BLOBS_CONTEXT);

const defaultSettings: Settings = {
  store: {
    name: "Vento",
    description: "Produtos digitais e experiências que acompanham seu ritmo.",
    supportEmail: "suporte@exemplo.com",
    currency: "BRL",
  },
  adminPassword: "",
  notifications: {
    notifyOnNewOrder: true,
    discordWebhookUrl: "",
    pushcutUrl: "",
    pushcutApiKey: "",
  },
};

function isNetlifyRuntime() {
  return process.env.NETLIFY === "true" || Boolean(process.env.NETLIFY_BLOBS_CONTEXT);
}

/**
 * Netlify Blobs is deliberately loaded at runtime. This keeps `npm run dev`
 * usable before a Netlify deploy while the production build installs the
 * declared dependency. The API is only invoked inside Netlify functions.
 */
function blobStore() {
  const moduleName = "@netlify/blobs";
  // eslint-disable-next-line no-eval
  const packageExports = (eval("require") as NodeRequire)(moduleName) as { getStore: (name: string, options?: object) => any };
  return packageExports.getStore("kng-store", { consistency: "strong" });
}

async function readJson<T>(file: string, fallback: T): Promise<T> {
  if (isNetlifyRuntime) {
    const key = path.basename(file);
    const store = getStore(blobStoreName);
    const stored = await store.get(key, { type: "json" });

    if (stored !== null) {
      return stored as T;
    }

    // Preserve the starter data that ships with the application on the first
    // production read. Subsequent reads come from the persistent Blob.
    try {
      const content = await fs.readFile(file, "utf8");
      const initialData = JSON.parse(content) as T;
      await store.setJSON(key, initialData);
      return initialData;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
        throw error;
      }

      await store.setJSON(key, fallback);
      return fallback;
    }
  }

  try {
    const content = await fs.readFile(file, "utf8");
    return JSON.parse(content) as T;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      await fs.mkdir(dataDirectory, { recursive: true });
      await writeJson(file, fallback);
      return fallback;
    }
    throw error;
  }
}

async function writeJson<T>(file: string, data: T) {
  if (isNetlifyRuntime) {
    await getStore(blobStoreName).setJSON(path.basename(file), data);
    return;
  }

  await fs.mkdir(dataDirectory, { recursive: true });
  const temporaryFile = `${file}.tmp`;
  await fs.writeFile(temporaryFile, `${JSON.stringify(data, null, 2)}\n`, "utf8");
  await fs.rename(temporaryFile, file);
}

export async function getProducts() {
  if (!isNetlifyRuntime()) return readJson<Product[]>(files.products, []);
  const store = blobStore();
  const saved = await store.get("products/catalog", { type: "json", consistency: "strong" }) as Product[] | null;
  if (saved) return saved;
  const seed = await readJson<Product[]>(files.products, []);
  await store.setJSON("products/catalog", seed, { onlyIfNew: true });
  return seed;
}

export async function saveProducts(products: Product[]) {
  if (!isNetlifyRuntime()) return writeJson(files.products, products);
  await blobStore().setJSON("products/catalog", products);
}

export async function getOrders() {
  if (!isNetlifyRuntime()) return readJson<Order[]>(files.orders, []);
  const store = blobStore();
  const { blobs } = await store.list({ prefix: "orders/" });
  const values = await Promise.all(blobs.map((blob: { key: string }) => store.get(blob.key, { type: "json", consistency: "strong" }) as Promise<Order | null>));
  return values.filter((order: Order | null): order is Order => Boolean(order)).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function saveOrders(orders: Order[]) {
  if (!isNetlifyRuntime()) return writeJson(files.orders, orders);
  const store = blobStore();
  await Promise.all(orders.map((order) => store.setJSON(`orders/${order.id}`, order)));
}

export async function getOrder(id: string) {
  if (!isNetlifyRuntime()) return (await getOrders()).find((order) => order.id === id) || null;
  return blobStore().get(`orders/${id}`, { type: "json", consistency: "strong" }) as Promise<Order | null>;
}

export async function saveOrder(order: Order, onlyIfNew = false) {
  if (!isNetlifyRuntime()) {
    const orders = await getOrders();
    const index = orders.findIndex((candidate) => candidate.id === order.id);
    if (index >= 0) orders[index] = order;
    else orders.unshift(order);
    await saveOrders(orders);
    return { created: index < 0 };
  }
  const result = await blobStore().setJSON(`orders/${order.id}`, order, onlyIfNew ? { onlyIfNew: true } : undefined);
  return { created: Boolean(result.modified) };
}

export async function findOrderByCheckoutId(checkoutId: string) {
  if (!isNetlifyRuntime()) return (await getOrders()).find((order) => order.checkoutId === checkoutId) || null;
  const orderId = await blobStore().get(`checkout-index/${checkoutId}`, { type: "text", consistency: "strong" });
  return orderId ? getOrder(orderId) : null;
}

/** Atomically reserves a browser checkout ID in production to avoid duplicate PIX charges. */
export async function claimCheckoutId(checkoutId: string, orderId: string) {
  if (!isNetlifyRuntime()) return !(await findOrderByCheckoutId(checkoutId));
  const result = await blobStore().set(`checkout-index/${checkoutId}`, orderId, { onlyIfNew: true });
  return Boolean(result.modified);
}

export async function getSettings() {
  const settings = !isNetlifyRuntime()
    ? await readJson<Partial<Settings>>(files.settings, defaultSettings)
    : await (async () => {
      const store = blobStore();
      const saved = await store.get("settings/current", { type: "json", consistency: "strong" }) as Partial<Settings> | null;
      if (saved) return saved;
      const seed = await readJson<Partial<Settings>>(files.settings, defaultSettings);
      await store.setJSON("settings/current", seed, { onlyIfNew: true });
      return seed;
    })();
  return {
    // Do not spread persisted unknown/legacy keys here: older settings files
    // can contain a Marcha API key, which must never reach a client response.
    adminPassword: typeof settings.adminPassword === "string" ? settings.adminPassword : defaultSettings.adminPassword,
    store: { ...defaultSettings.store, ...settings.store },
    notifications: {
      ...defaultSettings.notifications,
      ...settings.notifications,
      // JSON has precedence after an administrator saves a value in the panel.
      // Environment variables make first-time local/production setup convenient.
      discordWebhookUrl: settings.notifications?.discordWebhookUrl || process.env.DISCORD_WEBHOOK_URL || "",
      pushcutUrl: settings.notifications?.pushcutUrl || process.env.PUSHCUT_URL || "",
      pushcutApiKey: settings.notifications?.pushcutApiKey || process.env.PUSHCUT_API_KEY || "",
    },
  } satisfies Settings;
}

export async function saveSettings(settings: Settings) {
  if (!isNetlifyRuntime()) return writeJson(files.settings, settings);
  await blobStore().setJSON("settings/current", settings);
}
