const { getDefaultConfig } = require('expo/metro-config')

const config = getDefaultConfig(__dirname)
// fonturile hărții offline
config.resolver.assetExts.push('pbf')

module.exports = config
