import { env } from "../config/env.ts";
import { loadSecrets } from "./notification-secrets.ts";

export type NotifyResult = {
  telegram: "ok" | "skipped" | "error";
  resend: "ok" | "skipped" | "error";
};

export type TelegramButton = {
  text: string;
  url?: string;
  callback_data?: string;
};

async function sendTelegram(
  message: string,
  botToken: string,
  chatId: string,
  replyMarkup?: TelegramButton[][],
): Promise<"ok" | "skipped" | "error"> {
  if (!botToken || !chatId) return "skipped";
  try {
    const response = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        chat_id: chatId,
        text: message,
        parse_mode: "HTML",
        ...(replyMarkup?.length ? { reply_markup: { inline_keyboard: replyMarkup } } : {}),
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) {
      console.error("Telegram respondió", response.status);
      return "error";
    }
    return "ok";
  } catch (error) {
    console.error("No se pudo enviar aviso de Telegram", error);
    return "error";
  }
}

async function sendResend(
  message: string,
  apiKey: string,
  from: string,
  to: string,
): Promise<"ok" | "skipped" | "error"> {
  if (!apiKey || !from || !to) return "skipped";
  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        authorization: `Bearer ${apiKey}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        from,
        to: to.split(",").map((item) => item.trim()).filter(Boolean),
        subject: "Comida by Peranto — aviso",
        text: message,
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) {
      console.error("Resend respondió", response.status);
      return "error";
    }
    return "ok";
  } catch (error) {
    console.error("No se pudo enviar aviso por Resend", error);
    return "error";
  }
}

export async function notify(message: string, channel = env.notifyChannel): Promise<NotifyResult> {
  const clean = message.trim();
  if (!clean || channel === "none") return { telegram: "skipped", resend: "skipped" };
  const wantsTelegram = channel === "telegram" || channel === "both";
  const wantsResend = channel === "resend" || channel === "both";
  const skipped: "skipped" = "skipped";
  const secrets = await loadSecrets();
  const botToken = env.telegramBotToken || secrets.telegramBotToken || "";
  const chatId = env.telegramChatId || secrets.telegramChatId || "";
  const apiKey = env.resendApiKey || secrets.resendApiKey || "";
  const from = env.resendFrom || secrets.resendFrom || "";
  const to = env.resendTo || secrets.resendTo || "";
  const [telegram, resend] = await Promise.all<"ok" | "skipped" | "error">([
    wantsTelegram ? sendTelegram(clean, botToken, chatId) : skipped,
    wantsResend ? sendResend(clean, apiKey, from, to) : skipped,
  ]);
  return { telegram, resend };
}

export async function notifyTelegram(
  message: string,
  buttons?: TelegramButton[][],
): Promise<"ok" | "skipped" | "error"> {
  const clean = message.trim();
  if (!clean) return "skipped";
  const secrets = await loadSecrets();
  const botToken = env.telegramBotToken || secrets.telegramBotToken || "";
  const chatId = env.telegramChatId || secrets.telegramChatId || "";
  return sendTelegram(clean, botToken, chatId, buttons);
}

export function notifyMessage(title: string, detail: string): string {
  return `${title}\n${detail}`;
}
