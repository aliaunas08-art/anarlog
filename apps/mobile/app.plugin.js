const {
  withAppDelegate,
  withGradleProperties,
  withInfoPlist,
} = require("expo/config-plugins");

function withAndroidArchitectures(config) {
  return withGradleProperties(config, (config) => {
    config.modResults = config.modResults.filter(
      (item) =>
        item.type !== "property" || item.key !== "reactNativeArchitectures",
    );
    // The bundled CloudSync library does not support 32-bit x86.
    config.modResults.push({
      type: "property",
      key: "reactNativeArchitectures",
      value: "arm64-v8a,armeabi-v7a,x86_64",
    });
    return config;
  });
}

// iOS 27 refuses to launch apps built with its SDK unless they adopt the
// UIScene life cycle, and the Expo 57 template still starts React Native from
// the app delegate. Start it from a scene delegate instead.
const APP_DELEGATE_WINDOW_START = `#if os(iOS) || os(tvOS)
    window = UIWindow(frame: UIScreen.main.bounds)
    factory.startReactNative(
      withModuleName: "main",
      in: window,
      launchOptions: launchOptions)
#endif
`;

const SCENE_DELEGATE = `
class SceneDelegate: UIResponder, UIWindowSceneDelegate {
  var window: UIWindow?

  func scene(
    _ scene: UIScene,
    willConnectTo session: UISceneSession,
    options connectionOptions: UIScene.ConnectionOptions
  ) {
    guard
      let windowScene = scene as? UIWindowScene,
      let appDelegate = UIApplication.shared.delegate as? AppDelegate,
      let factory = appDelegate.reactNativeFactory
    else { return }
    let window = UIWindow(windowScene: windowScene)
    self.window = window
    appDelegate.window = window
    factory.startReactNative(withModuleName: "main", in: window, launchOptions: nil)
    self.scene(scene, openURLContexts: connectionOptions.urlContexts)
    if let activity = connectionOptions.userActivities.first {
      self.scene(scene, continue: activity)
    }
  }

  func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
    for context in URLContexts {
      RCTLinkingManager.application(UIApplication.shared, open: context.url, options: [:])
    }
  }

  func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
    RCTLinkingManager.application(
      UIApplication.shared, continue: userActivity, restorationHandler: { _ in })
  }
}
`;

function addSceneDelegate(contents) {
  if (contents.includes("class SceneDelegate")) return contents;
  if (!contents.includes(APP_DELEGATE_WINDOW_START)) {
    throw new Error(
      "AppDelegate.swift no longer matches the Expo 57 template; update the scene life cycle plugin.",
    );
  }
  return contents.replace(APP_DELEGATE_WINDOW_START, "") + SCENE_DELEGATE;
}

function withIosSceneLifecycle(config) {
  config = withInfoPlist(config, (config) => {
    config.modResults.UIApplicationSceneManifest = {
      UIApplicationSupportsMultipleScenes: false,
      UISceneConfigurations: {
        UIWindowSceneSessionRoleApplication: [
          {
            UISceneConfigurationName: "Default Configuration",
            UISceneDelegateClassName: "$(PRODUCT_MODULE_NAME).SceneDelegate",
          },
        ],
      },
    };
    return config;
  });
  return withAppDelegate(config, (config) => {
    if (config.modResults.language !== "swift") {
      throw new Error("The scene life cycle plugin expects a Swift AppDelegate.");
    }
    config.modResults.contents = addSceneDelegate(config.modResults.contents);
    return config;
  });
}

module.exports = function withTimbreNativeConfig(config) {
  return withIosSceneLifecycle(withAndroidArchitectures(config));
};
module.exports.addSceneDelegate = addSceneDelegate;
