import { env } from "../config/env.ts";

export type NotifyResult = {
  telegram: "ok" | "skipped" | "error";
  resend: "ok" | "skipped" | "error";
};

async function sendTelegram(message: string): Promise<"ok" | "skipped" | "error"> {
  if (!env.telegramBotToken || !env.telegramChatId) return "skipped";
  try {
    const response = await fetch(`https://api.telegram.org/bot${env.telegramBotToken}/sendMessage`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        chat_id: env.telegramChatId,
        text: message,
        parse_mode: "HTML",
      }),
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

async function sendResend(message: string): Promise<"ok" | "skipped" | "error"> {
  if (!env.resendApiKey || !env.resendFrom || !env.resendTo) return "skipped";
  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        authorization: `Bearer ${env.resendApiKey}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        from: env.resendFrom,
        to: env.resendTo.split(",").map((item) => item.trim()).filter(Boolean),
        subject: "Comida by Peranto — aviso",
        text: message,
      }),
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
  const [telegram, resend] = await Promise.all<"ok" | "skipped" | "error">([
    wantsTelegram ? sendTelegram(clean) : skipped,
    wantsResend ? sendResend(clean) : skipped,
  ]);
  return { telegram, resend };
}

export function notifyMessage(title: string, detail: string): string {
  return `${title}\n${detail}`;
}
