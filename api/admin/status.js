const admin = require("../admin");

module.exports = (req, res) => {
  req.query = { ...(req.query || {}), action: "status" };
  return admin(req, res);
};
