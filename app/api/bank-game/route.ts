import { NextResponse } from "next/server";

import { getBankGame, saveBankGame } from "@/lib/storage";
import type { BankGame, BankPlayer, BankTransaction } from "@/lib/types";

export const dynamic = "force-dynamic";

const colors = ["#5eead4", "#a3e635", "#fbbf24", "#c4b5fd", "#fb7185", "#60a5fa"];

function publicGame(game: BankGame | null) {
  if (!game) return null;
  const { adminKey: _adminKey, ...safeGame } = game;
  return safeGame;
}

function newId(prefix: string) {
  return `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
}

export async function GET() {
  return NextResponse.json({ game: publicGame(await getBankGame()) });
}

export async function POST(request: Request) {
  try {
    const body = await request.json() as Record<string, unknown>;
    const action = body.action;
    let game = await getBankGame();

    if (action === "create") {
      const name = String(body.name || "Partida de Banco").trim().slice(0, 48);
      const initialBalance = Math.max(100, Math.min(100000, Number(body.initialBalance) || 1500));
      const adminKey = crypto.randomUUID();
      game = {
        id: newId("game"),
        name,
        code: Math.random().toString(36).slice(2, 7).toUpperCase(),
        adminKey,
        initialBalance,
        createdAt: new Date().toISOString(),
        players: [],
        transactions: [{ id: newId("tx"), kind: "system", amount: 0, note: "Partida criada. Banco aberto.", createdAt: new Date().toISOString() }],
      };
      await saveBankGame(game);
      return NextResponse.json({ game: publicGame(game), adminKey });
    }

    if (!game) return NextResponse.json({ error: "Nenhuma partida foi iniciada." }, { status: 404 });

    if (action === "join") {
      const name = String(body.name || "").trim().slice(0, 24);
      if (name.length < 2) return NextResponse.json({ error: "Digite um nome com pelo menos 2 letras." }, { status: 400 });
      if (game.players.some((player) => player.name.toLocaleLowerCase() === name.toLocaleLowerCase())) {
        return NextResponse.json({ error: "Esse nome já está na mesa." }, { status: 409 });
      }
      const player: BankPlayer = { id: newId("player"), name, color: colors[game.players.length % colors.length], balance: game.initialBalance, joinedAt: new Date().toISOString() };
      game.players.push(player);
      game.transactions.unshift({ id: newId("tx"), kind: "system", to: player.id, amount: game.initialBalance, note: `${player.name} entrou na partida`, createdAt: new Date().toISOString() });
      await saveBankGame(game);
      return NextResponse.json({ game: publicGame(game), playerId: player.id });
    }

    if (action === "transfer") {
      const from = String(body.from || "");
      const to = String(body.to || "");
      const amount = Math.floor(Number(body.amount));
      const note = String(body.note || "Transferência entre jogadores").trim().slice(0, 72);
      const sender = game.players.find((player) => player.id === from);
      const recipient = game.players.find((player) => player.id === to);
      if (!sender || !recipient || sender.id === recipient.id || !Number.isFinite(amount) || amount <= 0) return NextResponse.json({ error: "Confira os dados da transferência." }, { status: 400 });
      if (sender.balance < amount) return NextResponse.json({ error: "Saldo insuficiente para esta transferência." }, { status: 400 });
      sender.balance -= amount;
      recipient.balance += amount;
      game.transactions.unshift({ id: newId("tx"), kind: "transfer", from, to, amount, note, createdAt: new Date().toISOString() });
    } else if (action === "adjust") {
      if (body.adminKey !== game.adminKey) return NextResponse.json({ error: "Chave de administrador inválida." }, { status: 403 });
      const player = game.players.find((candidate) => candidate.id === String(body.playerId || ""));
      const amount = Math.floor(Number(body.amount));
      const note = String(body.note || "Ajuste do banco").trim().slice(0, 72);
      if (!player || !Number.isFinite(amount) || amount === 0) return NextResponse.json({ error: "Escolha um jogador e um valor válido." }, { status: 400 });
      if (player.balance + amount < 0) return NextResponse.json({ error: "O saldo não pode ficar negativo." }, { status: 400 });
      player.balance += amount;
      game.transactions.unshift({ id: newId("tx"), kind: "adjustment", to: player.id, amount, note, createdAt: new Date().toISOString() });
    } else if (action === "reset") {
      if (body.adminKey !== game.adminKey) return NextResponse.json({ error: "Chave de administrador inválida." }, { status: 403 });
      await saveBankGame(null);
      return NextResponse.json({ game: null });
    } else {
      return NextResponse.json({ error: "Ação desconhecida." }, { status: 400 });
    }

    game.transactions = game.transactions.slice(0, 40);
    await saveBankGame(game);
    return NextResponse.json({ game: publicGame(game) });
  } catch {
    return NextResponse.json({ error: "Não foi possível processar a operação." }, { status: 400 });
  }
}
