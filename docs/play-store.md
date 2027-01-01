# Google Play 🚧

IronGate Drive (DashCam) in the store: what is done, what the owner does, and the texts to paste in Play Console. Requirements checked on 2026-12-31; Google changes them, so read the linked page before you answer a form. IronGate Overland has its own page, in `therevelator/offroad`.

## State

| | |
|---|---|
| App id | `ie.irongate.drive` for the Play version only, permanent after the first upload. The APK on GitHub stays `com.dashcam.app` |
| Format | AAB, from the `play` job of `build.yml`, artifact `IronGateDrive-play`. Not in the public release |
| Version code | the number of the CI run (`app.config.js`), so every run can be uploaded once. A re-run of the same run keeps the number and Play refuses it |
| Target | API 36, [required since 2026-08-31](https://support.google.com/googleplay/android-developer/answer/11926878) |
| Processors | arm64 only, like the APK. Phones with a 32-bit system do not see the app |
| Checks | `tools/play/check_aab.sh` stops the build if a removed permission comes back, the id or the version code is wrong, the target drops or a library is not aligned to 16 KB |
| Graphics | icon 512, banner 1024×500, eight phone screenshots, in Romanian and English: project files, `dashcam/play/`, with the script that makes them. Drawn from the real screens, with invented data and a drawn road |

**The Play version sits next to the GitHub APK** on the same phone, as a second app with the same name, because the id is different. Clips, trips and settings do not move from one to the other. Do not let both film at the same time: they compete for the camera.

What differs in the Play version (`EXPO_PUBLIC_PLAY=1`, read in `app.config.js`): only the id. Everything else is the same code.

## What only the owner can do

The Play Console account is ready: an organization account with another app released from it.

1. **Upload key**, once, on your computer. The same key can serve Overland too. Keep the file and the password somewhere safe outside GitHub:
   ```bash
   keytool -genkeypair -v -keystore upload.jks -alias upload -keyalg RSA -keysize 4096 -validity 10000
   base64 -i upload.jks | pbcopy     # Mac: the value of the first secret
   ```
   In GitHub, *Settings → Secrets and variables → Actions* of each repository, add `PLAY_UPLOAD_KEYSTORE_BASE64`, `PLAY_UPLOAD_KEYSTORE_PASSWORD` and `PLAY_UPLOAD_KEY_ALIAS` (`upload`). The next run gives a signed `IronGateDrive-play.aab`. Without them the file is called `…-NESEMNAT.aab` and Play refuses it. Google keeps the real app key (Play App Signing); a lost upload key can be reset.
2. **Upload the four videos** to YouTube as *Unlisted* and paste each link in its form, see below. They are made.
3. **Create the app** in Play Console, fill the forms with the answers below, upload to *Internal testing* first and try that version on a phone.
4. **Privacy policy**: `irongate.ie/dashcam/privacy-policy` is published and covers Google ML Kit and the gallery. Nothing to do, only paste the address.

## Risks at review

- **Watching is only for the parked car.** The old *Monitoring* mode was removed from the app on 2027-01-01, in both versions: it sent the position, speed and driving alerts of someone else who drove the car. Google allows that [only in apps made exclusively for parents or for companies](https://support.google.com/googleplay/android-developer/answer/9888380), and forbids following another adult even with their consent. Do not describe the app as a way to follow a driver, in the store or on the site page the store links to.
- **Live stays**: the owner shares their own car. It is off until turned on, has a permanent notification, and the camera screen shows how many are watching. If the reviewer still calls it monitoring, the answer is that the person holding the phone starts it, sees it and stops it.
- **Display over other apps** (`SYSTEM_ALERT_WINDOW`) and **start with the phone**: only for *Opens by itself on the charger*, off on an everyday phone. There is no form for it, and the user turns it on in the phone's settings. If it is refused, take them and `AutoOpen.kt` out, as Overland did.
- **Auto-resume** uses location for up to 30 minutes after the user stops recording, and is on from the start. Google wants location in a service to [end with the task the user started](https://support.google.com/googleplay/android-developer/answer/16558241). The notification shows it and it is declared above; if it is refused, turn it off by default in the Play version.
- **Speed limits and signs** can be wrong; the store text says so.

- **Model licences are settled:** both detectors, signs and plates, are YOLOX (Apache 2.0) since build 176, and the app no longer downloads the older AGPL ones. See [build.md](build.md#model-licences).

## Permissions

| Permission | Why |
|---|---|
| Camera, microphone, location | the recording, the trip, speed and limits. Location only *while in use* |
| `FOREGROUND_SERVICE_*`, `POST_NOTIFICATIONS`, `WAKE_LOCK` | recording, Parking and Live with the screen off or another app open |
| Bluetooth | the OBD-II adapter |
| Storage | copying saved clips to the gallery, asked only up to Android 10 |
| `SYSTEM_ALERT_WINDOW`, `RECEIVE_BOOT_COMPLETED` | *Opens by itself on the charger* |

**No background location form.** The app does not ask for `ACCESS_BACKGROUND_LOCATION`: location with the screen off comes from the foreground service, started with the app on the screen. For an app with our target the [location form and its video](https://support.google.com/googleplay/android-developer/answer/9799150) appear only if that permission is in the manifest, so do not add it. The reviewer still checks that the location service does what the declaration says.

Removed on purpose (`blockedPermissions` in `app.json`, both versions): `READ_MEDIA_IMAGES` / `READ_MEDIA_VIDEO` ([only when the system picker is not enough](https://support.google.com/googleplay/android-developer/answer/14115180); saving to the gallery needs none from Android 11 on), `REQUEST_IGNORE_BATTERY_OPTIMIZATIONS` ([restricted by Play](https://developer.android.com/training/monitoring-device-state/doze-standby); *System status* opens the phone's list instead), and `WRITE_SETTINGS`, `ACTIVITY_RECOGNITION`, `READ_PHONE_STATE`, which came with libraries and were used by nothing.

## Foreground service declarations

*App content → Foreground service permissions.* [Each type needs](https://support.google.com/googleplay/android-developer/answer/13392821) a description, what happens if it is interrupted, and a link to a video (YouTube, unlisted) that shows the user starting it. The four are in the project files, `dashcam/play/video/`, about a minute each: the real app in English on the Android 14 emulator, with a drawn road in front of the camera and the GPS moving. To make them again after the screens change, run the *Emulator Android* workflow by hand with `play` as suite (`play_videos` in `tools/e2e/run.py`, `tools/play/road.py`) and cut the pauses. If a reviewer wants a real phone, record the same steps with the phone's own screen recorder.

| Type | Use case | Description to paste | If interrupted | Video |
|---|---|---|---|---|
| Camera | Other: dash cam recording | The user starts recording the road, as with a dash cam. Recording continues when they open another app, for example a phone call or music, or when the screen turns off. In Parking mode, which the user turns on, the camera stays ready to record an impact. A notification with a Stop button is shown the whole time. | The video of the drive stops and an accident is not recorded. | `1-camera.mp4`: press *Record*, show the red mark, open another app, pull down the notification, return, open the clip |
| Microphone | Background audio access: voice recording | If the user turned sound on, the video of the drive is recorded with sound, also with another app open. It is off until the user turns it on. | The clip has no sound. | `2-microphone.mp4`: turn on the microphone button, press *Record*, open another app, return, play the clip |
| Location | Background location updates: navigation or ride tracking | While a drive is recorded or a route is followed, location gives the speed, the speed limit, the directions and the route of the trip, also with the screen off. After the user stops recording, it runs for at most 30 minutes to resume when the car leaves; this can be turned off. A notification is shown the whole time. | The trip has gaps, the speed is missing from the video and the directions stop. | `3-location.mp4`: press *Record*, show the speed, press Home, pull down the notification, return, stop, open the trip with its route |
| Data sync | Network transfer: upload | The user turns on Live to let someone they choose watch their car in a browser. The service keeps the connection open and sends position, speed and pictures while Live is on. | The viewer loses the connection to the car. | `4-live.mp4`: *Settings → Live*, turn it on, choose who can watch, open the link on another device, show the notification, turn it off |

## Data safety form

*Collected* means [sent off the phone](https://support.google.com/googleplay/android-developer/answer/10787469), also when it goes to someone else than us. The careful answers:

| Question | Answer |
|---|---|
| Collects or shares user data | Yes |
| All data encrypted in transit | **No**: the Live page on the same Wi-Fi is plain HTTP. Everything else is encrypted |
| Can users ask for deletion | Yes, by e-mail to contact@irongate.ie (only e-mails and logs they sent us) |

| Data | Collected | Shared | Optional | Purpose | Why |
|---|---|---|---|---|---|
| Precise and approximate location | Yes | Yes | No | App functionality | coordinates go to the phone's address service, map tiles show the area; Telegram and Live if set up |
| Photos, videos | Yes | No (sent by the user's own action) | Yes | App functionality | Telegram, Live |
| Voice or sound recordings | Yes | No (as above) | Yes | App functionality | sound of a clip sent to Telegram |
| Diagnostics | Yes | No | Yes | Analytics | [Google ML Kit](https://developers.google.com/ml-kit/android-data-disclosure), when plates are hidden; a log the user mails to us |
| Device or other IDs | Yes | No | Yes | Analytics | installation identifier of ML Kit |

Everything else: not collected. No account, no ads, no advertising identifier.

## The other forms

- **App access:** everything works without an account. Say that the OBD-II adapter and the Telegram bot are optional.
- **Ads:** no. **News, health, financial, government:** no.
- **Target audience:** 18 and over.
- **Content rating:** utility; no violence, sex, drugs or gambling. *Shares the user's location with others*: yes, through Live and Telegram, only when the user turns them on.
- **Category:** Auto & Vehicles. **Contact:** contact@irongate.ie, https://irongate.ie/dashcam.
- **Privacy policy:** https://irongate.ie/dashcam/privacy-policy

## Store text

Name (both): `IronGate Drive: dash cam`

### English

Short:
```
Dash cam with speed limits, parking guard, trip reports and themes. No account.
```
Full:
```
IronGate Drive turns the phone in your car into a dash cam. It films the road in a loop, keeps the clip when something happens and shows your speed and the speed limit on the picture.

FILMS BY ITSELF
• Recording starts when you drive off and goes on with another app open.
• On an impact the clip is kept, with the seconds before it. Triple tap keeps one too.
• Quality up to what your phone's camera can do. Old clips are deleted when the space you set is full.
• Rear and front camera together, on phones that can.

SPEED AND SIGNS
• The limit comes from a map on the phone (Romania). A beep tells you when you pass it.
• Traffic signs read by the camera, on the phone, if you turn it on.

PARKING
• With the phone left in the car, on power, it records an impact, a tilt or someone standing by the car.
• Alerts on your own Telegram bot, if you connect one.

TRIPS
• Route, stops, speeds, events and a driver score for every trip. PDF, GPX and CSV.
• Evidence pack for the insurer: clips, route, data and signed fingerprints.

ALSO
• Nine themes for the camera screen, portrait and landscape.
• Offline map and navigation in Romania. Elsewhere the map needs internet.
• Engine values and fault codes from an OBD-II Bluetooth adapter.
• Other cars' plates can be blurred before you share a clip.
• Live page, to see your own car from a browser. Off until you turn it on.
• English and Romanian. No account and no ads. Your videos and trips stay on your phone.

Speed limits, signs and blurring can be wrong or miss something: the signs on the road are the ones that count. Filming the road and publishing clips have different rules in each country. Do not use the phone in your hand while driving.
```

### Română

Short:
```
Cameră auto cu limite de viteză, pază în parcare și rapoarte. Fără cont.
```
Full:
```
IronGate Drive face din telefonul tău o cameră de bord. Filmează drumul în buclă, păstrează clipul când se întâmplă ceva și îți arată pe imagine viteza și limita.

FILMEAZĂ SINGURĂ
• Pornește când pleci și merge mai departe și cu altă aplicație deschisă.
• La impact clipul se păstrează, cu secundele dinainte. Îl păstrezi și tu, cu trei atingeri.
• Calitate până la cât poate camera telefonului. Clipurile vechi se șterg când se umple spațiul ales de tine.
• Camera din spate și cea din față deodată, pe telefoanele care pot.

VITEZĂ ȘI SEMNE
• Limita vine dintr-o hartă de pe telefon (România). Un bip îți spune când o depășești.
• Semnele de circulație citite de cameră, pe telefon, dacă pornești funcția.

PARCARE
• Cu telefonul lăsat în mașină, la curent, înregistrează un impact, o înclinare sau pe cineva care stă lângă mașină.
• Alerte pe botul tău de Telegram, dacă legi unul.

CĂLĂTORII
• Traseu, opriri, viteze, evenimente și un scor de șofer pentru fiecare drum. PDF, GPX și CSV.
• Pachet de probă pentru asigurator: clipuri, traseu, date și amprente semnate.

ȘI ÎNCĂ
• Nouă teme pentru ecranul camerei, portret și landscape.
• Hartă și navigație fără internet în România. În alte țări harta cere internet.
• Valorile motorului și codurile de eroare, de la un adaptor OBD-II pe Bluetooth.
• Numerele altor mașini se pot blura înainte să trimiți un clip.
• Pagină Live, ca să-ți vezi mașina din browser. Oprită până o pornești.
• În română și engleză. Fără cont și fără reclame. Filmările și drumurile rămân pe telefonul tău.

Limitele, semnele și blurul pot greși sau pot scăpa ceva: contează indicatoarele de pe drum. Filmatul drumului și publicarea clipurilor au reguli diferite de la o țară la alta. Nu folosi telefonul în mână cât conduci.
```

## Coming rules

[Google's list](https://support.google.com/googleplay/android-developer/answer/16558241): from 2027-01-27 an app that targets API 37 has to use the location button for one-time location; from 2027-08-25 there are limits for local network access (Live on Wi-Fi, at API 37). Neither applies at API 36.
