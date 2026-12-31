const admin = require("../../lib/admin-handler");

module.exports = async (req, res) => {
  req.query = { ...(req.query || {}), action: "sync" };
  return admin(req, res);
};
