// King ap Telegram bot + sync API (Supabase Edge Function "tg")
// Secrets needed: TELEGRAM_BOT_TOKEN (set in Supabase dashboard → Edge Functions → Secrets)
import { createClient } from "npm:@supabase/supabase-js@2";

const TOKEN = Deno.env.get("TELEGRAM_BOT_TOKEN") ?? "";
const APP = "https://rkingloii5229.github.io/king-ap/";
const SB_URL = Deno.env.get("SUPABASE_URL")!;
const SELF = SB_URL + "/functions/v1/tg";
const db = createClient(SB_URL, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};
const enc = new TextEncoder();
const json = (o: unknown, s = 200) =>
  new Response(JSON.stringify(o), { status: s, headers: { ...CORS, "content-type": "application/json" } });

/* ---------- crypto ---------- */
const hex = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
async function hmac(key: Uint8Array, data: string) {
  const k = await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", k, enc.encode(data)));
}
async function sha(s: string) {
  return hex(new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(s))));
}
const whSecret = async () => (await sha("wh:" + TOKEN)).slice(0, 48);
function safeEq(a: string, b: string) {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}
// Validates Telegram Mini App initData. Returns the Telegram user or null.
async function verifyInit(initData: unknown): Promise<{ id: number; first_name?: string } | null> {
  if (typeof initData !== "string" || !initData || !TOKEN) return null;
  const p = new URLSearchParams(initData);
  const hash = p.get("hash");
  if (!hash) return null;
  p.delete("hash");
  const dcs = [...p.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([k, v]) => `${k}=${v}`).join("\n");
  const secret = await hmac(enc.encode("WebAppData"), TOKEN);
  if (!safeEq(hex(await hmac(secret, dcs)), hash)) return null;
  const ad = Number(p.get("auth_date"));
  if (!ad || Date.now() / 1000 - ad > 7 * 86400) return null;
  try {
    const u = JSON.parse(p.get("user") || "null");
    return u && typeof u.id === "number" ? u : null;
  } catch { return null; }
}

/* ---------- telegram ---------- */
async function tg(method: string, body: Record<string, unknown>) {
  const r = await fetch(`https://api.telegram.org/bot${TOKEN}/${method}`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
  });
  return await r.json().catch(() => ({}));
}
const esc = (s: unknown) => String(s ?? "").replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]!));
const openBtn = [{ text: "📱 ເປີດແອັບ", web_app: { url: APP } }];
const send = (chat: number, text: string, kb?: unknown[][]) =>
  tg("sendMessage", { chat_id: chat, text, parse_mode: "HTML", reply_markup: { inline_keyboard: kb ?? [openBtn] } });

/* ---------- time (Laos, UTC+7) ---------- */
const now7 = () => new Date(Date.now() + 7 * 3600e3);
const today = () => now7().toISOString().slice(0, 10);

