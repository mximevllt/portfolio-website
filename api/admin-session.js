import crypto from "node:crypto";
import { isAuthorized, sendJson } from "../server/tracking-utils.js";

export default function handler(req, res) {
  if (req.method === "DELETE") {
    res.setHeader("Set-Cookie", "mv_admin=; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=0");
    return sendJson(res, 200, { ok: true });
  }
  if (req.method !== "POST") return sendJson(res, 405, { error: "Method not allowed" });
  if (!isAuthorized(req)) return sendJson(res, 401, { error: "Unauthorized" });
  const age = 30 * 24 * 60 * 60;
  const expires = String(Date.now() + age * 1000);
  const signature = crypto.createHmac("sha256", process.env.ADMIN_TOKEN).update(`portfolio-session:${expires}`).digest("hex");
  res.setHeader("Set-Cookie", `mv_admin=${expires}.${signature}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=${age}`);
  return sendJson(res, 200, { ok: true });
}
