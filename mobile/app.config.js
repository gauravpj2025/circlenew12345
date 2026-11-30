module.exports = ({ config }) => {
  const mapsApiKey = process.env.GOOGLE_MAPS_API_KEY;
  return {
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
};