/* ---------- money ---------- */
type Tx = { id: string; type: "exp" | "inc"; amt: number; cur: string; cat: string; date: string; note: string };
type Cat = { id: string; i: string; n: string };
const DEF_CUR = [{ code: "LAK", sym: "ກີບ", rate: 1 }, { code: "THB", sym: "฿", rate: 650 }, { code: "USD", sym: "$", rate: 21800 }, { code: "CNY", sym: "¥", rate: 3000 }];
const DEF_EXP: Cat[] = [{ id: "food", i: "🍜", n: "ອາຫານ" }, { id: "drink", i: "☕", n: "ເຄື່ອງດື່ມ" }, { id: "travel", i: "🛵", n: "ເດີນທາງ" }, { id: "shop", i: "🛍️", n: "ເຄື່ອງໃຊ້" }, { id: "bill", i: "💡", n: "ໄຟ/ນ້ຳ/ເນັດ" }, { id: "home", i: "🏠", n: "ທີ່ພັກ" }, { id: "fun", i: "🎮", n: "ບັນເທີງ" }, { id: "health", i: "💊", n: "ສຸຂະພາບ" }, { id: "edu", i: "📚", n: "ການຮຽນ" }, { id: "gift", i: "🎁", n: "ຂອງຂວັນ" }, { id: "other", i: "📦", n: "ອື່ນໆ" }];
const DEF_INC: Cat[] = [{ id: "salary", i: "💼", n: "ເງິນເດືອນ" }, { id: "side", i: "💻", n: "ວຽກເສີມ" }, { id: "sale", i: "🏷️", n: "ຂາຍເຄື່ອງ" }, { id: "giftin", i: "🧧", n: "ໄດ້ຮັບ" }, { id: "otherin", i: "💰", n: "ອື່ນໆ" }];
// deno-lint-ignore no-explicit-any
type State = any;
const curs = (st: State) => (Array.isArray(st?.settings?.currencies) && st.settings.currencies.length ? st.settings.currencies : DEF_CUR);
const cats = (st: State, k: "expCats" | "incCats") => (Array.isArray(st?.settings?.[k]) && st.settings[k].length ? st.settings[k] : (k === "expCats" ? DEF_EXP : DEF_INC)) as Cat[];
const rate = (st: State, c: string) => Number(curs(st).find((x: { code: string }) => x.code === c)?.rate ?? DEF_CUR.find((x) => x.code === c)?.rate ?? 1) || 1;
function fmt(st: State, v: number, c = "LAK") {
  const o = curs(st).find((x: { code: string }) => x.code === c) || DEF_CUR.find((x) => x.code === c) || { sym: c };
  const n = Math.abs(v).toLocaleString("en-US", { maximumFractionDigits: c === "LAK" ? 0 : 2 });
  return (v < 0 ? "-" : "") + (c === "LAK" ? `${n} ${o.sym}` : `${o.sym}${n}`);
}

const CUR_RE: [RegExp, string][] = [
  [/thb|บาท|ບາດ|฿/i, "THB"], [/usd|\$|ໂດລາ|dollar/i, "USD"], [/cny|rmb|¥|ຢວນ|หยวน/i, "CNY"], [/lak|ກີບ|₭|kip/i, "LAK"],
];
const CUR_WORDS = /thb|บาท|ບາດ|฿|usd|\$|ໂດລາ|dollar|cny|rmb|¥|ຢວນ|หยวน|lak|ກີບ|₭|kip/gi;
const KW: [string, RegExp][] = [
  ["bill", /ຄ່າໄຟ|ໄຟຟ້າ|ນ້ຳປະປາ|ຄ່ານ້ຳ|ເນັດ|ອິນເຕີເນັດ|ເຕີມເງິນ|ເຕີມບັດ|ບັດໂທ|wifi|internet/i],
  ["travel", /ນ້ຳມັນ|ລົດ|ແທັກຊີ|ຕຸກຕຸກ|loca|ໂລກ້າ|grab|ຍົນ|ຈອດ|taxi|fuel/i],
  ["home", /ຄ່າເຊົ່າ|ເຊົ່າ|ຫ້ອງພັກ|rent/i],
  ["drink", /ກາເຟ|ຊານົມ|ຊາ|ນ້ຳ|ເບຍ|ໂກໂກ້|ນົມ|coffee|tea|beer|cafe/i],
  ["food", /ເຝີ|ເຂົ້າ|ອາຫານ|ກິນ|ຕຳ|ປີ້ງ|ໄກ່|ໝູ|ຊີ້ນ|ລາບ|ໝີ່|ສະເຕັກ|ຊາບູ|ປາ|ແຈ່ວ|ຂະໜົມ|ໝາກ|pizza|kfc|food|lunch|dinner/i],
  ["health", /ຢາ|ໂຮງໝໍ|ຄລີນິກ|ໝໍ|gym|ຟິດເນັດ|ແຂ້ວ/i],
  ["edu", /ປຶ້ມ|ຮຽນ|ຄອດ|course|book/i],
  ["fun", /ໜັງ|ເກມ|game|netflix|youtube|spotify|ຄາລາໂອເກະ|karaoke/i],
  ["gift", /ຂອງຂວັນ|ທຳບຸນ|ໃສ່ຊອງ|ບຸນ|gift/i],
  ["shop", /ຊື້|ເຄື່ອງ|ເສື້ອ|ໂສ້ງ|ເກີບ|shopee|lazada|ຕະຫຼາດ|ຊຸບເປີ|mart/i],
];
const KW_INC: [string, RegExp][] = [["salary", /ເງິນເດືອນ|salary/i], ["sale", /ຂາຍ|sale/i], ["giftin", /ໄດ້ຮັບ|ຊອງ|ໂບນັດ|bonus/i], ["side", /ວຽກເສີມ|freelance|ຮັບຈ້າງ/i]];

