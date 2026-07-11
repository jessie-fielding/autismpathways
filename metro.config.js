// Extends the Expo default Metro config to keep the bundler from crawling the
// standalone provider web portal (portal/). The portal has its own node_modules
// (React, Vite, etc.); without this, Metro could hit duplicate-package / haste
// collisions while bundling the React Native app for release.
const { getDefaultConfig } = require('expo/metro-config');
const path = require('path');

const config = getDefaultConfig(__dirname);

const escaped = path.resolve(__dirname, 'portal').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const portalBlock = new RegExp(`${escaped}/.*`);

const existing = config.resolver.blockList;
config.resolver.blockList = Array.isArray(existing)
  ? [...existing, portalBlock]
  : existing
    ? [existing, portalBlock]
    : [portalBlock];

module.exports = config;
