export default function handler(req, res) {
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("Content-Type", "application/javascript; charset=utf-8");
  return res.status(200).send(`window.portfolioShowsPerchee = ${req.headers["x-vercel-ip-country"] === "CH"};`);
}
