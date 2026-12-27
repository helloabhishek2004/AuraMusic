const { Platform } = require("react-native");
const Constants = require("expo-constants").default;
const { registerRootComponent } = require("expo");
const { ExpoRoot } = require("expo-router");

console.log("[AuraMusic] Startup environment", {
  expoSdkVersion:
    Constants.expoConfig?.sdkVersion || Constants.manifest?.sdkVersion,
  platform: Platform.OS,
});

export function App() {
  const ctx = require.context("./app");
  return <ExpoRoot context={ctx} />;
}

registerRootComponent(App);
