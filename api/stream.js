const { handleStreamProxy } = require('../lib/web-proxy');

module.exports = (req, res) => handleStreamProxy(req, res);
