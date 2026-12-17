// Il codice comune (comandi vocali, regole, citazioni) sta in ../src/shared ed è lo stesso del programma per computer.
const { getDefaultConfig } = require('expo/metro-config');
const path = require('path');

const config = getDefaultConfig(__dirname);
config.watchFolders = [path.resolve(__dirname, '../src/shared')];
config.resolver.sourceExts = [...config.resolver.sourceExts, 'mjs'];
config.resolver.nodeModulesPaths = [path.resolve(__dirname, 'node_modules')];
module.exports = config;
