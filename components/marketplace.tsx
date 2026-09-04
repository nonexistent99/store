"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";

import { ArrowUpRight, Bag, Check, ChevronRight, Close, Copy, Spark } from "@/components/icons";
import { formatCurrency } from "@/lib/format";
import { trackGooglePurchase } from "@/lib/google-analytics-client";
import { trackMetaEvent } from "@/lib/meta-client";
import type { CartItem, Order, Product } from "@/lib/types";

type Store = { name: string; description: string; supportEmail: string; currency: "BRL" };
type ProductResponse = {
  products: Product[];
  store: Store;
  payments?: { pixEnabled: boolean };
};
type PublicOrder = Omit<Order, "customerToken">;

const customerTokenKey = "vento_customer_token";
const checkoutIdKey = "kng_checkout_id";

const trustPoints = [
  "Acesso individual real",
  "Ativacao imediata apos o PIX",
  "Preco abaixo do mercado",
  "Garantia de 30 dias",
];

const compatibleTools = ["Claude Code", "Cursor", "VS Code", "Cline", "Windsurf", "n8n"];

const valueProps = [
  {
    title: "Voce ativa hoje",
    description: "Voce escolhe o plano, paga no PIX e entra no fluxo de ativacao sem fila, sem enrolacao e sem depender de suporte la de fora.",
    proof: "PIX + ativacao no mesmo fluxo",
  },
  {
    title: "Voce paga menos para usar mais",
    description: "Voce leva assinatura individual de tecnologia/IA com preco abaixo do mercado, sem ter que bancar o custo cheio que normalmente trava a compra.",
    proof: "Oferta pensada para uso individual",
  },
  {
    title: "Voce nao compra e some",
    description: "Se pintar duvida de ativacao, chave ou uso, voce tem suporte visivel para nao perder tempo justo quando quer comecar.",
    proof: "Suporte humano + garantia visivel",
  },
];

const comparisonRows = [
  { label: "Preco abaixo do mercado", kng: "Sim", official: "Nao", shared: "Instavel" },
  { label: "Assinatura individual", kng: "Sim", official: "Sim", shared: "Nem sempre" },
  { label: "Ativacao imediata", kng: "Sim", official: "Nem sempre", shared: "Raro" },
  { label: "Suporte que responde", kng: "Sim", official: "Basico", shared: "Incerto" },
  { label: "Garantia + reembolso", kng: "30 dias", official: "Limitado", shared: "Quase nunca" },
];

const comparisonHighlights = [
  {
    title: "Compra simples",
    description: "Voce entende a oferta rapido, paga no PIX e sai com um caminho claro para ativar ainda hoje.",
  },
  {
    title: "Uso individual",
    description: "Nada de depender de conta compartilhada, acesso incerto ou improviso para trabalhar.",
  },
  {
    title: "Menos risco",
    description: "Preco abaixo do mercado, suporte humano e garantia visivel para a decisao ficar mais leve.",
  },
];

const clientFeedbacks = [
  {
    src: "/feedback-cliente-02.webp",
    alt: "Print de feedback positivo de cliente da Kng Store",
    label: "Feedback real",
    caption: "Cliente validando que a experiencia fez sentido para comprar e ativar.",
  },
  {
    src: "/feedback-cliente-04.webp",
    alt: "Referencia visual de cliente satisfeito com a compra na Kng Store",
    label: "Cliente satisfeito",
    caption: "Prova visual anonymizada para mostrar que a oferta ja gira com gente real.",
  },
  {
    src: "/feedback-cliente-06.webp",
    alt: "Print de conversa de cliente com retorno positivo sobre o acesso",
    label: "Ativacao aprovada",
    caption: "Acesso entregue e percepcao positiva sobre o que foi prometido na oferta.",
  },
  {
    src: "/feedback-cliente-07.webp",
    alt: "Print de feedback positivo de cliente apos compra",
    label: "Experiencia validada",
    caption: "Mais um registro real para tirar a sensacao de compra no escuro.",
  },
  {
    src: "/feedback-cliente-09.webp",
    alt: "Print de mensagem de cliente elogiando o resultado da compra",
    label: "Compra acontecendo",
    caption: "Referencia visual de cliente real que entrou e concluiu a decisao.",
  },
];

const scrollLinkedFeedbacks = [...clientFeedbacks, ...clientFeedbacks];

const faqItems = [
  {
    question: "O acesso e individual?",
    answer: "Sim. Voce compra para usar no seu fluxo, com foco em assinatura individual de tecnologia/IA e sem depender de conta compartilhada ou improviso.",
  },
  {
    question: "Em quanto tempo eu recebo?",
    answer: "O checkout gera o PIX na hora e seu pedido entra no fluxo de ativacao assim que o pagamento confirma. A ideia aqui e fazer voce usar hoje, nao algum dia.",
  },
  {
    question: "Por que o preco esta abaixo do mercado?",
    answer: "Porque a oferta foi montada para quem quer uso individual sem pagar o topo do mercado. O objetivo nao e parecer premium no preco. E fazer voce entrar.",
  },
  {
    question: "Tem garantia?",
    answer: "Sim. Voce compra com garantia de 30 dias e dinheiro de volta para reduzir o risco da decisao e deixar claro que a compra nao termina no checkout.",
  },
  {
    question: "Vou ter suporte se travar?",
    answer: "Vai. O suporte fica visivel na pagina e no pos-compra porque a proposta e simples: se voce pagar hoje, precisa conseguir ativar sem ficar rodando em circulos.",
  },
];

function getCustomerToken() {
  const storedToken = window.localStorage.getItem(customerTokenKey);
  if (storedToken) return storedToken;
  const newToken = window.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  window.localStorage.setItem(customerTokenKey, newToken);
  return newToken;
}

function getCheckoutId() {
  const current = window.localStorage.getItem(checkoutIdKey);
  if (current) return current;
  const next = window.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  window.localStorage.setItem(checkoutIdKey, next);
  return next;
}

function clearCheckoutId() {
  window.localStorage.removeItem(checkoutIdKey);
}

function sanitizeDescription(value: string) {
  return value.replace(/^\s*-\s*/, "").trim();
}

function featuredPlan(products: Product[]) {
  return products.find((product) => /10x/i.test(product.name)) || products.find((product) => /20x/i.test(product.name)) || products[0] || null;
}

function entryPlan(products: Product[]) {
  return [...products].sort((a, b) => a.price - b.price)[0] || null;
}