function parseTx(text: string, st: State): Tx | null {
  let t = text.trim(), inc = false;
  if (t.startsWith("+")) { inc = true; t = t.slice(1); }
  const pre = /^(ລາຍຮັບ|ຮັບ|income)\s*/i;
  if (pre.test(t)) { inc = true; t = t.replace(pre, ""); }
  const m = t.match(/(\d[\d,]*(?:\.\d+)?)(?:\s*(k|ພັນ|ແສນ|ລ້ານ|m)(?![a-z]))?/i);
  if (!m) return null;
  let a = parseFloat(m[1].replace(/,/g, ""));
  const u = (m[2] || "").toLowerCase();
  if (u === "k" || u === "ພັນ") a *= 1e3; else if (u === "ແສນ") a *= 1e5; else if (u === "ລ້ານ" || u === "m") a *= 1e6;
  if (!(a > 0) || a > 1e12) return null;
  let cur = "LAK";
  for (const [re, c] of CUR_RE) if (re.test(t)) { cur = c; break; }
  const note = (t.slice(0, m.index) + " " + t.slice((m.index ?? 0) + m[0].length)).replace(CUR_WORDS, "").replace(/\s+/g, " ").trim().slice(0, 80);
  if (/ເງິນເດືອນ|salary/i.test(note)) inc = true;
  const list = cats(st, inc ? "incCats" : "expCats");
  const has = (id: string) => list.some((c) => c.id === id);
  let cat = "";
  for (const [id, re] of (inc ? KW_INC : KW)) if (re.test(note) && has(id)) { cat = id; break; }
  if (!cat) cat = has(inc ? "otherin" : "other") ? (inc ? "otherin" : "other") : list[list.length - 1]?.id || "";
  a = cur === "LAK" ? Math.round(a) : Math.round(a * 100) / 100;
  const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  return { id, type: inc ? "inc" : "exp", amt: a, cur, cat, date: today(), note };
}

/* ---------- data ---------- */
async function getUser(id: number) {
  const { data } = await db.from("tg_users").select("*").eq("tg_id", id).maybeSingle();
  return data;
}
async function allTx(id: number, st: State): Promise<Tx[]> {
  const { data } = await db.from("tg_inbox").select("item").eq("tg_id", id);
  const base: Tx[] = Array.isArray(st?.tx) ? st.tx : [];
  const seen = new Set(base.map((t) => t.id));
  return [...base, ...((data ?? []).map((r) => r.item as Tx).filter((t) => !seen.has(t.id)))];
}
function sums(st: State, txs: Tx[]) {
  const td = today(), ym = td.slice(0, 7);
  let dExp = 0, dN = 0, mInc = 0, mExp = 0;
  for (const t of txs) {
    const v = Number(t.amt) * rate(st, t.cur);
    if (t.date === td && t.type === "exp") { dExp += v; dN++; }
    if (String(t.date).slice(0, 7) === ym) t.type === "inc" ? (mInc += v) : (mExp += v);
  }
  return { dExp, dN, mInc, mExp };
}
const catLabel = (st: State, t: Tx) => {
  const c = [...cats(st, "expCats"), ...cats(st, "incCats")].find((x) => x.id === t.cat);
  return c ? `${c.i} ${c.n}` : "📦";
};
const MONTHS = ["ມັງກອນ", "ກຸມພາ", "ມີນາ", "ເມສາ", "ພຶດສະພາ", "ມິຖຸນາ", "ກໍລະກົດ", "ສິງຫາ", "ກັນຍາ", "ຕຸລາ", "ພະຈິກ", "ທັນວາ"];

