const { withInfoPlist, withDangerousMod, withXcodeProject } = require('@expo/config-plugins');
const fs = require('fs');
const path = require('path');

const SCENE_DELEGATE_SWIFT = `import UIKit

@objc(SceneDelegate)
class SceneDelegate: UIResponder, UIWindowSceneDelegate {
  var window: UIWindow?

  func scene(
    _ scene: UIScene,
    willConnectTo session: UISceneSession,
    options connectionOptions: UIScene.ConnectionOptions
  ) {
    guard let windowScene = scene as? UIWindowScene else { return }

    if let appDelegate = UIApplication.shared.delegate,
       let existingWindow = appDelegate.window ?? nil {
      existingWindow.windowScene = windowScene
      self.window = existingWindow
      existingWindow.makeKeyAndVisible()
    } else {
      let fallbackWindow = UIWindow(windowScene: windowScene)
      self.window = fallbackWindow
      fallbackWindow.makeKeyAndVisible()
    }

    if let urlContext = connectionOptions.urlContexts.first {
      _ = UIApplication.shared.delegate?.application?(
        UIApplication.shared,
        open: urlContext.url,
        options: [:]
      )
    }

    if let userActivity = connectionOptions.userActivities.first {
      _ = UIApplication.shared.delegate?.application?(
        UIApplication.shared,
        continue: userActivity,
        restorationHandler: { _ in }
      )
    }
  }

  func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
    for context in URLContexts {
      _ = UIApplication.shared.delegate?.application?(
        UIApplication.shared,
        open: context.url,
        options: [:]
      )
    }
  }

  func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
    _ = UIApplication.shared.delegate?.application?(
      UIApplication.shared,
      continue: userActivity,
      restorationHandler: { _ in }
    )
  }
}
`;

const withSceneInfoPlist = (config) => {
  return withInfoPlist(config, (mod) => {
    mod.modResults.UIApplicationSceneManifest = {
      UIApplicationSupportsMultipleScenes: false,
      UISceneConfigurations: {
        UIWindowSceneSessionRoleApplication: [
          {
            UISceneConfigurationName: 'Default Configuration',
            UISceneDelegateClassName: '$(PRODUCT_MODULE_NAME).SceneDelegate',
          },
        ],
      },
    };
    return mod;
  });
};

const withSceneDelegateFile = (config) => {
  return withDangerousMod(config, [
    'ios',
    async (mod) => {
      const projectRoot = mod.modRequest.projectRoot;
      const projectName = mod.modRequest.projectName;
      const iosProjectDir = path.join(projectRoot, 'ios', projectName);

      if (!fs.existsSync(iosProjectDir)) {
        fs.mkdirSync(iosProjectDir, { recursive: true });
      }

      const destPath = path.join(iosProjectDir, 'SceneDelegate.swift');
      fs.writeFileSync(destPath, SCENE_DELEGATE_SWIFT, 'utf8');
      console.log(`[withSceneDelegate] Wrote SceneDelegate.swift → ios/${projectName}/SceneDelegate.swift`);
      return mod;
    },
  ]);
};

const withSceneDelegateXcode = (config) => {
  return withXcodeProject(config, (mod) => {
    const project = mod.modResults;
    const projectName = mod.modRequest.projectName;
    const target = project.getFirstTarget();
    const groupKey = project.findPBXGroupKey({ name: projectName });

    if (!target || !groupKey) {
      console.warn('[withSceneDelegate] Could not find Xcode target or group');
      return mod;
    }

    const filePath = `${projectName}/SceneDelegate.swift`;
    const sources = project.pbxSourcesBuildPhaseObj(target.uuid);
    const alreadyAdded =
      sources &&
      Object.values(sources.files || {}).some(
        (f) => typeof f === 'object' && f?.comment?.includes('SceneDelegate.swift')
      );

    if (!alreadyAdded) {
      try {
        project.addSourceFile(filePath, { target: target.uuid }, groupKey);
        console.log('[withSceneDelegate] Added SceneDelegate.swift to Xcode target');
      } catch (e) {
        console.warn('[withSceneDelegate] Could not add SceneDelegate.swift:', e.message);
      }
    }

    return mod;
  });
};

module.exports = (config) => {
  config = withSceneInfoPlist(config);
  config = withSceneDelegateFile(config);
  config = withSceneDelegateXcode(config);
  return config;
};
