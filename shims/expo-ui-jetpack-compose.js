let hasExpoUI = false;
try {
  const core = require('expo-modules-core');
  if (typeof core.requireOptionalNativeModule === 'function') {
    hasExpoUI = Boolean(core.requireOptionalNativeModule('ExpoUI'));
  } else {
    hasExpoUI = Boolean(globalThis?.expo?.modules?.ExpoUI);
  }
} catch {
  hasExpoUI = false;
}

if (hasExpoUI) {
  module.exports = require('@expo/ui/jetpack-compose');
} else {
  const Noop = () => null;
  module.exports = new Proxy(
    {},
    {
      get(_target, prop) {
        if (prop === '__esModule') return true;
        if (prop === 'default') return Noop;
        return Noop;
      },
    }
  );
}
