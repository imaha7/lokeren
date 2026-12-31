const admin = require("../admin");

module.exports = (req, res) => {
  req.query = { ...(req.query || {}), action: "sync" };
  return admin(req, res);
};
