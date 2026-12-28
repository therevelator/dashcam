import CoreLocation
import UIKit

/**
 * Telemetria cu aplicația în fundal. iOS îngheață aplicația la câteva secunde după ce iese de pe ecran,
 * în afară de una care urmărește poziția: cât merge urmărirea de aici, merg și ceasurile din JavaScript,
 * accelerometrul, giroscopul și Bluetooth-ul (OBD). Camera nu: pe iPhone iOS o dă doar aplicației
 * de pe ecran (excepție fac apelurile video), deci filmarea reia la întoarcere.
 *
 * Pornește cu aplicația pe ecran; atunci ajunge permisiunea „Cât timp folosești aplicația”, iar iOS arată
 * semnul albastru de poziție. expo-location nu primește poziții în fundal (permisiunea lui e doar pentru
 * ecran), deci pozițiile din fundal pleacă de aici. Tot se face pe firul principal.
 */
final class BackgroundKeeper: NSObject, CLLocationManagerDelegate {
  static let shared = BackgroundKeeper()

  private(set) var running = false
  /** pe loc de mult: poziție rară și aproximativă, ca bateria să țină; la plecare revine singură */
  private var resting: CLLocation?
  private var saving = false
  var onLocation: (([String: Any]) -> Void)?
  private var manager: CLLocationManager?

  /** fără „location” în Info.plist, allowsBackgroundLocationUpdates închide aplicația */
  private static let declared =
    (Bundle.main.object(forInfoDictionaryKey: "UIBackgroundModes") as? [String])?.contains("location") ?? false

  func start() {
    guard !running, Self.declared else { return }
    let m = manager ?? CLLocationManager()
    manager = m
    guard m.authorizationStatus == .authorizedWhenInUse || m.authorizationStatus == .authorizedAlways else { return }
    m.delegate = self
    m.desiredAccuracy = kCLLocationAccuracyBestForNavigation
    m.distanceFilter = kCLDistanceFilterNone
    m.activityType = .automotiveNavigation
    // altfel iOS oprește singur urmărirea la un popas și aplicația îngheață
    m.pausesLocationUpdatesAutomatically = false
    m.allowsBackgroundLocationUpdates = true
    m.showsBackgroundLocationIndicator = true
    m.startUpdatingLocation()
    running = true
  }

  /** Offroad, pe loc cu aplicația în fundal: oprirea de tot ar pierde drumul de a doua zi. */
  func rest() {
    guard running, !saving, let m = manager else { return }
    saving = true
    resting = m.location
    m.desiredAccuracy = kCLLocationAccuracyHundredMeters
    m.distanceFilter = 50
  }

  private func wake() {
    guard saving, let m = manager else { return }
    saving = false
    resting = nil
    m.desiredAccuracy = kCLLocationAccuracyBestForNavigation
    m.distanceFilter = kCLDistanceFilterNone
  }

  func stop() {
    guard running else { return }
    wake()
    running = false
    manager?.stopUpdatingLocation()
    manager?.allowsBackgroundLocationUpdates = false
  }

  func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
    // pe ecran le dă expo-location
    guard running else { return }
    if saving {
      if UIApplication.shared.applicationState != .background { wake() }
      else if let l = locations.last, l.horizontalAccuracy >= 0 {
        if let from = resting {
          if l.distance(from: from) > max(150, 2 * l.horizontalAccuracy) || l.speed > 2 { wake() }
        } else { resting = l }
      }
      // pozițiile aproximative nu intră în traseu
      return
    }
    guard UIApplication.shared.applicationState == .background else { return }
    for l in locations {
      onLocation?([
        "latitude": l.coordinate.latitude,
        "longitude": l.coordinate.longitude,
        "altitude": l.verticalAccuracy > 0 ? l.altitude as Any : NSNull(),
        "accuracy": l.horizontalAccuracy >= 0 ? l.horizontalAccuracy as Any : NSNull(),
        "speed": l.speed >= 0 ? l.speed as Any : NSNull(),
        "heading": l.course >= 0 ? l.course as Any : NSNull(),
        "timestamp": l.timestamp.timeIntervalSince1970 * 1000,
      ])
    }
  }

  func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
    // fără semnal: urmărirea continuă singură
  }
}
