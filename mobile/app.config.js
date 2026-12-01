const { withGradleProperties } = require("expo/config-plugins");

module.exports = ({ config }) => {
  const mapsApiKey =
    process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY || process.env.GOOGLE_MAPS_API_KEY;
  const resolvedConfig = {
    ...config,
    plugins: [...(config.plugins || []), "expo-font"],
    ...(mapsApiKey
      ? {
          android: {
            ...config.android,
            config: {
              ...config.android?.config,
              googleMaps: { apiKey: mapsApiKey },
            },
          },
        }
      : {}),
  };

  // R8 strips constructors WorkManager and Room create reflectively in this SDK dependency set.
  return withGradleProperties(resolvedConfig, (gradleConfig) => {
    const minifyProperty = gradleConfig.modResults.find(
      (property) =>
        property.type === "property" &&
        property.key === "android.enableMinifyInReleaseBuilds",
    );
    if (minifyProperty) {
      minifyProperty.value = "false";
    } else {
      gradleConfig.modResults.push({
        type: "property",
        key: "android.enableMinifyInReleaseBuilds",
        value: "false",
      });
    }
    return gradleConfig;
  });
};