const HELP = (name: string, hour: number, on: boolean) =>
  `ສະບາຍດີ ${esc(name)}! 👋\nຂ້ອຍແມ່ນ <b>King ap</b>. ພິມລາຍຈ່າຍມາໄດ້ເລີຍ ເຊັ່ນ:\n` +
  `• <code>ເຝີ 45000</code>\n• <code>ກາເຟ 25k</code>\n• <code>ນ້ຳມັນ 100 ບາດ</code>\n• <code>+5000000 ເງິນເດືອນ</code> (ລາຍຮັບ ໃຫ້ໃສ່ + ຂ້າງໜ້າ)\n\n` +
  `<b>ຄຳສັ່ງ</b>\n/balance ຫຼື ພິມ <code>ຍອດ</code> ຍອດເດືອນນີ້\n/today ຫຼື ພິມ <code>ມື້ນີ້</code> ລາຍການມື້ນີ້\n` +
  `/remind ເວລາເຕືອນ (ຕອນນີ້: ${on ? `${hour}:00` : "ປິດ"})\n\nລາຍການທີ່ພິມຢູ່ນີ້ ຈະເຂົ້າແອັບເອງເມື່ອເປີດແອັບຄັ້ງຕໍ່ໄປ.`;

/* ---------- handlers ---------- */
// deno-lint-ignore no-explicit-any
async function onMessage(msg: any) {
  if (msg.chat?.type !== "private" || typeof msg.text !== "string") return;
  const from = msg.from, chat = msg.chat.id;
  await db.from("tg_users").upsert({ tg_id: from.id, chat_id: chat, name: from.first_name ?? "" }, { onConflict: "tg_id" });
  const u = await getUser(from.id);
  const st = u?.state ?? null;
  const text = msg.text.trim();
  const cmd = text.split(/\s+/)[0].toLowerCase().replace(/@\w+$/, "");

  if (cmd === "/start" || cmd === "/help" || text === "ຊ່ວຍ") {
    return send(chat, HELP(from.first_name ?? "", u?.remind_hour ?? 20, u?.remind ?? true));
  }
  if (cmd === "/balance" || /^ຍອດ/.test(text)) {
    const s = sums(st, await allTx(from.id, st));
    const mo = MONTHS[Number(today().slice(5, 7)) - 1];
    return send(chat, `💰 <b>ເດືອນ${mo}</b>\nລາຍຮັບ: ${fmt(st, s.mInc)}\nລາຍຈ່າຍ: ${fmt(st, s.mExp)}\n<b>ເຫຼືອ: ${fmt(st, s.mInc - s.mExp)}</b>\n\n📅 ມື້ນີ້ຈ່າຍ ${fmt(st, s.dExp)} (${s.dN} ລາຍການ)` +
      (st ? "" : "\n\n<i>ເປີດແອັບ 1 ຄັ້ງ ເພື່ອໃຫ້ຍອດລວມລາຍການໃນແອັບນຳ</i>"));
  }
  if (cmd === "/today" || /^ມື້ນີ້/.test(text)) {
    const txs = (await allTx(from.id, st)).filter((t) => t.date === today());
    if (!txs.length) return send(chat, "📅 ມື້ນີ້ຍັງບໍ່ມີລາຍການ");
    const s = sums(st, txs);
    const lines = txs.slice(-20).map((t) => `${t.type === "inc" ? "➕" : "➖"} ${esc(t.note || catLabel(st, t))} ${fmt(st, t.amt, t.cur)}`);
    return send(chat, `📅 <b>ມື້ນີ້</b>\n${lines.join("\n")}\n\nລວມຈ່າຍ: <b>${fmt(st, s.dExp)}</b>`);
  }
  if (cmd === "/remind" || /^ເຕືອນ/.test(text)) {
    const arg = text.split(/\s+/)[1]?.toLowerCase();
    if (arg === "off" || arg === "ປິດ") {
      await db.from("tg_users").update({ remind: false }).eq("tg_id", from.id);
      return send(chat, "🔕 ປິດການເຕືອນແລ້ວ. ເປີດຄືນ: <code>/remind 20</code>");
    }
    const h = Number(arg);
    if (arg && Number.isInteger(h) && h >= 0 && h <= 23) {
      await db.from("tg_users").update({ remind: true, remind_hour: h }).eq("tg_id", from.id);
      return send(chat, `🔔 ຈະເຕືອນທຸກມື້ ເວລາ <b>${h}:00</b>`);
    }
    return send(chat, `🔔 ການເຕືອນ: <b>${u?.remind ? `${u.remind_hour}:00 ທຸກມື້` : "ປິດ"}</b>\n\nປ່ຽນເວລາ: <code>/remind 21</code>\nປິດ: <code>/remind off</code>`);
  }
  if (text.startsWith("/")) return send(chat, "ບໍ່ຮູ້ຈັກຄຳສັ່ງນີ້. ພິມ /help");

  const t = parseTx(text, st);
  if (!t) return send(chat, "ບໍ່ເຫັນຈຳນວນເງິນ 🤔\nລອງພິມແບບນີ້: <code>ເຝີ 45000</code> ຫຼື /help");
  await db.from("tg_inbox").insert({ id: t.id, tg_id: from.id, item: t });
  const s = sums(st, await allTx(from.id, st));
  return send(chat,
    `✅ ບັນທຶກ${t.type === "inc" ? "ລາຍຮັບ" : "ລາຍຈ່າຍ"}: <b>${fmt(st, t.amt, t.cur)}</b>\n${catLabel(st, t)}${t.note ? " · " + esc(t.note) : ""}\n\n📅 ມື້ນີ້ຈ່າຍແລ້ວ ${fmt(st, s.dExp)}`,
    [[{ text: "↩️ ຍົກເລີກ", callback_data: "u:" + t.id }], openBtn]);
}

