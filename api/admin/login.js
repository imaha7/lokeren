const admin = require("../admin");

module.exports = (req, res) => {
  req.query = { ...(req.query || {}), action: "login" };
  return admin(req, res);
};
