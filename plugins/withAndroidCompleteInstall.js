const { withAppBuildGradle, withGradleProperties } = require('@expo/config-plugins');

/**
 * Fixes Android launch crashes caused by Play App Bundle ABI splits delivering
 * incomplete or mismatched native libraries:
 *   - SoLoaderDSONotFoundError: couldn't find DSO libreactnative.so
 *     (the config.<abi>.apk split holding the libs was never installed)
 *   - UnsatisfiedLinkError: EM_AARCH64 vs EM_X86_64 (wrong ABI extracted)
 *
 * Two changes, both idempotent and surviving `expo prebuild --clean`:
 *
 *  1) android { bundle { abi { enableSplit false } } }
 *     Play no longer splits native libs into a separate APK, so every install's
 *     base contains all built ABIs — nothing can be "missing" on launch.
 *
 *  2) reactNativeArchitectures = armeabi-v7a,arm64-v8a
 *     Drop x86/x86_64 (only emulators + Chromebooks) so the now-unsplit package
 *     stays lean. Real phones are all ARM.
 */

function addAbiNoSplit(gradle) {
  // idempotent: bail if we already injected it
  if (/bundle\s*\{[\s\S]*?abi\s*\{[\s\S]*?enableSplit\s+false/.test(gradle)) return gradle;

  const bundleBlock = `
    // Injected by withAndroidCompleteInstall: ship all native libs in the base
    // APK so a missing ABI split can't crash the app on launch.
    bundle {
        abi {
            enableSplit false
        }
    }
`;
  // Insert immediately after the FIRST "android {" (the app module's block).
  let injected = false;
  const out = gradle.replace(/android\s*\{/, (match) => {
    if (injected) return match;
    injected = true;
    return `${match}\n${bundleBlock}`;
  });
  return out;
}

module.exports = function withAndroidCompleteInstall(config) {
  // 1) build.gradle: disable ABI split in the bundle
  config = withAppBuildGradle(config, (cfg) => {
    if (cfg.modResults.language === 'groovy') {
      cfg.modResults.contents = addAbiNoSplit(cfg.modResults.contents);
    }
    return cfg;
  });

  // 2) gradle.properties: drop x86/x86_64 from the built architectures
  config = withGradleProperties(config, (cfg) => {
    const key = 'reactNativeArchitectures';
    const value = 'armeabi-v7a,arm64-v8a';
    const existing = cfg.modResults.find(
      (item) => item.type === 'property' && item.key === key
    );
    if (existing) {
      existing.value = value;
    } else {
      cfg.modResults.push({ type: 'property', key, value });
    }
    return cfg;
  });

  return config;
};
