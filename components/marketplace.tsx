"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";

import { Bag, Check, ChevronRight, Close, Copy } from "@/components/icons";
import { formatCurrency } from "@/lib/format";
import { trackMetaEvent } from "@/lib/meta-client";
import type { CartItem, Order, Product } from "@/lib/types";

type Store = { name: string; description: string; supportEmail: string; currency: "BRL" };
type ProductResponse = { products: Product[]; store: Store; payments?: { pixEnabled: boolean } };
type PublicOrder = Omit<Order, "customerToken">;

const customerTokenKey = "vento_customer_token";
const checkoutIdKey = "kng_checkout_id";
const whatsappUrl = "https://wa.me/5562981918641";

const productProblems = [
  ["Limite no meio do trabalho", "Escolha uma capacidade compatível com a sua rotina antes de comprar."],
  ["Custo alto para começar", "Compare quatro faixas de uso e pague apenas pelo plano escolhido."],
  ["Configuração confusa", "Receba orientação em português para seguir o processo de ativação."],
  ["Suporte distante", "Fale com a KNG pelo WhatsApp antes e depois da compra."],
];

const feedbacks = [
  ["/feedback-cliente-02.webp", "Conversa autorizada com retorno de cliente da KNG Store"],
  ["/feedback-cliente-06.webp", "Feedback autorizado após atendimento da KNG Store"],
  ["/feedback-cliente-09.webp", "Mensagem autorizada de cliente da KNG Store"],
];

const faqs = [
  ["O acesso é individual?", "Sim. A oferta é apresentada para uso individual durante a validade indicada no plano."],
  ["O que exatamente eu recebo?", "Você recebe o acesso descrito no plano escolhido e orientação para ativá-lo. Se precisar confirmar a modalidade exata de entrega, fale com o suporte antes de pagar."],
  ["É uma conta, chave de API ou ativação no meu e-mail?", "Essa informação não está definida na documentação atual da loja. Confirme a modalidade do plano com o suporte antes da compra."],
  ["Qual é a duração?", "Os planos publicados atualmente indicam validade de 30 dias."],
  ["Existem limites?", "Sim. As opções Pro, 5x, 10x e 20x representam capacidades diferentes. O suporte pode explicar a regra exata de uso aplicável a cada plano."],
  ["Como funciona a ativação?", "Depois da confirmação real do PIX, o pedido segue para o processo de ativação e você recebe as orientações da KNG."],
  ["Funciona no Cursor e no VS Code?", "A compatibilidade com ferramentas externas não está documentada no projeto. Confirme seu fluxo com o suporte antes de escolher o plano."],
  ["Em quanto tempo o acesso é entregue?", "O prazo exato ainda precisa ser informado pela KNG. O pagamento é reconhecido automaticamente, mas isso não significa ativação instantânea."],
  ["Como funciona o suporte?", "O atendimento é feito em português pelo WhatsApp e pelo e-mail exibidos nesta página."],
  ["Como funciona a garantia?", "A garantia segue os termos e a política de reembolso da KNG. Os prazos e as hipóteses de aplicação ainda precisam ser publicados pela loja."],
  ["A KNG é afiliada à Anthropic?", "Não. A KNG Store é uma loja independente e não possui afiliação oficial com a Anthropic. Claude e Claude Code são marcas de seus respectivos proprietários."],
  ["Posso renovar?", "Consulte o suporte antes do vencimento para confirmar disponibilidade, valores e o processo de renovação."],
];

function getCustomerToken() {
  const stored = window.localStorage.getItem(customerTokenKey);
  if (stored) return stored;
  const token = window.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  window.localStorage.setItem(customerTokenKey, token);
  return token;
}

function getCheckoutId() {
  const stored = window.localStorage.getItem(checkoutIdKey);
  if (stored) return stored;
  const id = window.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  window.localStorage.setItem(checkoutIdKey, id);
  return id;
}

function clearCheckoutId() {
  window.localStorage.removeItem(checkoutIdKey);
}

function displayPlanName(product: Product) {
  if (/20x/i.test(product.name)) return "Plano KNG 20x";
  if (/10x/i.test(product.name)) return "Plano KNG 10x";
  if (/5x/i.test(product.name)) return "Plano KNG 5x";
  if (/pro/i.test(product.name)) return "Plano KNG Pro";
  return product.name.replace(/claude\s*(code)?\s*(max)?/gi, "Plano KNG").replace(/\(30d\)/gi, "").trim();
}

function planProfile(product: Product) {
  if (/20x/i.test(product.name)) return { audience: "Para projetos pesados", capacity: "Maior capacidade da linha KNG" };
  if (/10x/i.test(product.name)) return { audience: "Para uso intenso", capacity: "Capacidade 10x da linha KNG" };
  if (/5x/i.test(product.name)) return { audience: "Para uso frequente", capacity: "Capacidade 5x da linha KNG" };
  return { audience: "Para começar", capacity: "Plano de entrada da linha KNG" };
}

