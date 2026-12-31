const snapshot = require("../jobs.json");

module.exports = (req, res) => {
  res.setHeader("Cache-Control", "public, max-age=60, s-maxage=60, stale-while-revalidate=300");
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.status(200).json(snapshot);
};
