import { perchee } from "../templates/portfolio-pages.mjs";

export default function handler(req, res) {
  const country = req.headers["x-vercel-ip-country"];
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("X-Robots-Tag", "noindex, nofollow");
  if (country !== "FR") return res.status(404).send("Page introuvable");
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  return res.status(200).send(perchee);
}
