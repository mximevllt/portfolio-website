import { pralong } from "../templates/portfolio-pages.mjs";

export default function handler(req, res) {
  const country = req.headers["x-vercel-ip-country"];
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  return res.status(200).send(country === "CH" ? pralong : pralong.replace(/<article class="pralong-piece pralong-piece--tables"[\s\S]*?<\/article>/, ""));
}