function validateTaxId(value: string) {
  const digits = value.replace(/\D/g, "");
  if (![11, 14].includes(digits.length) || /^(\d)\1+$/.test(digits)) return false;
  const calculate = (base: string, factors: number[]) => {
    const sum = factors.reduce((total, factor, index) => total + Number(base[index]) * factor, 0);
    const remainder = sum % 11;
    return remainder < 2 ? 0 : 11 - remainder;
  };
  if (digits.length === 11) {
    const first = calculate(digits.slice(0, 9), [10, 9, 8, 7, 6, 5, 4, 3, 2]);
    const second = calculate(digits.slice(0, 9) + first, [11, 10, 9, 8, 7, 6, 5, 4, 3, 2]);
    return digits.endsWith(`${first}${second}`);
  }
  const first = calculate(digits.slice(0, 12), [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  const second = calculate(digits.slice(0, 12) + first, [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  return digits.endsWith(`${first}${second}`);
}

function PixCheckout({ order, currency, onClose, onPaid }: { order: PublicOrder; currency: "BRL"; onClose: () => void; onPaid: (order: PublicOrder) => void }) {
  const [current, setCurrent] = useState(order);
  const [copied, setCopied] = useState(false);
  const [pollError, setPollError] = useState(false);
  const onPaidRef = useRef(onPaid);
  onPaidRef.current = onPaid;
  const pix = current.payment?.pix;
  const paid = ["PAID", "confirmed", "processing", "completed"].includes(current.status);
  const ended = ["EXPIRED", "CANCELLED", "cancelled"].includes(current.status);

  const refresh = useCallback(async () => {
    const token = window.localStorage.getItem(customerTokenKey);
    if (!token) return;
    try {
      const response = await fetch(`/api/orders/${encodeURIComponent(order.id)}?customerToken=${encodeURIComponent(token)}`, { cache: "no-store" });
      const data = await response.json();
      if (!response.ok || !data.order) throw new Error();
      setPollError(false);
      setCurrent(data.order as PublicOrder);
      if (["PAID", "confirmed", "processing", "completed"].includes(data.order.status)) onPaidRef.current(data.order as PublicOrder);
    } catch {
      setPollError(true);
    }
  }, [order.id]);

  useEffect(() => {
    if (paid || ended) return;
    const interval = window.setInterval(() => void refresh(), 4000);
    void refresh();
    return () => window.clearInterval(interval);
  }, [ended, paid, refresh]);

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
    <div className="fixed inset-0 z-[90] grid place-items-center overflow-y-auto bg-black/85 px-4 py-6 backdrop-blur-md">
      <div role="dialog" aria-modal="true" aria-labelledby="pix-title" className="relative w-full max-w-md rounded-[1.75rem] border border-white/15 bg-[#101312] p-5 shadow-2xl sm:p-7">
        <button onClick={onClose} className="focus-ring absolute right-4 top-4 grid h-11 w-11 place-items-center rounded-full border border-white/10 text-white/60 hover:text-white" aria-label="Fechar pagamento"><Close className="h-5 w-5" /></button>
        {paid ? (
          <div className="py-4 text-center" aria-live="polite">
            <span className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-mint text-ink"><Check className="h-7 w-7" /></span>
            <h2 id="pix-title" className="mt-5 text-3xl font-extrabold tracking-[-.055em]">Pagamento confirmado</h2>
            <p className="mt-3 text-sm leading-6 text-white/60">Recebemos a confirmação real do provedor. Seu pedido agora pode seguir para ativação.</p>
            <a href={whatsappUrl} target="_blank" rel="noreferrer" className="focus-ring mt-6 flex min-h-12 items-center justify-center rounded-xl bg-mint px-5 font-bold text-ink">Falar com o suporte</a>
          </div>
        ) : ended ? (
          <div className="py-8 text-center"><h2 id="pix-title" className="text-3xl font-extrabold tracking-[-.055em]">Este PIX não está mais ativo</h2><p className="mt-3 text-sm leading-6 text-white/60">Feche esta janela e gere uma nova cobrança para continuar.</p></div>
        ) : (
          <>
            <p className="kng-kicker">Pagamento seguro via PIX</p>
            <h2 id="pix-title" className="mt-3 pr-12 text-3xl font-extrabold tracking-[-.055em]">Escaneie ou copie o código</h2>
            <p className="mt-2 text-sm leading-6 text-white/60">O pedido só será marcado como pago após a confirmação do provedor.</p>
            <div className="mt-5 grid min-h-64 place-items-center rounded-2xl bg-white p-4">{pix?.qrCodeImageBase64 ? <img src={`data:image/png;base64,${pix.qrCodeImageBase64}`} alt="QR Code para pagamento PIX" className="h-56 w-56" /> : <p className="text-center text-sm text-black/65">Use o código copia e cola abaixo.</p>}</div>
            <div className="mt-4 flex items-end justify-between gap-4"><span className="text-sm text-white/50">Valor</span><strong className="text-3xl tracking-[-.055em] text-mint">{formatCurrency(current.total, currency)}</strong></div>
            <button type="button" onClick={() => void copyPix()} className="focus-ring mt-4 flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border border-white/15 font-bold hover:border-mint hover:text-mint"><Copy className="h-4 w-4" />{copied ? "Código copiado" : "Copiar código PIX"}</button>
            <div className="mt-4 flex items-center justify-between gap-3 text-xs text-white/45"><span>Pedido {current.id}</span><span>Status: {current.paymentStatus || "PENDENTE"}</span></div>
            {pollError ? <p className="mt-3 rounded-lg border border-amber-300/20 bg-amber-300/10 p-3 text-xs text-amber-100">Não foi possível atualizar o status agora. Seu PIX continua visível.</p> : null}
            <button type="button" onClick={() => void refresh()} className="focus-ring mt-4 min-h-11 w-full rounded-lg text-sm font-bold text-mint">Atualizar status</button>
          </>
        )}
      </div>
    </div>
  );
}

function PlanSkeleton() {
  return <div className="min-h-[31rem] animate-pulse rounded-[1.5rem] border border-white/10 bg-white/[.035] p-6"><div className="h-3 w-24 rounded bg-white/10" /><div className="mt-6 h-9 w-3/4 rounded bg-white/10" /><div className="mt-4 h-5 w-1/2 rounded bg-white/10" /><div className="mt-8 h-12 w-2/3 rounded bg-white/10" /><div className="mt-8 space-y-3"><div className="h-4 rounded bg-white/10" /><div className="h-4 rounded bg-white/10" /><div className="h-4 rounded bg-white/10" /></div><div className="mt-10 h-12 rounded-xl bg-white/10" /></div>;
}

export function Marketplace() {
  const router = useRouter();
  const heroRef = useRef<HTMLElement | null>(null);
  const checkoutStartedRef = useRef(false);
  const [products, setProducts] = useState<Product[]>([]);
  const [store, setStore] = useState<Store>({ name: "KNG Store", description: "Acesso ao Claude Code com planos claros.", supportEmail: "kngstores@gmail.com", currency: "BRL" });
  const [pixEnabled, setPixEnabled] = useState(true);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [message, setMessage] = useState("");
  const [cart, setCart] = useState<CartItem[]>([]);
  const [buyer, setBuyer] = useState({ name: "", instagram: "", phone: "", email: "", taxId: "" });
  const [marketingConsent, setMarketingConsent] = useState(false);
  const [pendingOrder, setPendingOrder] = useState<PublicOrder | null>(null);
  const [showMobileCta, setShowMobileCta] = useState(false);

  const loadProducts = useCallback(async () => {
    setIsLoading(true);
    setLoadError(false);
    try {
      const response = await fetch("/api/products", { cache: "no-store" });
      if (!response.ok) throw new Error();
      const data = (await response.json()) as ProductResponse;
      setProducts([...data.products].sort((a, b) => a.price - b.price));
      setStore(data.store);
      setPixEnabled(data.payments?.pixEnabled !== false);
    } catch {
      setLoadError(true);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => { void loadProducts(); }, [loadProducts]);
  useEffect(() => { const id = window.setTimeout(() => trackMetaEvent("ViewContent", { content_name: "Planos Claude Code KNG", content_category: "assinatura digital", currency: "BRL" }), 600); return () => window.clearTimeout(id); }, []);
  useEffect(() => { const update = () => setShowMobileCta((heroRef.current?.getBoundingClientRect().bottom || 1) < 0); update(); window.addEventListener("scroll", update, { passive: true }); return () => window.removeEventListener("scroll", update); }, []);

  const selectedPlan = useMemo(() => products.find((product) => product.id === cart[0]?.productId) || null, [cart, products]);
  const cheapest = products[0] || null;

  function selectPlan(product: Product) {
    setCart([{ productId: product.id, quantity: 1 }]);
    setMessage("");
    trackMetaEvent("SelectPlan", { content_ids: [product.id], content_name: displayPlanName(product), value: product.price / 100, currency: "BRL" });
    window.requestAnimationFrame(() => document.getElementById("checkout")?.scrollIntoView({ behavior: "smooth", block: "start" }));
  }

  function markCheckoutStarted() {
    if (checkoutStartedRef.current || !selectedPlan) return;
    checkoutStartedRef.current = true;
    trackMetaEvent("InitiateCheckout", { content_ids: [selectedPlan.id], content_name: displayPlanName(selectedPlan), value: selectedPlan.price / 100, currency: "BRL", num_items: 1 });
  }

  async function submitOrder(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedPlan || isSubmitting) return;
    setMessage("");
    if (!validateTaxId(buyer.taxId)) { setMessage("Informe um CPF ou CNPJ válido para gerar o PIX."); return; }
    if (!/^\+?[\d\s().-]{8,32}$/.test(buyer.phone)) { setMessage("Informe um telefone válido com DDD."); return; }
    setIsSubmitting(true);
    try {
      const response = await fetch("/api/orders", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ buyer, items: cart, customerToken: getCustomerToken(), checkoutId: getCheckoutId(), marketingConsent, source: window.location.pathname, utm: Object.fromEntries(["utm_source", "utm_medium", "utm_campaign"].map((key) => [key.replace("utm_", ""), new URLSearchParams(window.location.search).get(key) || undefined])) }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Não foi possível gerar o PIX.");
      setPendingOrder(data.order as PublicOrder);
    } catch (error) {
      clearCheckoutId();
      setMessage(error instanceof Error ? error.message : "Não foi possível gerar o PIX.");
    } finally { setIsSubmitting(false); }
  }

  function handlePaid(order: PublicOrder) {
    const key = `kng_purchase_${order.id}`;
    if (!window.localStorage.getItem(key)) {
      window.localStorage.setItem(key, "sent");
      const eventId = `purchase_${order.id}`;
      trackMetaEvent("Purchase", { content_ids: order.items.map((item) => item.productId), content_name: order.items.map((item) => item.name).join(", "), value: order.total / 100, currency: "BRL", order_id: order.id }, eventId);
      const customerToken = window.localStorage.getItem(customerTokenKey);
      if (customerToken) void fetch("/api/meta/events", { method: "POST", headers: { "Content-Type": "application/json" }, keepalive: true, body: JSON.stringify({ orderId: order.id, customerToken, eventId }) });
    }
    clearCheckoutId();
    window.setTimeout(() => router.push("/marketplace/meus-pedidos"), 1300);
  }

  return (
    <div className="kng-site min-h-screen bg-ink text-mist">
      <a href="#conteudo" className="focus-ring kng-skip-link rounded-lg bg-mint px-4 py-2 font-bold text-ink">Pular para o conteúdo</a>
      <header className="kng-header"><div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3 sm:px-8 lg:px-10"><a href="#inicio" className="focus-ring flex items-center gap-3 rounded-lg" aria-label="KNG Store — início"><img src="/kng-logo.jpg" alt="Logo KNG Store" className="h-11 w-11 rounded-lg object-cover" /><span className="hidden text-sm font-extrabold uppercase tracking-[.18em] sm:inline">KNG Store</span></a><nav aria-label="Navegação principal" className="hidden items-center gap-6 text-sm text-white/65 md:flex"><a href="#como-funciona">Como funciona</a><a href="#planos">Planos</a><a href="#duvidas">Dúvidas</a><a href="/marketplace/meus-pedidos">Meus pedidos</a></nav><a href="#planos" className="focus-ring inline-flex min-h-11 items-center rounded-xl bg-mint px-4 text-sm font-extrabold text-ink">Ver planos</a></div></header>

      <main id="conteudo">
        <section id="inicio" ref={heroRef} className="kng-hero scroll-mt-24"><div className="mx-auto grid max-w-7xl gap-12 px-5 py-20 sm:px-8 sm:py-28 lg:grid-cols-[1.15fr_.85fr] lg:items-center lg:px-10 lg:py-32"><div className="relative z-10"><p className="kng-kicker">Claude Code • planos KNG • 30 dias</p><h1 className="mt-5 max-w-4xl text-[clamp(3.25rem,8vw,7.4rem)] font-black leading-[.86] tracking-[-.075em]">Mais Claude Code.<br /><span className="text-mint">Menos custo.</span><br />Limites claros.</h1><p className="mt-7 max-w-2xl text-base leading-7 text-white/64 sm:text-lg">Escolha um plano de acordo com o seu uso, pague no PIX e receba orientação para ativar seu acesso com suporte em português.</p><div className="mt-8 flex flex-wrap gap-3"><a href="#planos" className="focus-ring inline-flex min-h-12 items-center gap-2 rounded-xl bg-mint px-6 font-extrabold text-ink">Comparar planos <ChevronRight className="h-4 w-4" /></a><a href="#como-funciona" className="focus-ring inline-flex min-h-12 items-center rounded-xl border border-white/15 px-6 font-bold hover:border-mint hover:text-mint">Entender como funciona</a></div><div className="mt-9 flex flex-wrap gap-x-6 gap-y-3 text-xs font-semibold text-white/55">{["Acesso individual", "Validade de 30 dias", "Pagamento no PIX", "Suporte em português", "Garantia conforme os termos"].map((item) => <span key={item} className="flex items-center gap-2"><Check className="h-4 w-4 text-mint" />{item}</span>)}</div></div><aside className="kng-hero-card relative overflow-hidden rounded-[2rem] border border-mint/20 p-6 sm:p-8"><div className="absolute -right-16 -top-16 h-52 w-52 rounded-full bg-mint/20 blur-3xl" /><img src="/kng-logo.jpg" alt="KNG Store" className="relative aspect-square w-full rounded-2xl object-cover" /><div className="relative mt-6 flex items-end justify-between gap-4"><div><p className="text-xs uppercase tracking-[.2em] text-white/45">Planos a partir de</p><p className="mt-1 text-4xl font-black tracking-[-.06em] text-mint">{cheapest ? formatCurrency(cheapest.price, store.currency) : "R$ 69,90"}</p></div><span className="rounded-full border border-white/15 px-3 py-1.5 text-xs text-white/60">PIX</span></div></aside></div></section>

        <section aria-label="Produto compatível" className="border-y border-white/10 bg-white/[.025]"><div className="mx-auto flex max-w-7xl flex-col gap-4 px-5 py-5 sm:flex-row sm:items-center sm:justify-between sm:px-8 lg:px-10"><p className="text-sm font-bold">Acesso destinado ao uso com Claude Code</p><p className="max-w-2xl text-xs leading-5 text-white/45">Compatibilidade com Cursor, VS Code, Cline, Windsurf ou n8n deve ser confirmada com o suporte antes da compra.</p></div></section>

        <section className="mx-auto max-w-7xl px-5 py-20 sm:px-8 lg:px-10 lg:py-28"><div className="grid gap-12 lg:grid-cols-[.72fr_1.28fr] lg:items-start"><div><p className="kng-kicker">O que muda com a KNG</p><h2 className="mt-4 text-4xl font-black leading-[.95] tracking-[-.06em] sm:text-6xl">Seu uso não precisa parar na dúvida.</h2><p className="mt-5 text-sm leading-7 text-white/55">Planos para diferentes ritmos, limites apresentados antes da compra e suporte próximo para orientar a ativação.</p></div><div className="grid gap-px overflow-hidden rounded-[1.5rem] border border-white/10 bg-white/10 sm:grid-cols-2">{productProblems.map(([title, description], index) => <article key={title} className="bg-[#0d100f] p-6 sm:p-8"><span className="text-xs font-bold text-mint">0{index + 1}</span><h3 className="mt-8 text-xl font-extrabold tracking-[-.035em]">{title}</h3><p className="mt-3 text-sm leading-6 text-white/52">{description}</p></article>)}</div></div></section>

        <section id="como-funciona" className="scroll-mt-24 border-y border-white/10 bg-[#0e110f]"><div className="mx-auto max-w-7xl px-5 py-20 sm:px-8 lg:px-10 lg:py-28"><p className="kng-kicker">Como funciona</p><div className="mt-5 grid gap-8 lg:grid-cols-[.65fr_1.35fr]"><h2 className="text-4xl font-black leading-[.95] tracking-[-.06em] sm:text-6xl">Da escolha à ativação em três etapas.</h2><ol className="grid gap-4 sm:grid-cols-3">{[["01", "Escolha seu plano", "Compare preço e capacidade e selecione uma única opção."], ["02", "Pague com PIX", "Preencha seus dados e gere a cobrança sem sair da página."], ["03", "Receba as instruções", "Após a confirmação do pagamento, o pedido segue para ativação."]].map(([number, title, description]) => <li key={number} className="rounded-[1.5rem] border border-white/10 bg-black/25 p-6"><span className="text-sm font-black text-mint">{number}</span><h3 className="mt-10 text-lg font-extrabold">{title}</h3><p className="mt-3 text-sm leading-6 text-white/50">{description}</p></li>)}</ol></div><p className="mt-6 text-xs text-white/40">O prazo exato de ativação ainda precisa ser publicado pela KNG. Confirme com o suporte antes de comprar.</p></div></section>

        <section id="planos" className="mx-auto max-w-7xl scroll-mt-24 px-5 py-20 sm:px-8 lg:px-10 lg:py-28"><div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between"><div><p className="kng-kicker">Planos</p><h2 className="mt-4 text-4xl font-black tracking-[-.06em] sm:text-6xl">Escolha pelo seu ritmo.</h2></div><p className="max-w-lg text-sm leading-6 text-white/52">Os nomes 5x, 10x e 20x identificam pacotes da KNG. A loja não os apresenta como planos oficiais da Anthropic.</p></div><div className="mt-10">{isLoading ? <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">{Array.from({ length: 4 }).map((_, index) => <PlanSkeleton key={index} />)}</div> : loadError ? <div className="rounded-[1.5rem] border border-red-300/20 bg-red-300/[.06] p-8 text-center"><h3 className="text-2xl font-extrabold">Não foi possível carregar os planos</h3><p className="mt-3 text-sm text-white/55">Tente novamente ou fale com o suporte. Nenhum preço alternativo será exibido.</p><div className="mt-6 flex flex-wrap justify-center gap-3"><button type="button" onClick={() => void loadProducts()} className="focus-ring min-h-11 rounded-xl bg-mint px-5 font-bold text-ink">Tentar novamente</button><a href={whatsappUrl} target="_blank" rel="noreferrer" className="focus-ring inline-flex min-h-11 items-center rounded-xl border border-white/15 px-5 font-bold">Falar com o suporte</a></div></div> : products.length === 0 ? <div className="rounded-[1.5rem] border border-white/10 p-10 text-center"><Bag className="mx-auto h-8 w-8 text-mint" /><h3 className="mt-4 text-2xl font-extrabold">Nenhum plano publicado</h3><p className="mt-2 text-sm text-white/50">Fale com o suporte para verificar a disponibilidade.</p></div> : <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">{products.map((product) => { const profile = planProfile(product); const featured = /10x/i.test(product.name); const selected = selectedPlan?.id === product.id; return <article key={product.id} className={`relative flex min-h-[31rem] flex-col rounded-[1.5rem] border p-6 transition duration-300 ${selected ? "border-mint bg-mint/[.07] shadow-glow" : featured ? "border-mint/40 bg-white/[.045]" : "border-white/10 bg-white/[.025] hover:-translate-y-1 hover:border-mint/35"}`}>{featured ? <span className="absolute right-4 top-4 rounded-full bg-mint px-3 py-1 text-[10px] font-black uppercase tracking-[.12em] text-ink">Mais escolhido</span> : null}<p className="text-xs font-bold uppercase tracking-[.15em] text-white/40">30 dias</p><h3 className="mt-6 pr-12 text-2xl font-black tracking-[-.045em]">{displayPlanName(product)}</h3><p className="mt-2 text-sm font-semibold text-mint">{profile.audience}</p><p className="mt-6 text-4xl font-black tracking-[-.06em]">{formatCurrency(product.price, store.currency)}</p><p className="mt-1 text-xs text-white/38">pagamento único via PIX</p><ul className="mt-7 space-y-3 text-sm leading-5 text-white/58"><li className="flex gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0 text-mint" />{profile.capacity}</li><li className="flex gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0 text-mint" />Acesso individual por 30 dias</li><li className="flex gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0 text-mint" />Orientação de ativação</li><li className="flex gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0 text-mint" />Suporte em português</li><li className="flex gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0 text-mint" />Prazo: confirme com o suporte</li></ul><button type="button" onClick={() => selectPlan(product)} aria-pressed={selected} className={`focus-ring mt-auto flex min-h-12 w-full items-center justify-center gap-2 rounded-xl font-extrabold ${selected ? "bg-mint text-ink" : "border border-white/15 hover:border-mint hover:text-mint"}`}>{selected ? "Plano selecionado" : "Escolher este plano"}<ChevronRight className="h-4 w-4" /></button></article>; })}</div>}</div></section>

        <section aria-labelledby="prova-title" className="border-y border-white/10 bg-[#0e110f]"><div className="mx-auto max-w-7xl px-5 py-20 sm:px-8 lg:px-10"><div className="max-w-2xl"><p className="kng-kicker">Atendimento real</p><h2 id="prova-title" className="mt-4 text-4xl font-black tracking-[-.06em] sm:text-5xl">Conversas de clientes, sem números inventados.</h2><p className="mt-4 text-sm leading-6 text-white/52">Registros visuais já presentes no projeto. Informações pessoais devem permanecer ocultas antes da publicação.</p></div><div className="mt-10 grid gap-4 sm:grid-cols-3">{feedbacks.map(([src, alt]) => <figure key={src} className="overflow-hidden rounded-[1.5rem] border border-white/10 bg-black/30"><img src={src} alt={alt} loading="lazy" className="aspect-[4/5] w-full object-cover object-top" /><figcaption className="border-t border-white/10 p-4 text-xs text-white/45">Feedback de atendimento KNG</figcaption></figure>)}</div></div></section>

        <section id="checkout" className="mx-auto max-w-7xl scroll-mt-24 px-5 py-20 sm:px-8 lg:px-10 lg:py-28"><div className="grid gap-8 lg:grid-cols-[.72fr_1.28fr]"><div><p className="kng-kicker">Checkout</p><h2 className="mt-4 text-4xl font-black leading-[.95] tracking-[-.06em] sm:text-6xl">Seu plano, seus dados e o PIX.</h2><p className="mt-5 text-sm leading-7 text-white/55">A conexão usa HTTPS quando o site é publicado. Os dados informados são enviados ao backend para criar a cobrança; chaves do provedor não ficam no navegador.</p><div className="mt-8 rounded-[1.5rem] border border-white/10 bg-white/[.025] p-6"><p className="text-sm font-extrabold">Precisa confirmar algum detalhe?</p><p className="mt-2 text-sm leading-6 text-white/50">Fale com o suporte antes de pagar. Prazo de ativação e regras completas de reembolso ainda precisam ser publicados.</p><a href={whatsappUrl} target="_blank" rel="noreferrer" className="focus-ring mt-5 inline-flex min-h-11 items-center rounded-xl border border-mint/35 px-4 font-bold text-mint">Abrir WhatsApp</a></div></div><div className="rounded-[1.75rem] border border-white/12 bg-[#101312] p-5 shadow-2xl sm:p-8"><div className="flex items-start justify-between gap-4 border-b border-white/10 pb-5"><div><p className="kng-kicker">Resumo da compra</p><h3 className="mt-2 text-2xl font-black tracking-[-.045em]">{selectedPlan ? displayPlanName(selectedPlan) : "Selecione um plano"}</h3></div>{selectedPlan ? <strong className="text-2xl tracking-[-.045em] text-mint">{formatCurrency(selectedPlan.price, store.currency)}</strong> : null}</div>{!selectedPlan ? <div className="my-6 rounded-2xl border border-dashed border-white/15 p-8 text-center text-sm text-white/50">Escolha uma opção na seção de planos para liberar o checkout.</div> : <div className="my-5 flex flex-wrap gap-2 text-xs text-white/50"><span className="rounded-full border border-white/10 px-3 py-1.5">30 dias</span><span className="rounded-full border border-white/10 px-3 py-1.5">PIX</span><span className="rounded-full border border-white/10 px-3 py-1.5">Suporte em português</span></div>}<form onSubmit={submitOrder} onFocusCapture={markCheckoutStarted} className="grid gap-4" aria-label="Finalizar pedido no PIX"><label className="kng-label">Nome completo<input required minLength={2} autoComplete="name" value={buyer.name} onChange={(event) => setBuyer({ ...buyer, name: event.target.value })} className="kng-input" /></label><div className="grid gap-4 sm:grid-cols-2"><label className="kng-label">Telefone<input required inputMode="tel" autoComplete="tel" value={buyer.phone} onChange={(event) => setBuyer({ ...buyer, phone: event.target.value })} placeholder="(62) 99999-9999" className="kng-input" /></label><label className="kng-label">CPF ou CNPJ<input required inputMode="numeric" autoComplete="off" value={buyer.taxId} onChange={(event) => setBuyer({ ...buyer, taxId: event.target.value })} placeholder="Somente números" className="kng-input" /></label></div><label className="kng-label">E-mail<input required type="email" autoComplete="email" value={buyer.email} onChange={(event) => setBuyer({ ...buyer, email: event.target.value })} placeholder="voce@email.com" className="kng-input" /></label><label className="kng-label">Instagram <span className="font-normal text-white/35">(opcional)</span><input autoCapitalize="none" value={buyer.instagram} onChange={(event) => setBuyer({ ...buyer, instagram: event.target.value })} placeholder="@seuusuario" className="kng-input" /></label><label className="flex gap-3 text-xs leading-5 text-white/48"><input type="checkbox" checked={marketingConsent} onChange={(event) => setMarketingConsent(event.target.checked)} className="mt-1 accent-mint" />Aceito receber comunicações sobre este pedido. Opcional.</label>{message ? <div role="alert" className="rounded-xl border border-red-300/20 bg-red-300/10 p-3 text-sm text-red-100"><p>{message}</p><a href={whatsappUrl} target="_blank" rel="noreferrer" className="mt-2 inline-block font-bold underline">Falar com o suporte</a></div> : null}{!pixEnabled ? <div role="status" className="rounded-xl border border-amber-300/20 bg-amber-300/10 p-3 text-sm text-amber-100">O PIX ainda não está configurado neste ambiente. Seus dados permanecem preenchidos; tente novamente após a configuração ou fale com o suporte.</div> : null}<button disabled={!selectedPlan || isSubmitting || !pixEnabled} className="focus-ring mt-1 flex min-h-13 items-center justify-center gap-2 rounded-xl bg-mint px-5 py-3.5 font-extrabold text-ink hover:bg-[#caff72] disabled:cursor-not-allowed disabled:opacity-40">{isSubmitting ? <><span className="kng-spinner" aria-hidden="true" />Gerando PIX…</> : <>Gerar PIX <ChevronRight className="h-4 w-4" /></>}</button><p className="text-center text-xs leading-5 text-white/38">Ambiente protegido por conexão HTTPS em produção. A compra só é confirmada após o pagamento.</p></form></div></div></section>

        <section id="duvidas" className="scroll-mt-24 border-y border-white/10 bg-[#0e110f]"><div className="mx-auto grid max-w-7xl gap-10 px-5 py-20 sm:px-8 lg:grid-cols-[.55fr_1fr] lg:px-10 lg:py-28"><div><p className="kng-kicker">Dúvidas frequentes</p><h2 className="mt-4 text-4xl font-black leading-[.95] tracking-[-.06em] sm:text-5xl">Antes de comprar, entenda o que está claro — e o que falta confirmar.</h2></div><div className="divide-y divide-white/10 border-y border-white/10">{faqs.map(([question, answer]) => <details key={question} className="group py-5"><summary className="focus-ring flex min-h-11 cursor-pointer list-none items-center justify-between gap-4 rounded-lg text-left font-extrabold"><span>{question}</span><span className="text-xl text-mint transition group-open:rotate-45">+</span></summary><p className="max-w-2xl pb-2 pr-8 text-sm leading-7 text-white/52">{answer}</p></details>)}</div></div></section>

        <section id="politicas" className="mx-auto max-w-7xl px-5 py-16 sm:px-8 lg:px-10"><div className="grid gap-4 md:grid-cols-3"><article id="privacidade" className="rounded-2xl border border-white/10 p-5"><h2 className="font-extrabold">Política de Privacidade</h2><p className="mt-2 text-sm leading-6 text-white/48">O texto integral ainda precisa ser fornecido pela KNG. Para solicitar informações sobre seus dados, use o e-mail de suporte.</p></article><article id="termos" className="rounded-2xl border border-white/10 p-5"><h2 className="font-extrabold">Termos de Uso</h2><p className="mt-2 text-sm leading-6 text-white/48">Os termos comerciais completos ainda precisam ser publicados pela KNG antes da operação definitiva.</p></article><article id="reembolso" className="rounded-2xl border border-white/10 p-5"><h2 className="font-extrabold">Política de Reembolso</h2><p className="mt-2 text-sm leading-6 text-white/48">Prazo, situações cobertas e processo de solicitação ainda precisam ser confirmados pela KNG.</p></article></div></section>
      </main>

      <footer className="border-t border-white/10 bg-black/35"><div className="mx-auto grid max-w-7xl gap-10 px-5 py-12 sm:px-8 md:grid-cols-[1.2fr_.8fr_.8fr] lg:px-10"><div><div className="flex items-center gap-3"><img src="/kng-logo.jpg" alt="Logo KNG Store" loading="lazy" className="h-12 w-12 rounded-lg object-cover" /><strong className="uppercase tracking-[.18em]">KNG Store</strong></div><p className="mt-4 max-w-md text-sm leading-6 text-white/48">Planos KNG para acesso ao Claude Code, pagamento no PIX e suporte em português.</p></div><div><h2 className="text-sm font-extrabold">Atendimento</h2><div className="mt-4 grid gap-2 text-sm text-white/50"><a href={`mailto:${store.supportEmail}`}>{store.supportEmail}</a><a href={whatsappUrl} target="_blank" rel="noreferrer">WhatsApp</a><span>Horário: consulte a disponibilidade</span><span>Identificação empresarial: a informar</span></div></div><div><h2 className="text-sm font-extrabold">Informações</h2><div className="mt-4 grid gap-2 text-sm text-white/50"><a href="#privacidade">Privacidade</a><a href="#termos">Termos de Uso</a><a href="#reembolso">Reembolso</a><a href="/marketplace/meus-pedidos">Meus pedidos</a></div></div></div><div className="mx-auto max-w-7xl border-t border-white/10 px-5 py-6 text-xs leading-5 text-white/38 sm:px-8 lg:px-10"><p>A KNG Store é uma loja independente e não possui afiliação oficial com a Anthropic. Claude e Claude Code são marcas de seus respectivos proprietários.</p><p className="mt-2">© {new Date().getFullYear()} {store.name}</p></div></footer>

      {showMobileCta ? <a href={selectedPlan ? "#checkout" : "#planos"} className="focus-ring kng-mobile-cta fixed bottom-4 left-4 right-4 z-50 flex min-h-12 items-center justify-center rounded-xl bg-mint px-5 font-extrabold text-ink shadow-2xl md:hidden">{selectedPlan ? "Continuar para o PIX" : "Ver planos a partir de R$ 69,90"}</a> : null}
      {pendingOrder ? <PixCheckout order={pendingOrder} currency={store.currency} onClose={() => { setPendingOrder(null); router.push("/marketplace/meus-pedidos"); }} onPaid={handlePaid} /> : null}
    </div>
  );
}
