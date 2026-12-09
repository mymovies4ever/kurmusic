const { handleSaavnProxy } = require('../lib/web-proxy');

module.exports = (req, res) => handleSaavnProxy(req, res);
