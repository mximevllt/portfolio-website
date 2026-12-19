import { perchee } from "../templates/portfolio-pages.mjs";

export default function handler(req, res) {
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  return res.status(200).send(perchee);
}
