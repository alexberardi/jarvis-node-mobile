// Expo's defaults, plus one fix: Metro resolves tslib through its "import" export
// (modules/index.js), whose default import is undefined under Hermes, so ECharts (zrender)
// crashes with "Cannot read property '__extends' of undefined". Use the plain ES module.
const path = require('path');
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
const tslib = path.join(path.dirname(require.resolve('tslib')), 'tslib.es6.js');
config.resolver.resolveRequest = (context, name, platform) =>
  name === 'tslib' ? { type: 'sourceFile', filePath: tslib } : context.resolveRequest(context, name, platform);

module.exports = config;