// deno-lint-ignore no-explicit-any
async function onCallback(cq: any) {
  const data = String(cq.data || "");
  if (data.startsWith("u:")) {
    const { data: del } = await db.from("tg_inbox").delete().eq("id", data.slice(2)).eq("tg_id", cq.from.id).select("id");
    if (del && del.length) {
      await tg("editMessageText", { chat_id: cq.message.chat.id, message_id: cq.message.message_id, text: "↩️ ຍົກເລີກລາຍການນີ້ແລ້ວ" });
      return tg("answerCallbackQuery", { callback_query_id: cq.id, text: "ຍົກເລີກແລ້ວ" });
    }
    return tg("answerCallbackQuery", { callback_query_id: cq.id, text: "ລາຍການນີ້ເຂົ້າແອັບແລ້ວ. ລຶບໃນແອັບແທນ", show_alert: true });
  }
  return tg("answerCallbackQuery", { callback_query_id: cq.id });
}

async function runReminders() {
  const h = now7().getUTCHours(), td = today();
  const { data: users } = await db.from("tg_users").select("*").eq("remind", true).eq("remind_hour", h);
  let n = 0;
  for (const u of users ?? []) {
    if (u.last_remind === td) continue;
    const st = u.state;
    const s = sums(st, await allTx(u.tg_id, st));
    const water = Number(st?.health?.water?.[td] || 0), goal = Number(st?.settings?.waterGoal || 8);
    const habits = Array.isArray(st?.habits) ? st.habits : [];
    const hd = habits.filter((x: { days?: Record<string, boolean> }) => x.days?.[td]).length;
    let msg = `🌙 <b>ສະຫຼຸບມື້ນີ້</b>\n💸 ຈ່າຍ ${fmt(st, s.dExp)} (${s.dN} ລາຍການ)\n💧 ນ້ຳ ${water}/${goal} ແກ້ວ`;
    if (habits.length) msg += `\n✅ ນິໄສ ${hd}/${habits.length}`;
    msg += `\n\nມີລາຍຈ່າຍທີ່ຍັງບໍ່ໄດ້ບັນທຶກບໍ່? ພິມມາໄດ້ເລີຍ ເຊັ່ນ <code>ເຂົ້າແລງ 50000</code>`;
    const r = await send(u.chat_id, msg);
    if (r?.ok || r?.error_code === 403) {
      await db.from("tg_users").update(r?.error_code === 403 ? { remind: false } : { last_remind: td }).eq("tg_id", u.tg_id);
      n++;
    }
  }
  return n;
}

