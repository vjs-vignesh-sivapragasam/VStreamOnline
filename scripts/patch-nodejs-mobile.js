const fs = require('fs');
const path = require('path');

const rootDir = path.resolve(__dirname, '..');

// ── 1. Patch iOS scripts: ios-build-native-modules.sh & ios-sign-native-modules.sh ─
const iosScripts = [
  'ios-build-native-modules.sh',
  'ios-sign-native-modules.sh',
];

for (const scriptName of iosScripts) {
  const scriptPath = path.join(
    rootDir,
    'node_modules',
    'nodejs-mobile-react-native',
    'scripts',
    scriptName
  );

  if (fs.existsSync(scriptPath)) {
    let content = fs.readFileSync(scriptPath, 'utf8');
    if (content.includes('"$CURRENT_NODE_VERSION" -ne "$DESIRED_NODE_VERSION"')) {
      content = content.replace(
        '"$CURRENT_NODE_VERSION" -ne "$DESIRED_NODE_VERSION"',
        '"$CURRENT_NODE_VERSION" -lt "$DESIRED_NODE_VERSION"'
      );
      fs.writeFileSync(scriptPath, content, 'utf8');
      console.log(`✅ Patched nodejs-mobile-react-native ${scriptName}`);
    } else {
      console.log(`ℹ️ nodejs-mobile-react-native ${scriptName} already patched or check not found`);
    }
  }
}

// ── 2. Patch Android build.gradle ─────────────────────────────────────────────
const androidGradlePath = path.join(
  rootDir,
  'node_modules',
  'nodejs-mobile-react-native',
  'android',
  'build.gradle'
);

