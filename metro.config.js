// Polyfill Array.prototype.toReversed for Node 18 compatibility.
// metro-config uses toReversed() which was added in Node 20.
// This polyfill must be at the top of this file, before any require().
if (!Array.prototype.toReversed) {
  Array.prototype.toReversed = function () {
    return [...this].reverse();
  };
}

const path = require('path');
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

const expoUIShimPath = path.resolve(__dirname, 'shims/expo-ui-jetpack-compose.js');
const expoUIModifiersShimPath = path.resolve(__dirname, 'shims/expo-ui-jetpack-compose-modifiers.js');
const defaultResolveRequest = config.resolver.resolveRequest;

config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (platform === 'android') {
    const origin = (context.originModulePath || '').toLowerCase();
    if (moduleName === '@expo/ui/jetpack-compose' && origin !== expoUIShimPath.toLowerCase()) {
      return { filePath: expoUIShimPath, type: 'sourceFile' };
    }
    if (moduleName === '@expo/ui/jetpack-compose/modifiers' && origin !== expoUIModifiersShimPath.toLowerCase()) {
      return { filePath: expoUIModifiersShimPath, type: 'sourceFile' };
    }
  }
  if (defaultResolveRequest) {
    return defaultResolveRequest(context, moduleName, platform);
  }
  return context.resolveRequest(context, moduleName, platform);
};

module.exports = config;
