require 'json'

package = JSON.parse(File.read(File.join(__dir__, '..', 'package.json')))

# motorul are zeci de MB, deci nu stă în depozit: se descarcă la `pod install`, cu suma verificată
system('sh', File.join(__dir__, 'fetch_valhalla.sh')) || raise('Valhalla nu s-a descărcat')

Pod::Spec.new do |s|
  s.name           = 'OfflineNav'
  s.version        = package['version']
  s.summary        = 'Rute fără internet pentru IronGate Drive'
  s.description    = 'Modul local al aplicației IronGate Drive'
  s.license        = { :type => 'Proprietary', :text => 'Copyright © 2026 IronGate Software LTD. All rights reserved.' }
  s.author         = 'IronGate Software LTD'
  s.homepage       = 'https://github.com/therevelator/dashcam'
  s.platforms      = { :ios => '16.4' }
  s.swift_version  = '5.9'
  s.source         = { git: 'https://github.com/therevelator/dashcam.git' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  s.source_files = '*.{h,mm,swift}'
  s.vendored_frameworks = 'vendor/valhalla-wrapper.xcframework'
  # fusurile orare fără de care motorul nu răspunde pe iPhone (NavFiles.installZones)
  s.resource_bundles = { 'OfflineNavZones' => ['vendor/tzdata/*'] }
  s.libraries = 'z', 'c++'
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'CLANG_CXX_LANGUAGE_STANDARD' => 'c++20',
    'SWIFT_COMPILATION_MODE' => 'wholemodule'
  }
end
