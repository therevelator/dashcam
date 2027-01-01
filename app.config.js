// app.json + ce diferă de la un build la altul.
// - versionCode = numărul build-ului din GitHub: Google Play cere unul mai mare la fiecare versiune urcată. Local rămâne 1.
// - EXPO_PUBLIC_PLAY=1 = versiunea pentru Google Play, cu alt id: stă pe telefon lângă APK-ul din GitHub, fără să-i
//   atingă clipurile. Id-ul APK-ului nu se schimbă, altfel actualizările lui n-ar mai merge.
module.exports = ({ config }) => {
  const build = Number(process.env.EXPO_PUBLIC_BUILD) || 1
  const play = process.env.EXPO_PUBLIC_PLAY === '1'
  return {
    ...config,
    ios: { ...config.ios, buildNumber: String(build) },
    android: { ...config.android, package: play ? 'ie.irongate.drive' : config.android.package, versionCode: build },
  }
}