function ProductVisual({ product, highlight, showName = true }: { product: Product; highlight?: string; showName?: boolean }) {
  const imageUrl = product.imageUrl?.trim() || "https://i.imgur.com/Ch2ODUB.png";
  if (imageUrl) {
    return (
      <div className="relative h-full w-full overflow-hidden rounded-[1.4rem]">
        <img src={imageUrl} alt={`Imagem do ${product.name}`} className="h-full w-full object-contain opacity-95" />
        <div className="absolute inset-0 bg-gradient-to-t from-ink via-ink/35 to-transparent" />
        <div className="absolute bottom-4 left-4 right-4">
          <p className="text-[10px] font-bold uppercase tracking-[.2em] text-mint/85">{highlight || "Kng Store"}</p>
          {showName ? (
            <p className="mt-1 font-display text-2xl leading-none tracking-[-.07em] text-mist">{product.name}</p>
          ) : (
            <p className="mt-2 text-[10px] font-bold uppercase tracking-[.18em] text-mist/58">Acesso privado</p>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="relative flex h-full w-full items-end overflow-hidden rounded-[1.4rem] bg-gradient-to-br from-[#c7ff72] via-[#86b9a6] to-[#273c3d] p-5 text-ink">
      <span className="absolute -right-5 -top-9 font-display text-[9rem] leading-none text-white/20">{product.name.slice(0, 1).toUpperCase()}</span>
      <div className="relative">
        <p className="text-[10px] font-bold uppercase tracking-[.2em]">{highlight || "Kng Store"}</p>
        {showName ? (
          <p className="mt-1 font-display text-3xl leading-[.9] tracking-[-.08em]">{product.name}</p>
        ) : (
          <p className="mt-2 text-[10px] font-bold uppercase tracking-[.18em] text-ink/70">Acesso privado</p>
        )}
      </div>
    </div>
  );
}

function PixCheckout({
  order,
  currency,
  onClose,
  onPaid,
}: {
  order: PublicOrder;
  currency: "BRL";
  onClose: () => void;
  onPaid: (order: PublicOrder) => void;
}) {
  const [current, setCurrent] = useState(order);
  const [copied, setCopied] = useState(false);
  const pix = current.payment?.pix;
  const paid = current.status === "PAID" || current.status === "confirmed" || current.status === "processing" || current.status === "completed";
  const cancelled = current.status === "EXPIRED" || current.status === "CANCELLED" || current.status === "cancelled";
  const onPaidRef = useRef(onPaid);
  onPaidRef.current = onPaid;

  useEffect(() => {
    if (paid || cancelled) return;
    const token = window.localStorage.getItem(customerTokenKey);
    if (!token) return;

    let cancelledPoll = false;

    async function poll() {
      try {
        const response = await fetch(`/api/orders/${encodeURIComponent(order.id)}?customerToken=${encodeURIComponent(token || "")}`);
        const data = await response.json();
        if (!response.ok || cancelledPoll || !data.order) return;
        setCurrent(data.order as PublicOrder);
        if (data.order.status === "PAID" || data.order.status === "confirmed" || data.order.status === "processing" || data.order.status === "completed") {
          onPaidRef.current(data.order as PublicOrder);
        }
      } catch {
        // Mantem o QR Code visivel mesmo se a rede oscilar.
      }
    }

    const interval = window.setInterval(poll, 3500);
    void poll();
    return () => {
      cancelledPoll = true;
      window.clearInterval(interval);
    };
  }, [cancelled, order.id, paid]);

  async function copyPix() {
    if (!pix?.copyAndPaste) return;
    try {
      await navigator.clipboard.writeText(pix.copyAndPaste);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="fixed inset-0 z-[80] grid place-items-center bg-ink/80 px-4 py-8 backdrop-blur-sm">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="pix-title"
        className="relative w-full max-w-md overflow-hidden rounded-3xl border border-mist/15 bg-panel p-5 shadow-glow sm:p-7"
      >
        <button
          onClick={onClose}
          className="focus-ring absolute right-4 top-4 grid h-9 w-9 place-items-center rounded-full text-mist/50 transition hover:bg-mist/10 hover:text-mist"
          aria-label="Fechar pagamento"
        >
          <Close className="h-4 w-4" />
        </button>

        {paid ? (
          <div className="text-center">
            <span className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-mint text-ink">
              <Check className="h-6 w-6" />
            </span>
            <h2 id="pix-title" className="mt-5 font-display text-3xl tracking-[-.08em]">Pagamento confirmado.</h2>
            <p className="mt-3 text-sm leading-6 text-mist/60">Seu pedido entrou no fluxo de ativacao. Se precisar, o suporte acompanha voce pelo WhatsApp.</p>
            <a
              href="https://wa.me/5562981918641"
              target="_blank"
              rel="noreferrer"
              className="focus-ring mt-5 flex h-12 w-full items-center justify-center rounded-lg bg-mint text-sm font-bold text-ink"
            >
              Falar com o suporte
            </a>
          </div>
        ) : cancelled ? (
          <div className="text-center">
            <h2 id="pix-title" className="mt-2 font-display text-3xl tracking-[-.08em]">PIX expirado.</h2>
            <p className="mt-3 text-sm leading-6 text-mist/60">Gere um novo codigo no checkout para continuar.</p>
          </div>
        ) : (
          <>
            <p className="text-[11px] font-bold uppercase tracking-[.22em] text-mint">checkout pix</p>
            <h2 id="pix-title" className="mt-2 font-display text-3xl tracking-[-.08em]">Finalize sem friccao.</h2>
            <p className="mt-2 text-sm leading-6 text-mist/60">O QR Code aparece na hora para voce pagar e seguir para a ativacao.</p>
            <div className="mt-5 grid place-items-center rounded-2xl bg-mist p-4">
              {pix?.qrCodeImageBase64 ? (
                <img src={`data:image/png;base64,${pix.qrCodeImageBase64}`} alt="QR Code PIX" className="h-56 w-56 rounded-lg" />
              ) : (
                <p className="px-4 py-16 text-center text-sm text-ink/70">Use o codigo copia e cola abaixo.</p>
              )}
            </div>
            <div className="mt-4 flex items-end justify-between">
              <span className="text-sm text-mist/55">Total</span>
              <span className="font-display text-3xl tracking-[-.07em] text-mint">{formatCurrency(current.total, currency)}</span>
            </div>
            <button
              type="button"
              onClick={() => void copyPix()}
              className="focus-ring mt-4 flex h-12 w-full items-center justify-center gap-2 rounded-lg border border-mist/20 text-sm font-bold transition hover:border-mint hover:text-mint"
            >
              <Copy className="h-4 w-4" />
              {copied ? "Codigo copiado" : "Copiar codigo PIX"}
            </button>
            <p className="mt-4 text-center text-xs text-mist/45">Pedido {current.id} · Status: {current.paymentStatus || "PENDENTE"}</p>
            <button type="button" onClick={() => window.location.reload()} className="focus-ring mt-3 w-full text-xs font-bold text-mint">
              Atualizar status do pagamento
            </button>
          </>
        )}
      </div>
    </div>
  );
}

export function Marketplace() {
  const router = useRouter();
  const [products, setProducts] = useState<Product[]>([]);
  const [store, setStore] = useState<Store>({
    name: "Kng Store",
    description: "Acesso individual de tecnologia e IA com preco abaixo do mercado.",
    supportEmail: "kngstores@gmail.com",
    currency: "BRL",
  });
  const [pixEnabled, setPixEnabled] = useState(true);
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [message, setMessage] = useState("");
  const [cart, setCart] = useState<CartItem[]>([]);
  const [buyer, setBuyer] = useState({ name: "", instagram: "", phone: "", email: "", taxId: "" });
  const [marketingConsent, setMarketingConsent] = useState(false);
  const [pendingOrder, setPendingOrder] = useState<PublicOrder | null>(null);
  const [socialProofProgress, setSocialProofProgress] = useState(0);
  const [vslStarted, setVslStarted] = useState(false);
  const socialProofSectionRef = useRef<HTMLElement | null>(null);
  const vslRef = useRef<HTMLVideoElement | null>(null);
  const viewContentTrackedRef = useRef(false);
  const checkoutTrackedRef = useRef(false);

  useEffect(() => {
    fetch("/api/products")
      .then(async (response) => {
        if (!response.ok) throw new Error();
        return response.json() as Promise<ProductResponse>;
      })
      .then((data) => {
        const activeProducts = [...data.products].sort((a, b) => b.price - a.price);
        setProducts(activeProducts);
        setStore(data.store);
        setPixEnabled(data.payments?.pixEnabled !== false);
        if (!viewContentTrackedRef.current) {
          viewContentTrackedRef.current = true;
          trackMetaEvent("ViewContent", {
            content_name: "Planos Claude Code KNG",
            content_category: "assinatura digital",
            content_ids: activeProducts.map((product) => product.id),
            currency: "BRL",
          });
        }
      })
      .catch(() => setMessage("Nao foi possivel carregar a oferta agora."))
      .finally(() => setIsLoading(false));
  }, []);

  useEffect(() => {
    let frame = 0;

    const updateProgress = () => {
      frame = 0;
      const section = socialProofSectionRef.current;
      if (!section) return;
      const rect = section.getBoundingClientRect();
      const viewportHeight = window.innerHeight || 1;
      const progress = (viewportHeight - rect.top) / (rect.height + viewportHeight);
      setSocialProofProgress(Math.max(0, Math.min(1, progress)));
    };

    const requestUpdate = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(updateProgress);
    };

    requestUpdate();
    window.addEventListener("scroll", requestUpdate, { passive: true });
    window.addEventListener("resize", requestUpdate);

    return () => {
      if (frame) window.cancelAnimationFrame(frame);
      window.removeEventListener("scroll", requestUpdate);
      window.removeEventListener("resize", requestUpdate);
    };
  }, []);

  useEffect(() => {
    const video = vslRef.current;
    if (!video) return;

    if (!vslStarted) {
      video.pause();
      video.muted = true;
    }

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting && !vslStarted) {
          video.pause();
          video.muted = true;
        }
      },
      { threshold: 0.45 },
    );

    observer.observe(video);
    return () => observer.disconnect();
  }, [vslStarted]);

  const featured = useMemo(() => featuredPlan(products), [products]);
  const cheapest = useMemo(() => entryPlan(products), [products]);
  const socialProofTrackStyle = useMemo(
    () => ({ transform: `translate3d(-${(socialProofProgress * 50).toFixed(2)}%, 0, 0)` }),
    [socialProofProgress],
  );
  const selectedItems = useMemo(
    () => cart.flatMap((item) => {
      const product = products.find((candidate) => candidate.id === item.productId);
      return product ? [{ ...product, quantity: item.quantity }] : [];
    }),
    [cart, products],
  );
  const selectedPlan = selectedItems[0] || null;
  const total = selectedItems.reduce((sum, item) => sum + item.price * item.quantity, 0);

  function selectPlan(productId: string) {
    setCart([{ productId, quantity: 1 }]);
    const product = products.find((candidate) => candidate.id === productId);
    if (product) {
      trackMetaEvent("SelectPlan", {
        content_ids: [product.id],
        content_name: product.name,
        value: product.price / 100,
        currency: "BRL",
      });
    }
    window.requestAnimationFrame(() => {
      document.getElementById("checkout")?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  }

  function markCheckoutStarted() {
    if (checkoutTrackedRef.current || !selectedPlan) return;
    checkoutTrackedRef.current = true;
    trackMetaEvent("InitiateCheckout", {
      content_ids: [selectedPlan.id],
      content_name: selectedPlan.name,
      value: selectedPlan.price / 100,
      currency: "BRL",
      num_items: 1,
    });
  }

  function handlePaid(order: PublicOrder) {
    const sentKey = `kng_purchase_${order.id}`;
    if (!window.localStorage.getItem(sentKey)) {
      window.localStorage.setItem(sentKey, "sent");
      const eventId = `purchase_${order.id}`;
      trackMetaEvent("Purchase", {
        content_ids: order.items.map((item) => item.productId),
        content_name: order.items.map((item) => item.name).join(", "),
        value: order.total / 100,
        currency: "BRL",
        order_id: order.id,
      }, eventId);
      trackGooglePurchase({
        transactionId: order.id,
        valueCents: order.total,
        items: order.items.map((item) => ({ id: item.productId, name: item.name, priceCents: item.price, quantity: item.quantity })),
      });
      const customerToken = window.localStorage.getItem(customerTokenKey);
      if (customerToken) {
        void fetch("/api/meta/events", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          keepalive: true,
          body: JSON.stringify({ orderId: order.id, customerToken, eventId }),
        });
      }
    }
    clearCheckoutId();
    window.setTimeout(() => router.push("/marketplace/meus-pedidos"), 1200);
  }

  function clearPlan() {
    setCart([]);
  }

  async function playVsl() {
    const video = vslRef.current;
    if (!video) return;

    try {
      video.muted = false;
      setVslStarted(true);
      await video.play();
    } catch {
      setVslStarted(true);
    }
  }

  async function submitOrder(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedItems.length) return;

    setIsSubmitting(true);
    setMessage("");

    try {
      const response = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          buyer,
          items: cart,
          customerToken: getCustomerToken(),
          checkoutId: getCheckoutId(),
          marketingConsent,
          source: window.location.pathname,
          utm: Object.fromEntries(
            ["utm_source", "utm_medium", "utm_campaign"].map((key) => [
              key.replace("utm_", ""),
              new URLSearchParams(window.location.search).get(key) || undefined,
            ]),
          ),
        }),
      });

      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Nao foi possivel gerar o PIX.");
      setPendingOrder(data.order as PublicOrder);
    } catch (error) {
      clearCheckoutId();
      setMessage(error instanceof Error ? error.message : "Nao foi possivel gerar o PIX.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="grain site-grid min-h-screen bg-ink text-mist">
      <a
        href="#oferta"
        className="focus-ring sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-[60] focus:rounded-md focus:bg-mint focus:px-4 focus:py-2 focus:text-ink"
      >
        Ir para a oferta
      </a>

      <header className="sticky top-0 z-40 border-b border-mist/10 bg-ink/85 backdrop-blur">
        <div className="mx-auto flex w-full max-w-7xl items-center justify-between px-5 py-4 sm:px-8 lg:px-10">
          <a href="/" className="focus-ring flex items-center gap-3 rounded-sm" aria-label={`${store.name}, inicio`}>
            <img src="/kng-logo.jpg" alt="Logo KNG Store" className="h-10 w-10 rounded-lg object-cover" />
            <span className="font-display text-lg tracking-[-.08em]">{store.name}</span>
          </a>
          <div className="flex items-center gap-2">
            <a href="/marketplace/meus-pedidos" className="focus-ring hidden rounded-full px-4 py-2 text-sm text-mist/70 transition hover:text-mist sm:block">
              Meus pedidos
            </a>
            <a href="#checkout" className="focus-ring flex items-center gap-2 rounded-full border border-mist/20 bg-panel/85 px-4 py-2 text-sm transition hover:border-mint/70">
              <Bag className="h-4 w-4 text-mint" />
              <span>{selectedPlan ? "Plano selecionado" : "Escolher plano"}</span>
            </a>
          </div>
        </div>
      </header>

      <main>
        <section className="relative overflow-hidden">
          <div className="absolute inset-x-0 top-0 h-[36rem] bg-[radial-gradient(circle_at_top_right,rgba(184,241,93,.18),transparent_30%),radial-gradient(circle_at_left,rgba(255,255,255,.05),transparent_24%)]" />
          <div className="mx-auto grid max-w-7xl gap-12 px-5 pb-16 pt-14 sm:px-8 lg:grid-cols-[minmax(0,1.08fr)_430px] lg:px-10 lg:pb-24 lg:pt-20">
            <div className="relative">
              <p className="reveal flex items-center gap-2 text-[11px] font-bold uppercase tracking-[.22em] text-mint">
                <Spark className="h-4 w-4" />
                assinatura individual de tecnologia e IA
              </p>
              <h1 className="reveal mt-6 max-w-5xl font-display text-[clamp(3.5rem,8vw,7.5rem)] leading-[.82] tracking-[-.105em] text-mist">
                Voce quer IA individual.
                <br />
                <span className="text-mint">Nao quer pagar caro por isso.</span>
              </h1>
              <p className="reveal-delay mt-6 max-w-2xl text-base leading-8 text-mist/72 sm:text-lg">
                Hoje voce entra com assinatura individual de tecnologia/IA, ativacao imediata e suporte real. Voce escolhe o plano, paga no PIX e usa com preco abaixo do mercado em vez de travar sua compra no valor cheio.
              </p>

              <div className="mt-8 flex flex-wrap gap-3">
                {trustPoints.map((point) => (
                  <span key={point} className="rounded-full border border-mist/15 bg-mist/[.04] px-4 py-2 text-[11px] font-bold uppercase tracking-[.16em] text-mist/72">
                    {point}
                  </span>
                ))}
              </div>

              <div className="mt-10 flex flex-wrap gap-3">
                <button
                  type="button"
                  onClick={() => featured && selectPlan(featured.id)}
                  className="focus-ring inline-flex items-center gap-2 rounded-full bg-mint px-5 py-3 text-sm font-bold text-ink transition hover:bg-[#d5ff8a]"
                >
                  Quero ativar hoje
                  <ChevronRight className="h-4 w-4" />
                </button>
                <a href="#comparacao" className="focus-ring inline-flex items-center gap-2 rounded-full border border-mist/18 px-5 py-3 text-sm font-bold text-mist transition hover:border-mint hover:text-mint">
                  Ver comparacao
                  <ArrowUpRight className="h-4 w-4" />
                </a>
              </div>

              <div className="mt-12 grid gap-4 sm:grid-cols-3">
                <div className="rounded-2xl border border-mist/12 bg-panel/70 p-4">
                  <p className="text-[10px] font-bold uppercase tracking-[.18em] text-mint">A partir de</p>
                  <p className="mt-3 font-display text-3xl tracking-[-.08em]">{cheapest ? formatCurrency(cheapest.price, store.currency) : "Carregando..."}</p>
                  <p className="mt-2 text-sm leading-6 text-mist/58">Voce entra no menor plano sem bater de frente com o preco cheio do mercado.</p>
                </div>
                <div className="rounded-2xl border border-mist/12 bg-panel/70 p-4">
                  <p className="text-[10px] font-bold uppercase tracking-[.18em] text-mint">Compradores ativos</p>
                  <p className="mt-3 font-display text-3xl tracking-[-.08em]">{products.length || "—"}</p>
                  <p className="mt-2 text-sm leading-6 text-mist/58">Planos ativos disponíveis para comparar na vitrine.</p>
                </div>
                <div className="rounded-2xl border border-mist/12 bg-panel/70 p-4">
                  <p className="text-[10px] font-bold uppercase tracking-[.18em] text-mint">Ative agora</p>
                  <p className="mt-3 font-display text-3xl tracking-[-.08em]">Imediato</p>
                  <p className="mt-2 text-sm leading-6 text-mist/58">Voce paga, gera o PIX na hora e ja entra no fluxo de ativacao e suporte.</p>
                </div>
              </div>
            </div>

            <aside className="relative lg:pt-6">
              <div className="rounded-[2rem] border border-mint/20 bg-panel/95 p-5 shadow-glow sm:p-6">
                <div className="rounded-[1.6rem] border border-mist/12 bg-[#0d1416] p-4">
                  <div className="aspect-[1.1] overflow-hidden rounded-[1.4rem] bg-[#172022]">
                    {featured ? <ProductVisual product={featured} highlight="Plano em destaque" showName={false} /> : <div className="h-full animate-pulse rounded-[1.4rem] bg-mist/5" />}
                  </div>
                </div>

                <div className="mt-6 flex items-start justify-between gap-4">
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-[.18em] text-mint">Oferta principal</p>
                    <h2 className="mt-2 font-display text-4xl leading-[.88] tracking-[-.08em]">
                      {featured ? featured.name : "Carregando plano"}
                    </h2>
                  </div>
                  <span className="rounded-full border border-mint/30 bg-mint/10 px-3 py-1 text-[10px] font-bold uppercase tracking-[.16em] text-mint">
                    Mais popular
                  </span>
                </div>

                <div className="mt-5 flex items-end justify-between gap-4 border-b border-mist/10 pb-5">
                  <div>
                    <p className="text-sm text-mist/58">Voce paga hoje</p>
                    <p className="mt-1 font-display text-5xl tracking-[-.08em] text-mint">
                      {featured ? formatCurrency(featured.price, store.currency) : "--"}
                    </p>
                  </div>
                  <p className="max-w-[10rem] text-right text-xs leading-5 text-mist/55">
                    O melhor equilibrio entre preco, uso diario e entrada rapida.
                  </p>
                </div>

                <div className="mt-4 flex flex-wrap gap-2 border-b border-mist/10 pb-5">
                  <span className="rounded-full border border-mist/15 bg-mist/[.03] px-3 py-1 text-[10px] font-bold uppercase tracking-[.16em] text-mist/60">Abaixo do mercado</span>
                  <span className="rounded-full border border-mist/15 bg-mist/[.03] px-3 py-1 text-[10px] font-bold uppercase tracking-[.16em] text-mist/60">Ativacao imediata</span>
                  <span className="rounded-full border border-mist/15 bg-mist/[.03] px-3 py-1 text-[10px] font-bold uppercase tracking-[.16em] text-mist/60">Garantia + suporte</span>
                </div>

                <ul className="mt-5 space-y-3 text-sm text-mist/70">
                  <li className="flex gap-3">
                    <span className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full bg-mint text-ink"><Check className="h-3.5 w-3.5" /></span>
                    Voce ativa hoje sem pagar o topo do mercado.
                  </li>
                  <li className="flex gap-3">
                    <span className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full bg-mint text-ink"><Check className="h-3.5 w-3.5" /></span>
                    Voce compra para usar no seu fluxo, sem depender de conta compartilhada.
                  </li>
                  <li className="flex gap-3">
                    <span className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full bg-mint text-ink"><Check className="h-3.5 w-3.5" /></span>
                    Voce recebe suporte visivel e garantia de 30 dias para entrar sem medo.
                  </li>
                </ul>

                <button
                  type="button"
                  onClick={() => featured && selectPlan(featured.id)}
                  className="focus-ring mt-6 flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-mint text-sm font-bold text-ink transition hover:bg-[#d5ff8a]"
                >
                  Quero este plano hoje
                  <ChevronRight className="h-4 w-4" />
                </button>

                <p className="mt-4 text-center text-xs text-mist/45">PIX · ativacao imediata · suporte humano · garantia de 30 dias</p>
              </div>
            </aside>
          </div>
        </section>

        <section className="border-y border-mist/10 bg-panel/55 py-3">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-3 overflow-hidden px-5 text-[11px] font-bold uppercase tracking-[.2em] text-mist/60 sm:px-8 lg:px-10">
            {compatibleTools.map((tool, index) => (
              <span key={tool} className="contents">
                {index > 0 ? <span className="text-mint">✳</span> : null}
                <span>{tool}</span>
              </span>
            ))}
          </div>
        </section>

        <section className="mx-auto max-w-7xl px-5 py-16 sm:px-8 lg:px-10">
          <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[.22em] text-mint">01 / por que converte</p>
              <h2 className="mt-2 font-display text-4xl tracking-[-.08em]">Voce compra porque o ganho fica obvio.</h2>
            </div>
            <p className="max-w-lg text-sm leading-6 text-mist/58">
              Aqui a copy nao gira em volta do produto. Ela gira em volta de voce: entrar rapido, pagar menos e nao ficar travado quando quiser usar IA de verdade.
            </p>
          </div>

          <div className="grid gap-4 lg:grid-cols-3">
            {valueProps.map((item) => (
              <article key={item.title} className="rounded-3xl border border-mist/12 bg-panel/75 p-6 shadow-glow">
                <p className="text-[10px] font-bold uppercase tracking-[.18em] text-mint">beneficio</p>
                <h3 className="mt-3 font-display text-3xl leading-[.95] tracking-[-.08em]">{item.title}</h3>
                <p className="mt-4 text-sm leading-7 text-mist/62">{item.description}</p>
                <p className="mt-5 text-[11px] font-bold uppercase tracking-[.16em] text-mint/85">{item.proof}</p>
              </article>
            ))}
          </div>
        </section>

        <section id="comparacao" className="mx-auto max-w-7xl px-5 py-4 sm:px-8 lg:px-10">
          <div className="overflow-hidden rounded-[2rem] border border-mint/15 bg-[radial-gradient(circle_at_top_right,rgba(184,241,93,.16),transparent_28%),linear-gradient(180deg,rgba(17,25,28,.96),rgba(10,15,17,.96))] p-5 shadow-glow sm:p-7">
            <div className="grid gap-6">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-[.22em] text-mint">02 / comparacao</p>
                <h2 className="mt-2 max-w-3xl font-display text-4xl tracking-[-.08em]">Por que voce fecha aqui e nao no mercado cheio.</h2>
                <p className="mt-4 max-w-2xl text-sm leading-7 text-mist/65">
                  Voce nao precisa comparar vinte coisas. So precisa ver quem entrega acesso individual, suporte e preco abaixo do mercado sem complicar sua compra.
                </p>

                <div className="mt-6 grid gap-3 sm:grid-cols-3">
                  {comparisonHighlights.map((item) => (
                    <article key={item.title} className="rounded-[1.6rem] border border-mist/12 bg-mist/[.03] p-4">
                      <p className="text-[10px] font-bold uppercase tracking-[.16em] text-mint">vantagem real</p>
                      <h3 className="mt-3 font-display text-2xl leading-[.94] tracking-[-.07em]">{item.title}</h3>
                      <p className="mt-3 text-sm leading-6 text-mist/60">{item.description}</p>
                    </article>
                  ))}
                </div>
              </div>


            </div>

            <div className="mt-8 overflow-hidden rounded-[1.8rem] border border-mist/10 bg-[#0c1214]">
              <div className="hidden md:block">
                <div className="grid grid-cols-[1.2fr_.9fr_.9fr_.9fr] bg-mist/[.04] text-[10px] font-bold uppercase tracking-[.16em] text-mist/55">
                  <div className="px-5 py-4">Criterio</div>
                  <div className="border-l border-mist/10 bg-mint/10 px-5 py-4 text-mint">Kng Store</div>
                  <div className="border-l border-mist/10 px-5 py-4">Assinatura oficial</div>
                  <div className="border-l border-mist/10 px-5 py-4">Acesso compartilhado</div>
                </div>
                {comparisonRows.map((row) => (
                  <div key={row.label} className="grid grid-cols-[1.2fr_.9fr_.9fr_.9fr] border-t border-mist/10 text-sm">
                    <div className="px-5 py-4 text-mist">{row.label}</div>
                    <div className="border-l border-mist/10 bg-mint/5 px-5 py-4 font-bold text-mint">{row.kng}</div>
                    <div className="border-l border-mist/10 px-5 py-4 text-mist/65">{row.official}</div>
                    <div className="border-l border-mist/10 px-5 py-4 text-mist/65">{row.shared}</div>
                  </div>
                ))}
              </div>

              <div className="grid gap-3 p-3 md:hidden">
                {comparisonRows.map((row) => (
                  <article key={row.label} className="rounded-[1.4rem] border border-mist/10 bg-mist/[.03] p-4">
                    <p className="text-sm font-bold text-mist">{row.label}</p>
                    <div className="mt-4 grid gap-2 text-xs uppercase tracking-[.14em] text-mist/55">
                      <div className="flex items-center justify-between rounded-xl bg-mint/10 px-3 py-2 text-mint">
                        <span>Kng Store</span>
                        <span className="font-bold">{row.kng}</span>
                      </div>
                      <div className="flex items-center justify-between rounded-xl border border-mist/10 px-3 py-2">
                        <span>Assinatura oficial</span>
                        <span>{row.official}</span>
                      </div>
                      <div className="flex items-center justify-between rounded-xl border border-mist/10 px-3 py-2">
                        <span>Acesso compartilhado</span>
                        <span>{row.shared}</span>
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* VSL em tamanho completo */}
        <section className="px-0 py-10 sm:py-14">
          <div className="mx-auto max-w-[1400px] px-4 sm:px-8">
            <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-[.22em] text-mint">vsl da oferta</p>
                <h2 className="mt-2 max-w-3xl font-display text-5xl tracking-[-.09em] text-mist">Assista antes de comprar e entenda o valor em poucos minutos.</h2>
              </div>
              <p className="max-w-lg text-sm leading-6 text-mist/60">
                O video aparece pausado por padrao para nao incomodar. Quando fizer sentido, voce da play e ativa o audio junto.
              </p>
            </div>

            <div className="overflow-hidden rounded-[2rem] border border-mint/20 bg-black shadow-glow">
              <div className="relative">
                <video
                  ref={vslRef}
                  src="/biblioteca-de-anuncios.mp4"
                  controls
                  playsInline
                  preload="metadata"
                  muted
                  onPlay={() => setVslStarted(true)}
                  className="h-auto w-full max-h-[85vh] object-contain bg-black"
                />

                {!vslStarted ? (
                  <div className="absolute inset-0 flex flex-col justify-end bg-gradient-to-t from-ink via-ink/55 to-transparent p-8 sm:p-12">
                    <div className="max-w-xl">
                      <p className="text-[10px] font-bold uppercase tracking-[.18em] text-mint">video principal</p>
                      <p className="mt-3 text-lg leading-8 text-mist/80">Veja a explicacao completa da oferta, perceba o ganho rapido e decida com mais seguranca.</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void playVsl()}
                      className="focus-ring mt-8 inline-flex h-14 items-center justify-center rounded-xl bg-mint px-8 text-lg font-bold text-ink transition hover:bg-[#d5ff8a]"
                    >
                      Assistir VSL com audio
                    </button>
                  </div>
                ) : null}
              </div>
            </div>
          </div>
        </section>

        <section ref={socialProofSectionRef} className="mx-auto max-w-7xl px-5 py-16 sm:px-8 lg:px-10">
          <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[.22em] text-mint">03 / prova social</p>
              <h2 className="mt-2 font-display text-4xl tracking-[-.08em]">Voce nao seria o primeiro a entrar.</h2>
            </div>
            <p className="max-w-lg text-sm leading-6 text-mist/58">
              Numeros consolidados da oferta e referencias visuais para voce decidir com mais confianca sem depender de promessa vazia.
            </p>
          </div>

          <div className="grid gap-4 lg:grid-cols-[320px_minmax(0,1fr)]">
            <aside className="rounded-[2rem] border border-mist/12 bg-panel/78 p-6 shadow-glow">
              <p className="text-[10px] font-bold uppercase tracking-[.18em] text-mint">ativacoes ja concluidas</p>
              <p className="mt-3 font-display text-6xl tracking-[-.09em] text-mist">{clientFeedbacks.length}</p>
              <p className="mt-2 text-sm leading-6 text-mist/58">Registros visuais já presentes no projeto para apresentar experiências de atendimento.</p>

              <div className="mt-6 space-y-3">
                <div className="rounded-2xl border border-mist/10 bg-mist/[.03] p-4">
                  <p className="text-[10px] font-bold uppercase tracking-[.16em] text-mint">pagamento</p>
                  <p className="mt-2 font-display text-3xl tracking-[-.08em] text-mint">PIX</p>
                  <p className="mt-2 text-sm leading-6 text-mist/58">O pedido só muda para pago depois da confirmação real do provedor.</p>
                </div>
                <div className="rounded-2xl border border-mist/10 bg-mist/[.03] p-4">
                  <p className="text-[10px] font-bold uppercase tracking-[.16em] text-mint">atendimento</p>
                  <p className="mt-2 font-display text-3xl tracking-[-.08em] text-mint">PT-BR</p>
                  <p className="mt-2 text-sm leading-6 text-mist/58">Suporte em português disponível antes e depois da compra.</p>
                </div>
                <div className="rounded-2xl border border-mist/10 bg-mist/[.03] p-4">
                  <p className="text-[10px] font-bold uppercase tracking-[.16em] text-mint">feedbacks visuais</p>
                  <p className="mt-2 font-display text-3xl tracking-[-.08em] text-mint">{clientFeedbacks.length}</p>
                  <p className="mt-2 text-sm leading-6 text-mist/58">Referencias reais colocadas na pagina para reforcar confianca sem parecer depoimento inventado.</p>
                </div>
              </div>
            </aside>

            <div className="overflow-hidden rounded-[2rem] border border-mint/15 bg-[radial-gradient(circle_at_top_left,rgba(184,241,93,.12),transparent_26%),linear-gradient(180deg,rgba(17,25,28,.96),rgba(10,15,17,.96))] p-4 shadow-glow sm:p-5">
              <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-[.18em] text-mint">referencias reais dos clientes</p>
                  <p className="mt-2 max-w-xl text-sm leading-6 text-mist/60">Prints anonimizados de clientes para voce ver que o acesso funciona e a entrega acontece no mundo real.</p>
                </div>
                <span className="rounded-full border border-mist/12 bg-mist/[.04] px-3 py-1 text-[10px] font-bold uppercase tracking-[.16em] text-mist/55">
                  galeria de clientes
                </span>
              </div>

              <div className="overflow-hidden">
                <div className="flex w-max gap-4" style={socialProofTrackStyle}>
                  {scrollLinkedFeedbacks.map((item, index) => (
                    <figure
                      key={`${item.src}-${index}`}
                      className="w-[248px] shrink-0 overflow-hidden rounded-[1.6rem] border border-mist/12 bg-[#0b1012] sm:w-[290px]"
                    >
                      <img src={item.src} alt={item.alt} loading="lazy" className="h-[320px] w-full object-cover object-top sm:h-[370px]" />
                      <figcaption className="border-t border-mist/10 p-4">
                        <p className="text-[10px] font-bold uppercase tracking-[.16em] text-mint">{item.label}</p>
                        <p className="mt-2 text-sm leading-6 text-mist/58">{item.caption}</p>
                      </figcaption>
                    </figure>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </section>

        <section id="oferta" className="mx-auto max-w-7xl px-5 py-4 sm:px-8 lg:px-10">
          <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[.22em] text-mint">04 / planos</p>
              <h2 className="mt-2 font-display text-4xl tracking-[-.08em]">Escolha o plano que faz sentido para voce hoje.</h2>
            </div>
            <p className="max-w-lg text-sm leading-6 text-mist/58">
              O mais popular aparece com destaque porque tende a ser o melhor ponto entre preco, uso e velocidade de decisao. Voce olha, entende e fecha.
            </p>
          </div>

          {isLoading ? (
            <div className="grid gap-4 lg:grid-cols-4">
              {Array.from({ length: 4 }).map((_, index) => <div key={index} className="h-[26rem] animate-pulse rounded-3xl bg-mist/5" />)}
            </div>
          ) : products.length === 0 ? (
            <div className="grid min-h-72 place-items-center rounded-3xl border border-dashed border-mist/20 bg-panel/45 p-8 text-center">
              <div>
                <span className="mx-auto mb-5 grid h-12 w-12 place-items-center rounded-full border border-mint/40 text-mint">
                  <Bag className="h-5 w-5" />
                </span>
                <h3 className="font-display text-3xl tracking-[-.07em]">Nenhum plano publicado agora.</h3>
                <p className="mt-3 text-sm leading-6 text-mist/60">Publique os itens no painel administrativo e a oferta volta a aparecer aqui automaticamente.</p>
              </div>
            </div>
          ) : (
            <div className="grid gap-4 lg:grid-cols-4">
              {products.map((product) => {
                const isFeatured = featured?.id === product.id;
                const isSelected = selectedPlan?.id === product.id;
                return (
                  <article
                    key={product.id}
                    className={`overflow-hidden rounded-[2rem] border bg-panel/85 transition duration-300 ${isSelected ? "border-mint shadow-glow" : "border-mist/12 hover:-translate-y-1 hover:border-mint/35"}`}
                  >
                    <div className="h-52 p-4">
                      <ProductVisual product={product} highlight={isFeatured ? "Mais pedido" : "Oferta Kng"} showName={false} />
                    </div>
                    <div className="p-5 pt-0">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <h3 className="font-display text-3xl leading-[.94] tracking-[-.08em]">{product.name}</h3>
                          <p className="mt-3 text-sm leading-6 text-mist/60">{sanitizeDescription(product.description)}</p>
                        </div>
                        {isFeatured ? (
                          <span className="rounded-full border border-mint/30 bg-mint/10 px-2.5 py-1 text-[10px] font-bold uppercase tracking-[.14em] text-mint">
                            mais popular
                          </span>
                        ) : null}
                      </div>

                      <div className="mt-6 flex items-end justify-between gap-3">
                        <div>
                          <p className="text-xs text-mist/45">Preco hoje</p>
                          <p className="font-display text-4xl tracking-[-.08em] text-mint">{formatCurrency(product.price, store.currency)}</p>
                        </div>
                        <p className="max-w-[8rem] text-right text-[11px] leading-5 text-mist/45">{isFeatured ? "o mais escolhido por equilibrar preco e uso" : "entrada abaixo do mercado para decidir agora"}</p>
                      </div>

                      <ul className="mt-5 space-y-2 text-xs leading-5 text-mist/60">
                        <li className="flex gap-2"><Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-mint" /> acesso individual</li>
                        <li className="flex gap-2"><Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-mint" /> preco abaixo do mercado</li>
                        <li className="flex gap-2"><Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-mint" /> ativacao imediata + garantia</li>
                      </ul>

                      <button
                        type="button"
                        onClick={() => selectPlan(product.id)}
                        className={`focus-ring mt-6 flex h-11 w-full items-center justify-center gap-2 rounded-xl text-sm font-bold transition ${isSelected ? "bg-mint text-ink" : "border border-mist/18 text-mist hover:border-mint hover:text-mint"}`}
                      >
                        {isSelected ? "Plano selecionado" : "Quero este plano"}
                        <ChevronRight className="h-4 w-4" />
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>

        <section id="checkout" className="mx-auto max-w-7xl scroll-mt-24 px-5 py-16 sm:px-8 lg:px-10">
          <div className="grid gap-5 lg:grid-cols-[.82fr_1.18fr]">
            <div className="space-y-5">
              <div className="rounded-[2rem] border border-mint/20 bg-panel p-6 shadow-glow">
                <p className="text-[11px] font-bold uppercase tracking-[.22em] text-mint">05 / checkout</p>
                <h2 className="mt-3 font-display text-5xl leading-[.9] tracking-[-.09em]">Voce fecha hoje e entra sem atrito.</h2>
                <p className="mt-4 text-sm leading-7 text-mist/60">
                  Esta etapa foi feita para voce nao pensar duas vezes: plano, dados, PIX e ativacao. Curto, direto e com suporte visivel antes e depois da compra.
                </p>
                <div className="mt-6 space-y-3">
                  <div className="rounded-2xl border border-mist/10 bg-mist/[.03] p-4">
                    <p className="text-[10px] font-bold uppercase tracking-[.16em] text-mint">garantia</p>
                    <p className="mt-2 text-sm leading-6 text-mist/65">Voce compra com 30 dias de garantia e dinheiro de volta para entrar com muito menos risco.</p>
                  </div>
                  <div className="rounded-2xl border border-mist/10 bg-mist/[.03] p-4">
                    <p className="text-[10px] font-bold uppercase tracking-[.16em] text-mint">suporte</p>
                    <p className="mt-2 text-sm leading-6 text-mist/65">Voce nao paga e some. O suporte continua visivel para ativacao, duvidas e onboarding.</p>
                  </div>
                </div>
              </div>

              <div className="rounded-[2rem] border border-mist/12 bg-panel/75 p-6">
                <p className="text-[11px] font-bold uppercase tracking-[.22em] text-mint">FAQ</p>
                <div className="mt-5 space-y-4">
                  {faqItems.map((item) => (
                    <div key={item.question} className="rounded-2xl border border-mist/10 bg-mist/[.03] p-4">
                      <h3 className="font-bold">{item.question}</h3>
                      <p className="mt-2 text-sm leading-6 text-mist/60">{item.answer}</p>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="rounded-[2rem] border border-mist/15 bg-panel p-5 shadow-glow sm:p-7">
              <div className="flex items-start justify-between gap-4 border-b border-mist/10 pb-5">
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-[.2em] text-mint">Resumo da compra</p>
                  <h3 className="mt-2 font-display text-3xl tracking-[-.07em]">Seu plano em destaque</h3>
                </div>
                {selectedPlan ? (
                  <button type="button" onClick={clearPlan} className="focus-ring rounded-full border border-mist/15 px-3 py-2 text-xs font-bold text-mist/65 transition hover:border-mint hover:text-mint">
                    Limpar
                  </button>
                ) : null}
              </div>

              {selectedPlan ? (
                <div className="mt-5 overflow-hidden rounded-3xl border border-mist/12 bg-[#0d1416]">
                  <div className="h-52 p-4">
                    <ProductVisual product={selectedPlan} highlight="Selecionado agora" showName={false} />
                  </div>
                  <div className="border-t border-mist/10 px-5 py-5">
                    <div className="flex items-start justify-between gap-4">
                      <div>
                        <p className="font-display text-3xl leading-[.92] tracking-[-.08em]">{selectedPlan.name}</p>
                        <p className="mt-2 text-sm leading-6 text-mist/60">{sanitizeDescription(selectedPlan.description)}</p>
                      </div>
                      <span className="font-display text-3xl tracking-[-.08em] text-mint">{formatCurrency(selectedPlan.price, store.currency)}</span>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="mt-5 grid min-h-56 place-items-center rounded-3xl border border-dashed border-mist/18 bg-mist/[.03] p-8 text-center">
                  <div>
                    <span className="mx-auto mb-4 grid h-12 w-12 place-items-center rounded-full border border-mint/40 text-mint">
                      <Bag className="h-5 w-5" />
                    </span>
                    <h4 className="font-display text-3xl tracking-[-.07em]">Selecione um plano.</h4>
                    <p className="mt-3 max-w-sm text-sm leading-6 text-mist/58">O checkout fica pronto assim que voce escolher qual acesso quer levar.</p>
                  </div>
                </div>
              )}

              <div className="mt-5 flex items-end justify-between border-b border-t border-mist/10 py-5">
                <span className="text-sm text-mist/55">Total</span>
                <span className="font-display text-4xl tracking-[-.08em] text-mint">{formatCurrency(total, store.currency)}</span>
              </div>

              <form onSubmit={submitOrder} onFocusCapture={markCheckoutStarted} className="mt-5 grid gap-3" aria-label="Finalizar pedido no PIX">
                <label className="text-xs font-bold text-mist/65">
                  Nome completo
                  <input
                    required
                    minLength={2}
                    value={buyer.name}
                    onChange={(event) => setBuyer({ ...buyer, name: event.target.value })}
                    className="focus-ring mt-1.5 h-11 w-full rounded-lg border border-mist/15 bg-ink px-3 text-sm text-mist"
                  />
                </label>
                <label className="text-xs font-bold text-mist/65">
                  Instagram
                  <span className="ml-1 font-normal text-mist/35">(para suporte)</span>
                  <input
                    required
                    autoCapitalize="none"
                    value={buyer.instagram}
                    onChange={(event) => setBuyer({ ...buyer, instagram: event.target.value })}
                    placeholder="@seuusuario"
                    className="focus-ring mt-1.5 h-11 w-full rounded-lg border border-mist/15 bg-ink px-3 text-sm text-mist placeholder:text-mist/30"
                  />
                </label>
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="text-xs font-bold text-mist/65">
                    Telefone
                    <input
                      required
                      inputMode="tel"
                      value={buyer.phone}
                      onChange={(event) => setBuyer({ ...buyer, phone: event.target.value })}
                      placeholder="(62) 99999-9999"
                      className="focus-ring mt-1.5 h-11 w-full rounded-lg border border-mist/15 bg-ink px-3 text-sm text-mist"
                    />
                  </label>
                  <label className="text-xs font-bold text-mist/65">
                    CPF/CNPJ
                    <input
                      required
                      inputMode="numeric"
                      value={buyer.taxId}
                      onChange={(event) => setBuyer({ ...buyer, taxId: event.target.value })}
                      placeholder="Somente numeros"
                      className="focus-ring mt-1.5 h-11 w-full rounded-lg border border-mist/15 bg-ink px-3 text-sm text-mist"
                    />
                  </label>
                </div>
                <label className="text-xs font-bold text-mist/65">
                  E-mail
                  <input
                    required
                    type="email"
                    value={buyer.email}
                    onChange={(event) => setBuyer({ ...buyer, email: event.target.value })}
                    placeholder="voce@email.com"
                    className="focus-ring mt-1.5 h-11 w-full rounded-lg border border-mist/15 bg-ink px-3 text-sm text-mist"
                  />
                </label>
                <label className="flex gap-2 text-xs leading-5 text-mist/55">
                  <input type="checkbox" checked={marketingConsent} onChange={(event) => setMarketingConsent(event.target.checked)} className="mt-0.5 accent-mint" />
                  Aceito receber comunicacoes sobre este pedido. Opcional e voce pode sair a qualquer momento.
                </label>

                {message ? <p className="rounded-lg border border-red-300/20 bg-red-300/10 px-3 py-2 text-xs text-red-200">{message}</p> : null}
                {!pixEnabled ? <p className="rounded-lg border border-amber-300/20 bg-amber-300/10 px-3 py-2 text-xs text-amber-100">O PIX esta indisponivel temporariamente.</p> : null}

                <button
                  disabled={!selectedPlan || isSubmitting || !pixEnabled}
                  className="focus-ring mt-2 flex h-12 items-center justify-center gap-2 rounded-xl bg-mint px-4 text-sm font-bold text-ink transition hover:bg-[#d5ff8a] disabled:opacity-40"
                >
                  {isSubmitting ? "Gerando PIX..." : "Gerar PIX e finalizar"}
                  <ChevronRight className="h-4 w-4" />
                </button>
                <p className="text-center text-xs text-mist/45">Voce cai no QR Code na hora e segue para a ativacao.</p>
              </form>
            </div>
          </div>
        </section>
      </main>

      <footer className="mx-auto flex max-w-7xl flex-col gap-3 px-5 py-8 text-xs text-mist/45 sm:flex-row sm:items-center sm:justify-between sm:px-8 lg:px-10">
        <span>© {new Date().getFullYear()} {store.name}</span>
        <a className="focus-ring rounded-sm hover:text-mint" href={`mailto:${store.supportEmail}`}>
          Precisa de ajuda? {store.supportEmail}
        </a>
      </footer>

      <a
        href="https://wa.me/5562981918641"
        target="_blank"
        rel="noreferrer"
        aria-label="Falar com o suporte no WhatsApp"
        className="focus-ring fixed bottom-5 right-5 z-50 rounded-full bg-mint px-5 py-3 text-sm font-bold text-ink shadow-glow transition hover:bg-[#d5ff8a]"
      >
        Suporte WhatsApp
      </a>

      {pendingOrder ? (
        <PixCheckout
          order={pendingOrder}
          currency={store.currency}
          onClose={() => {
            setPendingOrder(null);
            router.push("/marketplace/meus-pedidos");
          }}
          onPaid={handlePaid}
        />
      ) : null}
    </div>
  );
}
