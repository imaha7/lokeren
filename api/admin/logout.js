const admin = require("../admin");

module.exports = (req, res) => {
  req.query = { ...(req.query || {}), action: "logout" };
  return admin(req, res);
};
