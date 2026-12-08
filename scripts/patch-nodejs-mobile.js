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

// ── 5. Patch expo-router useScreens.js (prevent TypeError: Cannot read property 'ErrorBoundary' of undefined) ──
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
        const EmptyComponent = (typeof EmptyRoute_1 !== 'undefined' && EmptyRoute_1.EmptyRoute) || (typeof _EmptyRoute !== 'undefined' && _EmptyRoute.EmptyRoute) || (() => null);
        return { default: EmptyComponent, SuspenseFallback: undefined };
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

// ?? 6. Patch react-native-volume-manager VolumeManager.m (ensure hiddenVolumeView slider in window updates system volume) ??
const volumeManagerMPath = path.join(
  rootDir,
  'node_modules',
  'react-native-volume-manager',
  'ios',
  'VolumeManager.m'
);

if (fs.existsSync(volumeManagerMPath)) {
  let vmContent = fs.readFileSync(volumeManagerMPath, 'utf8');
  const target = 'strongSelf->customVolumeView.volumeSlider.value = val;';
  if (vmContent.includes(target) && !vmContent.includes('hiddenVolumeView subviews')) {
    const replacement = `if (strongSelf->hiddenVolumeView) {
        if (![strongSelf->hiddenVolumeView superview]) {
          UIWindow *window = [strongSelf getAppropriateWindow];
          [window addSubview:strongSelf->hiddenVolumeView];
        }
        for (UIView *view in [strongSelf->hiddenVolumeView subviews]) {
          if ([view isKindOfClass:[UISlider class]]) {
            ((UISlider *)view).value = val;
            break;
          }
        }
      }
      strongSelf->customVolumeView.volumeSlider.value = val;`;
    vmContent = vmContent.replace(target, replacement);
    fs.writeFileSync(volumeManagerMPath, vmContent, 'utf8');
    console.log('? Patched react-native-volume-manager VolumeManager.m');
  }
}
