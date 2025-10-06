const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

// Add 'bin' to asset extensions if needed
config.resolver.assetExts.push('bin');

module.exports = config;