if (fs.existsSync(androidGradlePath)) {
  let content = fs.readFileSync(androidGradlePath, 'utf8');
  let changed = false;

  if (content.includes('!= "${_nodeVersionRequired}"')) {
    content = content.replace(
      '!= "${_nodeVersionRequired}"',
      '< "${_nodeVersionRequired}"'
    );
    changed = true;
  }

  // Ensure ABI filters in nodejs-mobile restrict CMake to supported ABIs only (arm64-v8a, armeabi-v7a)
  // because nodejs-mobile does not provide 32-bit x86 binaries (libnode.so)
  if (!content.includes('abiFilters "arm64-v8a", "armeabi-v7a"')) {
    content = content.replace(
      /(defaultConfig\s*\{[\s\S]*?externalNativeBuild\s*\{\s*cmake\s*\{)/m,
      '$1\n                abiFilters "arm64-v8a", "armeabi-v7a"'
    );
    content = content.replace(
      /abiFilters\s*=\s*project\(":app"\)\.android\.defaultConfig\.ndk\.abiFilters\s*\?:[^\n]+/g,
      'abiFilters "arm64-v8a", "armeabi-v7a"'
    );
    changed = true;
  }


  if (changed) {
    fs.writeFileSync(androidGradlePath, content, 'utf8');
    console.log('✅ Patched nodejs-mobile-react-native android build.gradle');
  }
}

// ── 2b. Patch Android CMakeLists.txt to skip x86 ──────────────────────────────
const cmakeListsPath = path.join(
  rootDir,
  'node_modules',
  'nodejs-mobile-react-native',
  'android',
  'CMakeLists.txt'
);

if (fs.existsSync(cmakeListsPath)) {
  let content = fs.readFileSync(cmakeListsPath, 'utf8');
  if (!content.includes('ANDROID_ABI STREQUAL "x86"')) {
    const skipX86Block = `\nif(ANDROID_ABI STREQUAL "x86")\n    message(STATUS "Skipping x86 for nodejs-mobile-react-native as libnode.so does not support 32-bit x86")\n    return()\nendif()\n`;
    content = content.replace(
      /cmake_minimum_required\([^\)]+\)/i,
      `$&${skipX86Block}`
    );
    fs.writeFileSync(cmakeListsPath, content, 'utf8');
    console.log('✅ Patched nodejs-mobile-react-native CMakeLists.txt to skip unsupported x86 ABI');
  }
}

// ── 2c. Patch RNNodeJsMobileModule.java to prevent unhandled JVM crashes ──────
const rnNodeJsModulePath = path.join(
  rootDir,
  'node_modules',
  'nodejs-mobile-react-native',
  'android',
  'src',
  'main',
  'java',
  'com',
  'janeasystems',
  'rn_nodejs_mobile',
  'RNNodeJsMobileModule.java'
);

if (fs.existsSync(rnNodeJsModulePath)) {
  let content = fs.readFileSync(rnNodeJsModulePath, 'utf8');
  let changed = false;

  // 1. Wrap System.loadLibrary in try/catch to avoid crash on incompatible ABIs or 16KB alignment
  if (content.includes('System.loadLibrary("nodejs-mobile-react-native-native-lib");') &&
      !content.includes('Failed to load nodejs-mobile native libraries')) {
    content = content.replace(
      /static\s*\{\s*System\.loadLibrary\("nodejs-mobile-react-native-native-lib"\);\s*System\.loadLibrary\("node"\);\s*\}/,
      `static {\n    try {\n      System.loadLibrary("nodejs-mobile-react-native-native-lib");\n      System.loadLibrary("node");\n      Log.i(TAG, "Successfully loaded nodejs-mobile native libraries");\n    } catch (Throwable t) {\n      lastNativeError = "loadLibrary: " + t.getMessage();\n      Log.e(TAG, "Failed to load nodejs-mobile native libraries: " + t.getMessage(), t);\n    }\n  }`
    );
    changed = true;
  }

  // 2. Prevent unhandled RuntimeException in background thread for asset copy
  if (content.includes('throw new RuntimeException("Node assets copy failed", e);')) {
    content = content.replace(
      'throw new RuntimeException("Node assets copy failed", e);',
      'Log.e(TAG, "Node assets copy failed safely without crashing JVM: " + e.getMessage(), e);'
    );
    changed = true;
  }

  // 3. Catch errors in startNodeProject background thread
  if (content.includes('waitForInit();\n          startNodeWithArguments(')) {
    content = content.replace(
      'waitForInit();\n          startNodeWithArguments(',
      'try {\n            waitForInit();\n            startNodeWithArguments('
    );
    content = content.replace(
      'redirectOutputToLogcat\n          );\n        }',
      'redirectOutputToLogcat\n            );\n          } catch (Throwable t) {\n            lastNativeError = "startThread: " + t.getMessage();\n            Log.e(TAG, "Failed to start node project thread: " + t.getMessage(), t);\n          }\n        }'
    );
    changed = true;
  }

  // 4. Protect event emission across new arch / bridgeless mode
  if (content.includes('reactContext\n      .getJSModule(RCTNativeAppEventEmitter.class)\n      .emit(eventName, params);')) {
    content = content.replace(
      'reactContext\n      .getJSModule(RCTNativeAppEventEmitter.class)\n      .emit(eventName, params);',
      'try {\n      reactContext.getJSModule(RCTNativeAppEventEmitter.class).emit(eventName, params);\n    } catch (Throwable t) {\n      Log.e(TAG, "Failed to emit event to JS: " + t.getMessage(), t);\n    }'
    );
    changed = true;
  }

  // 5. Expose lastNativeError to JS for on-device diagnostics
  if (!content.includes("private static volatile String lastNativeError")) {
    content = content.replace(
      'private static final String TAG = "NODEJS-RN";',
      'private static final String TAG = "NODEJS-RN";\n  private static volatile String lastNativeError = null;'
    );
    content = content.replace(
      '@Override\n  public String getName() {',
      '@ReactMethod(isBlockingSynchronousMethod = true)\n  public String getNativeError() {\n    return lastNativeError;\n  }\n\n  @Override\n  public String getName() {'
    );
    changed = true;
  }

  if (changed) {
    fs.writeFileSync(rnNodeJsModulePath, content, 'utf8');
    console.log('✅ Patched RNNodeJsMobileModule.java to prevent unhandled JVM crashes');
  }
}

// ── 3. Patch metro-config loadConfig.js (replace .toReversed() with safe fallback) ─
const metroConfigFiles = [
  path.join(rootDir, 'node_modules', '@expo', 'metro', 'node_modules', 'metro-config', 'src', 'loadConfig.js'),
  path.join(rootDir, 'node_modules', 'metro-config', 'src', 'loadConfig.js'),
];

for (const filePath of metroConfigFiles) {
  if (fs.existsSync(filePath)) {
    let content = fs.readFileSync(filePath, 'utf8');
    let modified = false;

    if (content.includes('configs.toReversed()')) {
      content = content.replace(
        /configs\.toReversed\(\)/g,
        '(configs.toReversed ? configs.toReversed() : configs.slice().reverse())'
      );
      modified = true;
    }

    if (content.includes('reversedConfigs.toReversed()')) {
      content = content.replace(
        /reversedConfigs\.toReversed\(\)/g,
        '(reversedConfigs.toReversed ? reversedConfigs.toReversed() : reversedConfigs.slice().reverse())'
      );
      modified = true;
    }

    if (modified) {
      fs.writeFileSync(filePath, content, 'utf8');
      console.log(`✅ Patched metro-config toReversed in ${path.relative(rootDir, filePath)}`);
    }
  }
}

// ── 4. Patch expo-updates createUpdatesResources.js (polyfill toReversed) ──────
const createUpdatesPath = path.join(
  rootDir,
  'node_modules',
  'expo-updates',
  'utils',
  'build',
  'createUpdatesResources.js'
);

if (fs.existsSync(createUpdatesPath)) {
  let content = fs.readFileSync(createUpdatesPath, 'utf8');
  const polyfillCode = `if (!Array.prototype.toReversed) { Array.prototype.toReversed = function() { return this.slice().reverse(); }; }\n`;
  if (!content.includes('Array.prototype.toReversed')) {
    content = polyfillCode + content;
    fs.writeFileSync(createUpdatesPath, content, 'utf8');
    console.log('✅ Injected toReversed polyfill into expo-updates createUpdatesResources.js');
  }
}

// ── 5. Patch @react-native-menu/menu for RN 0.88+ New Architecture & static frameworks ──
const menuViewManagerPath = path.join(
  rootDir,
  'node_modules',
  '@react-native-menu',
  'menu',
  'ios',
  'MenuViewManager.mm'
);

if (fs.existsSync(menuViewManagerPath)) {
  let content = fs.readFileSync(menuViewManagerPath, 'utf8');
  let changed = false;

  if (content.includes('#import "RCTBridge.h"')) {
    content = content.replace(
      '#import "RCTBridge.h"',
      '#if __has_include(<React/RCTBridge.h>)\n#import <React/RCTBridge.h>\n#elif __has_include("RCTBridge.h")\n#import "RCTBridge.h"\n#endif'
    );
    changed = true;
  }

  const oldSwiftImport = '#if __has_include(<react_native_menu/react_native_menu-Swift.h>)\n#import <react_native_menu/react_native_menu-Swift.h>\n#else\n#import <react_native_menu-Swift.h>\n#endif';
  const newSwiftImport = '#if __has_include(<react_native_menu/react_native_menu-Swift.h>)\n#import <react_native_menu/react_native_menu-Swift.h>\n#elif __has_include("react_native_menu-Swift.h")\n#import "react_native_menu-Swift.h"\n#elif __has_include(<react_native_menu-Swift.h>)\n#import <react_native_menu-Swift.h>\n#else\n#import "react_native_menu-Swift.h"\n#endif';

  if (content.includes(oldSwiftImport)) {
    content = content.replace(oldSwiftImport, newSwiftImport);
    changed = true;
  }

  if (changed) {
    fs.writeFileSync(menuViewManagerPath, content, 'utf8');
    console.log('✅ Patched @react-native-menu/menu MenuViewManager.mm for Swift header & RN 0.88+ compatibility');
  }
}

const menuViewPath = path.join(
  rootDir,
  'node_modules',
  '@react-native-menu',
  'menu',
  'ios',
  'NewArch',
  'MenuView.mm'
);

if (fs.existsSync(menuViewPath)) {
  let content = fs.readFileSync(menuViewPath, 'utf8');
  let changed = false;

  const oldSwiftImport = '#if __has_include(<react_native_menu/react_native_menu-Swift.h>)\n#import <react_native_menu/react_native_menu-Swift.h>\n#else\n#import <react_native_menu-Swift.h>\n#endif';
  const newSwiftImport = '#if __has_include(<react_native_menu/react_native_menu-Swift.h>)\n#import <react_native_menu/react_native_menu-Swift.h>\n#elif __has_include("react_native_menu-Swift.h")\n#import "react_native_menu-Swift.h"\n#elif __has_include(<react_native_menu-Swift.h>)\n#import <react_native_menu-Swift.h>\n#else\n#import "react_native_menu-Swift.h"\n#endif';

  if (content.includes(oldSwiftImport)) {
    content = content.replace(oldSwiftImport, newSwiftImport);
    changed = true;
  }

  if (content.includes('#import "RCTFabricComponentsPlugins.h"')) {
    content = content.replace(
      '#import "RCTFabricComponentsPlugins.h"',
      '#if __has_include(<React/RCTFabricComponentsPlugins.h>)\n#import <React/RCTFabricComponentsPlugins.h>\n#elif __has_include("RCTFabricComponentsPlugins.h")\n#import "RCTFabricComponentsPlugins.h"\n#endif'
    );
    changed = true;
  }

  if (changed) {
    fs.writeFileSync(menuViewPath, content, 'utf8');
    console.log('✅ Patched @react-native-menu/menu MenuView.mm for Swift header & Fabric compatibility');
  }
}


// ── 6. Patch @expo/ui & expo-router StackToolbar for missing ExpoUI native module ──
const expoUIModulePath = path.join(rootDir, 'node_modules', '@expo', 'ui', 'src', 'jetpack-compose', 'ExpoUIModule.ts');
if (fs.existsSync(expoUIModulePath)) {
  let content = fs.readFileSync(expoUIModulePath, 'utf8');
  if (content.includes("export const ExpoUIModule = requireNativeModule('ExpoUI');")) {
    content = content.replace(
      "export const ExpoUIModule = requireNativeModule('ExpoUI');",
      `import { requireOptionalNativeModule } from 'expo';\nlet _mod: any = null;\ntry {\n  _mod = typeof requireOptionalNativeModule === 'function' ? requireOptionalNativeModule('ExpoUI') : null;\n} catch (e) {}\nexport const ExpoUIModule = _mod || {};`
    );
    fs.writeFileSync(expoUIModulePath, content, 'utf8');
    console.log('✅ Patched @expo/ui ExpoUIModule.ts for missing native module fallback');
  }
}

const otherExpoUIFiles = [
  path.join(rootDir, 'node_modules', '@expo', 'ui', 'src', 'State', 'useNativeState.ts'),
  path.join(rootDir, 'node_modules', '@expo', 'ui', 'src', 'State', 'useWorkletProp.ts'),
  path.join(rootDir, 'node_modules', '@expo', 'ui', 'src', 'swift-ui', 'withAnimation.ts'),
  path.join(rootDir, 'node_modules', '@expo', 'ui', 'src', 'swift-ui', 'modifiers', 'index.ts'),
];

for (const f of otherExpoUIFiles) {
  if (fs.existsSync(f)) {
    let content = fs.readFileSync(f, 'utf8');
    if (content.includes("requireNativeModule('ExpoUI')")) {
      content = content.replace(
        "const ExpoUI = requireNativeModule('ExpoUI');",
        `import { requireOptionalNativeModule } from 'expo';\nlet ExpoUI: any = null;\ntry {\n  ExpoUI = typeof requireOptionalNativeModule === 'function' ? requireOptionalNativeModule('ExpoUI') : null;\n} catch (e) {}\nif (!ExpoUI) ExpoUI = {};`
      );
      content = content.replace(
        "const ExpoUI = requireNativeModule('ExpoUI')",
        `import { requireOptionalNativeModule } from 'expo';\nlet ExpoUI: any = null;\ntry {\n  ExpoUI = typeof requireOptionalNativeModule === 'function' ? requireOptionalNativeModule('ExpoUI') : null;\n} catch (e) {}\nif (!ExpoUI) ExpoUI = {};`
      );
      fs.writeFileSync(f, content, 'utf8');
      console.log(`✅ Patched @expo/ui ${path.basename(f)} for missing native module fallback`);
    }
  }
}

const stackJsPath = path.join(rootDir, 'node_modules', 'expo-router', 'build', 'layouts', 'Stack.js');
if (fs.existsSync(stackJsPath)) {
  let content = fs.readFileSync(stackJsPath, 'utf8');
  if (content.includes('const StackToolbar_1 = require("./stack-utils/toolbar/StackToolbar");') &&
      !content.includes('try {')) {
    content = content.replace(
      'const StackToolbar_1 = require("./stack-utils/toolbar/StackToolbar");\nStackClient_1.default.Screen = stack_utils_1.StackScreen;\nStackClient_1.default.Header = stack_utils_1.StackHeader;\nStackClient_1.default.Title = stack_utils_1.StackTitle;\nStackClient_1.default.Toolbar = StackToolbar_1.StackToolbar;',
      `let StackToolbar_1;\ntry {\n  StackToolbar_1 = require("./stack-utils/toolbar/StackToolbar");\n} catch (e) {\n  StackToolbar_1 = { StackToolbar: () => null };\n}\nStackClient_1.default.Screen = stack_utils_1.StackScreen;\nStackClient_1.default.Header = stack_utils_1.StackHeader;\nStackClient_1.default.Title = stack_utils_1.StackTitle;\nStackClient_1.default.Toolbar = StackToolbar_1.StackToolbar || (() => null);`
    );
    fs.writeFileSync(stackJsPath, content, 'utf8');
    console.log('✅ Patched expo-router Stack.js toolbar error boundary');
  }
}

const stackUtilsIndexPath = path.join(rootDir, 'node_modules', 'expo-router', 'build', 'layouts', 'stack-utils', 'index.js');
if (fs.existsSync(stackUtilsIndexPath)) {
  let content = fs.readFileSync(stackUtilsIndexPath, 'utf8');
  if (content.includes('__exportStar(require("./toolbar"), exports);') && !content.includes('try { __exportStar(require("./toolbar")')) {
    content = content.replace(
      '__exportStar(require("./toolbar"), exports);',
      'try { __exportStar(require("./toolbar"), exports); } catch (e) {}'
    );
    fs.writeFileSync(stackUtilsIndexPath, content, 'utf8');
    console.log('✅ Patched expo-router stack-utils/index.js toolbar error boundary');
  }
}

const routerToolbarNativePath = path.join(rootDir, 'node_modules', 'expo-router', 'build', 'toolbar', 'native.android.js');
if (fs.existsSync(routerToolbarNativePath)) {
  let content = fs.readFileSync(routerToolbarNativePath, 'utf8');
  if (content.includes('const jetpack_compose_1 = require("@expo/ui/jetpack-compose");') && !content.includes('try {')) {
    content = content.replace(
      'const jetpack_compose_1 = require("@expo/ui/jetpack-compose");',
      'let jetpack_compose_1; try { jetpack_compose_1 = require("@expo/ui/jetpack-compose"); } catch (e) { jetpack_compose_1 = {}; }'
    );
    fs.writeFileSync(routerToolbarNativePath, content, 'utf8');
    console.log('✅ Patched expo-router toolbar native.android.js for missing ExpoUI');
  }
}

// ── 7. Patch expo-router useScreens.js (prevent TypeError: Cannot read property 'ErrorBoundary' of undefined) ──
const expoRouterUseScreensPath = path.join(
  rootDir,
  'node_modules',
  'expo-router',
  'build',
  'useScreens.js'
);

if (fs.existsSync(expoRouterUseScreensPath)) {
  let content = fs.readFileSync(expoRouterUseScreensPath, 'utf8');
  const target = `function fromImport(value, { ErrorBoundary, SuspenseFallback, unstable_settings, ...component }) {`;
  const replacement = `function fromImport(value, rawImport) {
    if (!rawImport) {
        if (__DEV__) {
            console.error(\`[expo-router] Failed to load route module for "\${value?.contextKey}" (route: "\${value?.route}"). Module is undefined.\`);
        }
        return { default: EmptyRoute_1.EmptyRoute, SuspenseFallback: undefined };
    }
    const { ErrorBoundary, SuspenseFallback, unstable_settings, ...component } = rawImport;`;

  if (content.includes(target)) {
    content = content.replace(target, replacement);
    fs.writeFileSync(expoRouterUseScreensPath, content, 'utf8');
    console.log('✅ Patched expo-router useScreens.js to guard against undefined route imports');
  } else if (content.includes('function fromImport(value, rawImport)')) {
    console.log('ℹ️ expo-router useScreens.js already patched');
  }
}

// ── 8. Patch react-native-video ExoPlayerView.kt (ensure SurfaceView z-order above window backgrounds) ──
const exoPlayerViewKtPath = path.join(
  rootDir,
  'node_modules',
  'react-native-video',
  'android',
  'src',
  'main',
  'java',
  'com',
  'brentvatne',
  'exoplayer',
  'ExoPlayerView.kt'
);

if (fs.existsSync(exoPlayerViewKtPath)) {
  let content = fs.readFileSync(exoPlayerViewKtPath, 'utf8');
  let changed = false;

  if (!content.includes('(playerView.videoSurfaceView as? android.view.SurfaceView)?.setZOrderMediaOverlay(true)')) {
    content = content.replace(
      'addView(playerView, playerViewLayoutParams)',
      'addView(playerView, playerViewLayoutParams)\n        post {\n            (playerView.videoSurfaceView as? android.view.SurfaceView)?.setZOrderMediaOverlay(true)\n        }'
    );
    changed = true;
  }

  // Also patch setPlayer to reinforce SurfaceView media overlay
  if (content.includes('playerView.resizeMode = resizeMode\n            }') && !content.includes('// setPlayer z-order')) {
    content = content.replace(
      'playerView.resizeMode = resizeMode\n            }',
      'playerView.resizeMode = resizeMode\n            }\n            // setPlayer z-order\n            post {\n                (playerView.videoSurfaceView as? android.view.SurfaceView)?.setZOrderMediaOverlay(true)\n            }'
    );
    changed = true;
  }

  // Also patch onEvents for video size changes
  if (content.includes('requestLayout()\n            }') && !content.includes('// size changed z-order')) {
    content = content.replace(
      'requestLayout()\n            }',
      'requestLayout()\n                // size changed z-order\n                post {\n                    (playerView.videoSurfaceView as? android.view.SurfaceView)?.setZOrderMediaOverlay(true)\n                }\n            }'
    );
    changed = true;
  }

  if (changed) {
    fs.writeFileSync(exoPlayerViewKtPath, content, 'utf8');
    console.log('✅ Patched react-native-video ExoPlayerView.kt for SurfaceView z-order');
  } else {
    console.log('ℹ️ react-native-video ExoPlayerView.kt already patched');
  }
}


// ── 9. Patch expo-keep-awake to prevent "The current activity is no longer available" crash ──
const keepAwakeBuildPath = path.join(rootDir, 'node_modules', 'expo-keep-awake', 'build', 'index.js');
if (fs.existsSync(keepAwakeBuildPath)) {
  let content = fs.readFileSync(keepAwakeBuildPath, 'utf8');
  let changed = false;

  if (content.includes('await ExpoKeepAwake.deactivate?.(tag);') && !content.includes('// Patched: safe deactivate')) {
    content = content.replace(
      'await ExpoKeepAwake.deactivate?.(tag);',
      '// Patched: safe deactivate\n    try { await ExpoKeepAwake.deactivate?.(tag); } catch (_err) {}'
    );
    changed = true;
  }

  if (content.includes('deactivateKeepAwake(tagOrDefault);')) {
    content = content.replace(
      'deactivateKeepAwake(tagOrDefault);',
      'deactivateKeepAwake(tagOrDefault).catch(() => {});'
    );
    changed = true;
  }

  if (changed) {
    fs.writeFileSync(keepAwakeBuildPath, content, 'utf8');
    console.log('✅ Patched expo-keep-awake build/index.js for safe unmount/deactivation');
  } else {
    console.log('ℹ️ expo-keep-awake build/index.js already patched');
  }
}

const keepAwakeSrcPath = path.join(rootDir, 'node_modules', 'expo-keep-awake', 'src', 'index.ts');
if (fs.existsSync(keepAwakeSrcPath)) {
  let content = fs.readFileSync(keepAwakeSrcPath, 'utf8');
  let changed = false;

  if (content.includes('await ExpoKeepAwake.deactivate?.(tag);') && !content.includes('// Patched: safe deactivate')) {
    content = content.replace(
      'await ExpoKeepAwake.deactivate?.(tag);',
      '// Patched: safe deactivate\n  try { await ExpoKeepAwake.deactivate?.(tag); } catch (_err) {}'
    );
    changed = true;
  }

  if (content.includes('deactivateKeepAwake(tagOrDefault);')) {
    content = content.replace(
      'deactivateKeepAwake(tagOrDefault);',
      'deactivateKeepAwake(tagOrDefault).catch(() => {});'
    );
    changed = true;
  }

  if (changed) {
    fs.writeFileSync(keepAwakeSrcPath, content, 'utf8');
    console.log('✅ Patched expo-keep-awake src/index.ts for safe unmount/deactivation');
  }
}

const keepAwakeManagerKtPath = path.join(
  rootDir,
  'node_modules',
  'expo-keep-awake',
  'android',
  'src',
  'main',
  'java',
  'expo',
  'modules',
  'keepawake',
  'ExpoKeepAwakeManager.kt'
);
if (fs.existsSync(keepAwakeManagerKtPath)) {
  let content = fs.readFileSync(keepAwakeManagerKtPath, 'utf8');
  let changed = false;

  if (content.includes('fun activate(tag: String) {\n    val activity = currentActivity')) {
    content = content.replace(
      'fun activate(tag: String) {\n    val activity = currentActivity',
      'fun activate(tag: String) {\n    val activity = try { currentActivity } catch (t: Throwable) { null } ?: run { tags.add(tag); return }'
    );
    changed = true;
  } else if (content.includes('fun activate(tag: String) {\r\n    val activity = currentActivity')) {
    content = content.replace(
      'fun activate(tag: String) {\r\n    val activity = currentActivity',
      'fun activate(tag: String) {\r\n    val activity = try { currentActivity } catch (t: Throwable) { null } ?: run { tags.add(tag); return }'
    );
    changed = true;
  }

  if (content.includes('fun deactivate(tag: String) {\n    val activity = currentActivity')) {
    content = content.replace(
      'fun deactivate(tag: String) {\n    val activity = currentActivity',
      'fun deactivate(tag: String) {\n    val activity = try { currentActivity } catch (t: Throwable) { null } ?: run { tags.remove(tag); return }'
    );
    changed = true;
  } else if (content.includes('fun deactivate(tag: String) {\r\n    val activity = currentActivity')) {
    content = content.replace(
      'fun deactivate(tag: String) {\r\n    val activity = currentActivity',
      'fun deactivate(tag: String) {\r\n    val activity = try { currentActivity } catch (t: Throwable) { null } ?: run { tags.remove(tag); return }'
    );
    changed = true;
  }

  if (changed) {
    fs.writeFileSync(keepAwakeManagerKtPath, content, 'utf8');
    console.log('✅ Patched expo-keep-awake ExpoKeepAwakeManager.kt for safe activity lifecycle');
  }
}