/* ---------- router ---------- */
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
  const url = new URL(req.url);
  try {
    if (!TOKEN) return json({ error: "TELEGRAM_BOT_TOKEN secret is not set" }, 500);

    // One-time setup: point the bot's webhook at this function
    if (url.searchParams.get("setup") === "1") {
      const r = await tg("setWebhook", { url: SELF, secret_token: await whSecret(), allowed_updates: ["message", "callback_query"], drop_pending_updates: true });
      await tg("setMyCommands", { commands: [
        { command: "balance", description: "ຍອດເດືອນນີ້" },
        { command: "today", description: "ລາຍການມື້ນີ້" },
        { command: "remind", description: "ຕັ້ງເວລາເຕືອນ" },
        { command: "help", description: "ວິທີໃຊ້" },
      ] });
      await tg("setMyDescription", { description: "ບັນທຶກລາຍຮັບ-ລາຍຈ່າຍ, ແບ່ງບິນ, ສຸຂະພາບ ແລະ ປະຈຳວັນ. ພິມ ເຊັ່ນ “ເຝີ 45000” ເພື່ອບັນທຶກໄດ້ເລີຍ." });
      return json({ webhook: r?.ok === true, description: r?.description ?? null });
    }

    // Hourly reminders (called by pg_cron)
    if (url.searchParams.get("cron") === "1") {
      const key = req.headers.get("x-cron-key") ?? "";
      const { data: ok } = await db.rpc("check_cron_key", { key });
      if (!ok) return json({ error: "forbidden" }, 403);
      return json({ sent: await runReminders() });
    }

    // Mini App sync API
    const api = url.searchParams.get("api");
    if (api && req.method === "POST") {
      const body = await req.json().catch(() => ({}));
      const user = await verifyInit(body.initData);
      if (!user) return json({ error: "unauthorized" }, 401);
      if (api === "pull") {
        const { data } = await db.from("tg_inbox").select("item").eq("tg_id", user.id).order("created_at");
        return json({ items: (data ?? []).map((r) => r.item) });
      }
      if (api === "push") {
        const st = body.state && typeof body.state === "object" ? body.state : null;
        const up: Record<string, unknown> = { tg_id: user.id, chat_id: user.id, name: user.first_name ?? "" };
        if (st) { up.state = st; up.state_at = new Date().toISOString(); }
        await db.from("tg_users").upsert(up, { onConflict: "tg_id" });
        const ack = Array.isArray(body.ack) ? body.ack.filter((x: unknown) => typeof x === "string").slice(0, 500) : [];
        if (ack.length) await db.from("tg_inbox").delete().eq("tg_id", user.id).in("id", ack);
        return json({ ok: true });
      }
      return json({ error: "unknown api" }, 400);
    }

    // Telegram webhook
    if (req.method === "POST") {
      const sec = req.headers.get("x-telegram-bot-api-secret-token") ?? "";
      if (!safeEq(sec, await whSecret())) return json({ error: "forbidden" }, 403);
      const up = await req.json();
      if (up.message) await onMessage(up.message);
      else if (up.callback_query) await onCallback(up.callback_query);
      return json({ ok: true });
    }
    return json({ ok: true, app: "King ap bot" });
  } catch (e) {
    console.error(e);
    return json({ error: "server error" }, 500);
  }
});
