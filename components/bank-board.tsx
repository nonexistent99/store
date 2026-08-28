"use client";

import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";

type Player = { id: string; name: string; color: string; balance: number; joinedAt: string };
type Transaction = { id: string; kind: "transfer" | "adjustment" | "system"; from?: string; to?: string; amount: number; note: string; createdAt: string };
type Game = { id: string; name: string; code: string; initialBalance: number; createdAt: string; players: Player[]; transactions: Transaction[] };

const money = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
const playerKey = "tabuleiro-banco-player";
const adminKey = "tabuleiro-banco-admin";

function getSaved<T>(key: string): T | null {
  try { return JSON.parse(window.localStorage.getItem(key) || "null") as T | null; } catch { return null; }
}
function initials(name: string) { return name.split(" ").slice(0, 2).map((part) => part[0]).join("").toUpperCase(); }
function time(value: string) { return new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit" }).format(new Date(value)); }

function BankMark() {
  return <span className="bank-mark" aria-hidden="true"><i /><i /><i /></span>;
}

export function BankBoard() {
  const [game, setGame] = useState<Game | null>(null);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState("");
  const [screen, setScreen] = useState<"home" | "transfer" | "admin">("home");
  const [me, setMe] = useState<string | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [create, setCreate] = useState({ name: "Mesa de domingo", initialBalance: "1500" });
  const [joinName, setJoinName] = useState("");
  const [transfer, setTransfer] = useState({ to: "", amount: "", note: "" });
  const [adjust, setAdjust] = useState({ playerId: "", amount: "", note: "" });
  const [saving, setSaving] = useState(false);

  const load = useCallback(async (quiet = false) => {
    try {
      const response = await fetch("/api/bank-game", { cache: "no-store" });
      const data = await response.json() as { game: Game | null };
      setGame(data.game);
      if (data.game) {
        const saved = getSaved<{ gameId: string; playerId: string }>(playerKey);
        const key = window.localStorage.getItem(adminKey);
        setMe(saved?.gameId === data.game.id && data.game.players.some((player) => player.id === saved.playerId) ? saved.playerId : null);
        setIsAdmin(Boolean(key));
      } else {
        setMe(null); setIsAdmin(false);
      }
    } catch {
      if (!quiet) setNotice("Não foi possível alcançar o banco. Confira a conexão.");
    } finally { setLoading(false); }
  }, []);

  useEffect(() => {
    void load();
    const interval = window.setInterval(() => void load(true), 2500);
    return () => window.clearInterval(interval);
  }, [load]);

  const myPlayer = useMemo(() => game?.players.find((player) => player.id === me) || null, [game, me]);
  const ranked = useMemo(() => [...(game?.players || [])].sort((a, b) => b.balance - a.balance), [game]);

  async function send(action: string, data: Record<string, unknown>) {
    setSaving(true); setNotice("");
    try {
      const response = await fetch("/api/bank-game", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, ...data }) });
      const result = await response.json() as { game?: Game | null; error?: string; adminKey?: string; playerId?: string };
      if (!response.ok) throw new Error(result.error || "Operação não concluída.");
      if (result.game !== undefined) setGame(result.game);
      return result;
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Algo deu errado.");
      return null;
    } finally { setSaving(false); }
  }

  async function createGame(event: FormEvent) {
    event.preventDefault();
    const result = await send("create", { name: create.name, initialBalance: Number(create.initialBalance) });
    if (result?.game && result.adminKey) {
      window.localStorage.setItem(adminKey, result.adminKey);
      setIsAdmin(true); setScreen("admin");
      setNotice("Partida aberta! Peça para todos entrarem pelo mesmo endereço.");
    }
  }

  async function joinGame(event: FormEvent) {
    event.preventDefault();
    const result = await send("join", { name: joinName });
    if (result?.game && result.playerId) {
      window.localStorage.setItem(playerKey, JSON.stringify({ gameId: result.game.id, playerId: result.playerId }));
      setMe(result.playerId); setJoinName(""); setNotice(`Você entrou em ${result.game.name}.`);
    }
  }

  async function makeTransfer(event: FormEvent) {
    event.preventDefault();
    if (!me) return;
    const result = await send("transfer", { from: me, to: transfer.to, amount: Number(transfer.amount), note: transfer.note || "Transferência entre jogadores" });
    if (result) { setTransfer({ to: "", amount: "", note: "" }); setScreen("home"); setNotice("Transferência confirmada no livro-caixa."); }
  }

  async function adjustBalance(event: FormEvent) {
    event.preventDefault();
    const result = await send("adjust", { ...adjust, amount: Number(adjust.amount), adminKey: window.localStorage.getItem(adminKey) });
    if (result) { setAdjust({ playerId: "", amount: "", note: "" }); setNotice("Saldo atualizado pelo banco."); }
  }

  async function reset() {
    if (!window.confirm("Encerrar esta partida e apagar todos os saldos?")) return;
    const result = await send("reset", { adminKey: window.localStorage.getItem(adminKey) });
    if (result) { window.localStorage.removeItem(adminKey); window.localStorage.removeItem(playerKey); setScreen("home"); setNotice("Partida encerrada."); }
  }

  if (loading) return <main className="bank-shell"><div className="bank-loader"><BankMark /><span>abrindo o cofre…</span></div></main>;

  if (!game) return (
    <main className="bank-shell bank-start">
      <div className="orb orb-one" /><div className="orb orb-two" />
      <header className="bank-topbar"><div className="brand"><BankMark /><span>COFRE<span>+</span></span></div><p>Banco para o seu tabuleiro</p></header>
      <section className="welcome-grid">
        <div className="welcome-copy">
          <span className="eyebrow">BANCO DE PARTIDA · AO VIVO</span>
          <h1>Seu jogo.<br /><em>Seu banco.</em></h1>
          <p>Substitua as notas de papel por uma mesa digital. Cada movimento fica registrado, e o placar muda em tempo real.</p>
          <div className="feature-strip"><span>↗ transferências</span><span>◉ ranking ao vivo</span><span>✦ controle do banco</span></div>
        </div>
        <div className="start-card">
          <div className="card-corner">01</div><span className="eyebrow">ABRIR UMA MESA</span><h2>Quem será o banco?</h2>
          <form onSubmit={createGame}>
            <label>Nome da partida<input value={create.name} onChange={(event) => setCreate({ ...create, name: event.target.value })} placeholder="Ex.: Família Silva" required /></label>
            <label>Saldo inicial (R$)<input type="number" min="100" max="100000" value={create.initialBalance} onChange={(event) => setCreate({ ...create, initialBalance: event.target.value })} required /></label>
            <button className="bank-button primary" disabled={saving}>{saving ? "Abrindo…" : "Criar partida"}<span>→</span></button>
          </form>
          <p className="hint">Você será o administrador e poderá ajustar os saldos.</p>
        </div>
      </section>
      {notice && <p className="toast">{notice}</p>}
    </main>
  );

  return (
    <main className="bank-shell bank-app">
      <header className="bank-topbar app-bar">
        <div className="brand"><BankMark /><span>COFRE<span>+</span></span></div>
        <div className="game-title"><span className="live-dot" /> <strong>{game.name}</strong><small>Código {game.code}</small></div>
        <div className="top-actions"><button className="text-button" onClick={() => setScreen("home")}>Visão geral</button>{isAdmin && <button className="text-button" onClick={() => setScreen("admin")}>Banco</button>}</div>
      </header>

      {!me && screen !== "admin" && <section className="join-banner"><div><span className="eyebrow">ENTRAR NA MESA</span><h2>Escolha seu nome e receba {money.format(game.initialBalance)}.</h2></div><form onSubmit={joinGame}><input value={joinName} onChange={(event) => setJoinName(event.target.value)} placeholder="Seu nome" required minLength={2} /><button className="bank-button primary" disabled={saving}>Entrar <span>→</span></button></form></section>}

      {screen === "transfer" && myPlayer ? (
        <section className="action-page"><button className="back" onClick={() => setScreen("home")}>← Voltar</button><div className="action-card"><span className="eyebrow">TRANSFERÊNCIA DIRETA</span><h1>Enviar dinheiro</h1><p>De <strong>{myPlayer.name}</strong> · saldo disponível {money.format(myPlayer.balance)}</p><form onSubmit={makeTransfer}><label>Para<select value={transfer.to} onChange={(event) => setTransfer({ ...transfer, to: event.target.value })} required><option value="">Escolha um jogador</option>{game.players.filter((player) => player.id !== me).map((player) => <option key={player.id} value={player.id}>{player.name}</option>)}</select></label><label>Valor (R$)<input type="number" min="1" max={myPlayer.balance} value={transfer.amount} onChange={(event) => setTransfer({ ...transfer, amount: event.target.value })} required /></label><label>Motivo <span>(opcional)</span><input value={transfer.note} onChange={(event) => setTransfer({ ...transfer, note: event.target.value })} placeholder="Ex.: aluguel da Paulista" /></label><button className="bank-button primary" disabled={saving || !game.players.some((p) => p.id !== me)}>{saving ? "Confirmando…" : "Confirmar transferência"}<span>→</span></button></form></div></section>
      ) : screen === "admin" && isAdmin ? (
        <section className="action-page"><button className="back" onClick={() => setScreen("home")}>← Voltar</button><div className="action-card admin-card"><span className="eyebrow">PAINEL DO BANCO</span><h1>Ajustar saldo</h1><p>Use valores positivos para adicionar e negativos para cobrar um jogador.</p><form onSubmit={adjustBalance}><label>Jogador<select value={adjust.playerId} onChange={(event) => setAdjust({ ...adjust, playerId: event.target.value })} required><option value="">Escolha um jogador</option>{game.players.map((player) => <option key={player.id} value={player.id}>{player.name} · {money.format(player.balance)}</option>)}</select></label><label>Valor (R$)<input type="number" step="1" value={adjust.amount} onChange={(event) => setAdjust({ ...adjust, amount: event.target.value })} placeholder="Ex.: 200 ou -50" required /></label><label>Descrição<input value={adjust.note} onChange={(event) => setAdjust({ ...adjust, note: event.target.value })} placeholder="Ex.: prêmio de volta" /></label><button className="bank-button primary" disabled={saving}>{saving ? "Atualizando…" : "Aplicar ajuste"}<span>→</span></button></form><button className="danger-button" onClick={() => void reset()}>Encerrar e apagar partida</button></div></section>
      ) : (
        <section className="bank-dashboard">
          <div className="dashboard-main">
            <section className="balance-card">
              <div className="balance-lines" /><div className="balance-head"><span className="eyebrow">{myPlayer ? "SEU SALDO EM JOGO" : "MESA ABERTA"}</span><span className="secure">✦ SINCRONIZADO</span></div>
              {myPlayer ? <><p className="balance-name">{myPlayer.name}</p><p className="balance-number">{money.format(myPlayer.balance)}</p><div className="balance-foot"><span>Conta #{myPlayer.id.slice(-6).toUpperCase()}</span><span>COFRE+ DIGITAL</span></div></> : <><p className="balance-name">Aguardando jogadores</p><p className="balance-number">{game.players.length} <small>na mesa</small></p><div className="balance-foot"><span>Entre para receber seu saldo</span><span>COFRE+ DIGITAL</span></div></>}
            </section>
            <section className="quick-actions"><div><span className="eyebrow">MOVIMENTAR</span><h2>O que você quer fazer?</h2></div><div className="quick-grid"><button onClick={() => myPlayer ? setScreen("transfer") : setNotice("Entre na mesa para fazer transferências.")}><b>↗</b><span>Enviar<br />dinheiro</span></button><button onClick={() => document.getElementById("ranking")?.scrollIntoView({ behavior: "smooth" })}><b>⌁</b><span>Ver<br />ranking</span></button>{isAdmin && <button onClick={() => setScreen("admin")}><b>+</b><span>Ações do<br />banco</span></button>}</div></section>
            <section className="ledger"><div className="section-title"><div><span className="eyebrow">LIVRO-CAIXA</span><h2>Últimas movimentações</h2></div><span className="pulse-label"><i /> AO VIVO</span></div><div className="ledger-list">{game.transactions.length === 0 ? <p className="empty">Ainda não há movimentações.</p> : game.transactions.slice(0, 7).map((tx) => { const from = game.players.find((p) => p.id === tx.from); const to = game.players.find((p) => p.id === tx.to); const incoming = tx.kind === "adjustment" && tx.amount > 0; return <article className="ledger-row" key={tx.id}><span className={`tx-icon ${tx.kind}`}>{tx.kind === "transfer" ? "↗" : tx.kind === "adjustment" ? (tx.amount > 0 ? "+" : "−") : "✦"}</span><div><strong>{tx.kind === "transfer" ? `${from?.name || "Jogador"} → ${to?.name || "Jogador"}` : tx.note}</strong><p>{tx.kind === "transfer" ? tx.note : tx.kind === "adjustment" ? `${to?.name || "Jogador"} · ${tx.note}` : "Sistema"}</p></div><div className={`tx-value ${incoming ? "positive" : tx.kind === "adjustment" && tx.amount < 0 ? "negative" : ""}`}>{tx.kind === "adjustment" ? (tx.amount > 0 ? "+" : "−") : ""}{money.format(Math.abs(tx.amount))}<small>{time(tx.createdAt)}</small></div></article>; })}</div></section>
          </div>
          <aside id="ranking" className="rank-panel"><div className="rank-head"><div><span className="eyebrow">PLACAR DA MESA</span><h2>Top dinheiro</h2></div><span>{game.players.length} jogadores</span></div><div className="rank-list">{ranked.length === 0 ? <p className="empty">Ninguém entrou ainda.</p> : ranked.map((player, index) => <article className={`rank-row ${player.id === me ? "current" : ""}`} key={player.id}><span className="rank-number">{String(index + 1).padStart(2, "0")}</span><span className="avatar" style={{ backgroundColor: player.color }}>{initials(player.name)}</span><div><strong>{player.name}{player.id === me && <small> você</small>}</strong><p>{index === 0 ? "No comando" : `${money.format(Math.max(0, ranked[0].balance - player.balance))} até o topo`}</p></div><b>{money.format(player.balance)}</b></article>)}</div><div className="rank-footer"><span>Saldo total</span><b>{money.format(game.players.reduce((sum, player) => sum + player.balance, 0))}</b></div></aside>
        </section>
      )}
      {notice && <p className="toast">{notice}<button onClick={() => setNotice("")} aria-label="Fechar aviso">×</button></p>}
    </main>
  );
}
