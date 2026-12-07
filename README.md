# DashCam

Aplicație de dashcam pentru Android și iOS, cod comun în React Native (Expo 58) + [VisionCamera 5](https://github.com/mrousavy/react-native-vision-camera).

## Ce face

- **Loop recording**: segmente de 1–10 minute într-un folder al aplicației; cele mai vechi se șterg automat când treci de limita de spațiu (sau rămâne sub 1 GB liber pe telefon).
- **Salvare la tap**: atingi ecranul (sau butonul *Salvează*) și se salvează în galerie, albumul *DashCam*, clipul anterior + cel curent, inclusiv 5–60 s de după eveniment.
- **Detecție impact** din accelerometru (sensibilitate pe mod), care salvează automat.
- **Poză** la rezoluția maximă a senzorului, în timpul înregistrării.
- **Alegerea camerei**: toate lentilele pe care le expune telefonul (ultra wide, wide, tele, camere virtuale), plus ultra wide prin zoom sub 1x pe Android-urile care nu-l expun separat.
- **Spate + Față simultan** (multi-cam): drumul pe tot ecranul, habitaclul într-o fereastră mică, două clipuri separate (`…_FATA.mp4` pentru față). Apare doar pe telefoanele care suportă cele două camere în același timp; spatele merge maxim la 1080p, fața la 720p.
- **Rezoluție**: 720p / 1080p / 2K / 4K / 8K sau *Maximă nativă*; ce nu suportă camera e dezactivat.
- **Ecranul principal**: chip de mod (listă), chip de cameră (tap = următoarea cameră: spate → celelalte lentile → față → spate + față) și chip de rezoluție (listă).
- **Moduri** (Zi / Noapte / Parcare + câte vrei): luminozitate ecran, ecran negru după X secunde, cameră, rezoluție, lungime segment, sunet, expunere, low light boost, sensibilitate impact.
- **Overlay**: viteză GPS (km/h sau mph), coordonate GPS, forța g din accelerometru cu maximul pe 5 s și pragul de impact (tap pe el schimbă sensibilitatea mică / medie / mare). Fiecare se poate opri din setări.

## Build

Nu există foldere `android/` și `ios/` în repo: se generează cu `npx expo prebuild`.

```bash
npm ci
npx expo run:android      # sau run:ios, pe un device conectat
```

CI-ul (`.github/workflows/build.yml`) face la fiecare push pe `main`:
- `DashCam.apk`: release semnat cu cheia debug, se instalează direct pe Android.
- `DashCam-unsigned.ipa`: nesemnat; îl pui pe iPhone cu Sideloadly / AltStore folosind Apple ID-ul tău (cu cont gratuit expiră după 7 zile).

Ambele apar în *Releases* și ca artefacte ale workflow-ului.

## Limitări cunoscute

- Înregistrarea merge doar cu aplicația în față. Pentru mașină folosește modul cu ecran negru în loc să stingi ecranul. Pe iOS sistemul nu permite deloc camera în fundal; pe Android ar fi nevoie de un foreground service nativ (pe listă).
- Data/ora/viteza/coordonatele/forța g nu sunt încă imprimate în video, apar doar pe ecran.
- În modul Spate + Față nu se aplică zoom-ul, expunerea și low light boost din mod.
