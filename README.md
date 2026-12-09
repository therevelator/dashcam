# DashCam

Aplicație de dashcam pentru Android și iOS, cod comun în React Native (Expo 58) + [VisionCamera 5](https://github.com/mrousavy/react-native-vision-camera).

## Ce face

- **Loop recording**: segmente de 1–10 minute într-un folder al aplicației; cele mai vechi se șterg automat când treci de limita de spațiu (sau spațiul liber scade sub minimul setat, implicit 2 GB).
- **Salvare la tap**: atingi ecranul (sau butonul *Salvează*) și se salvează în galerie, albumul *DashCam*, clipul anterior + cel curent, inclusiv 5–60 s de după eveniment.
- **Detecție impact** din accelerometru (sensibilitate pe mod), care salvează automat.
- **Poză** la rezoluția maximă a senzorului, în timpul înregistrării.
- **Alegerea camerei**: toate lentilele pe care le expune telefonul (ultra wide, wide, tele, camere virtuale), plus ultra wide prin zoom sub 1x pe Android-urile care nu-l expun separat.
- **Spate + Față simultan** (multi-cam): drumul pe tot ecranul, habitaclul într-o fereastră mică, două clipuri separate (`…_FATA.mp4` pentru față). Apare doar pe telefoanele care suportă cele două camere în același timp; spatele merge maxim la 1080p, fața la 720p.
- **Rezoluție**: 720p / 1080p / 2K / 4K / 8K sau *Maximă nativă*; ce nu suportă camera e dezactivat.
- **Ecranul principal**: chip de mod (listă), chip de cameră (tap = următoarea cameră: spate → celelalte lentile → față → spate + față) și chip de rezoluție (listă).
- **Moduri** (Zi / Noapte / Parcare + câte vrei): luminozitate ecran, ecran negru după X secunde, cameră, rezoluție, lungime segment, sunet, expunere, low light boost, sensibilitate impact.
- **Salvare fără permisiuni**: clipurile salvate (tap, buton, impact) și pozele merg în folderul *Salvate* al aplicației, pe memoria internă sau pe cardul SD (Setări → Stocare). Dacă ai dat acces la prima pornire, se copiază și în galeria telefonului (albumul *DashCam*).
- **Clipuri**: tab-uri Impact / Salvate / Buclă, durată și mărime, *Partajează* pe fiecare clip/poză, *Șterge tot* la buclă și la salvate.
- **Alerte Telegram**: la impact (și opțional la salvare manuală) primești imediat un mesaj cu locația, apoi clipul (max 50 MB). Token-ul botului și chat ID-ul se pun în Setări; nu stau în repo.
- **Segmente** de 1 / 3 / 5 minute. Pe iPhone se suprapun 1 s; pe Android CameraX permite un singur recorder, deci segmentul nou pornește imediat după cel vechi.
- **Teme**: Glass, Cluster, HUD; orientare automată, portret sau landscape (clipurile urmează orientarea ecranului).
- **Ștampilă pe video**: data, ora, viteza și coordonatele arse în imagine pe clipurile salvate și de impact (o linie pe secundă, din traseul GPS). VisionCamera nu poate desena peste înregistrare în timp real, așa că clipul se re-encodează imediat după salvare (Media3 pe Android, AVFoundation pe iOS); originalul se înlocuiește doar dacă a reușit.
- **Traseu pe hartă**: fiecare clip are lângă el un `.json` cu o probă GPS pe secundă; butonul de hartă din Clipuri arată traseul (OpenStreetMap), colorat după viteză.
- **Clipuri de impact blocate**: impactul și evenimentele din parcare merg în *Clipuri → Impact* (`IMPACT_…`, `PARCARE_…`), nu le șterge nimic automat, iar ștergerea manuală cere dublă confirmare. Orice clip salvat se poate bloca/debloca cu lacătul.
- **Parcare**: camera stă la pândă (ambele camere, dacă telefonul poate). Pe iPhone detectează persoane, pe Android mișcare (CameraX nu are detecție de persoană). Dacă cineva stă în cadru peste 5 s (setabil) sau e un impact, pornește înregistrarea, blochează clipul și trimite alerta pe Telegram; se oprește după 1 minut de liniște. Telefonul rămâne în mașină pe powerbank, cu aplicația deschisă.
- **Semne de circulație** (opțional, Android 10+ și iOS): model local pe telefon, detector YOLOv8n + clasificator pe cele 43 de semne europene din GTSRB (limite de viteză, stop, cedează, interzis, pericole…). Limita curentă apare ca semn rotund sus pe ecran, ultimul semn văzut lângă ea și în ștampila video. Modelul (~15 MB) se descarcă o dată, din Setări, din release-ul `signs-model-v1`, pe care îl construiește workflow-ul `Model semne de circulație` (`tools/signs-model/`). Cât e pornit, camera e ocupată și pozele nu merg.
- **Overlay la export**: la Trimite alegi „Cu overlay” sau fără; clipurile salvate rămân curate (opțional, overlay-ul se poate arde și la salvare). Overlay-ul are, după ce bifezi în Setări: viteza, limita de pe semn (semn rotund, fundal roșu peste limită), semnele (rămân până apare altul), poziția, altitudinea, panta, direcția, forța g, strada. Clipurile de pe Telegram pleacă cu overlay.
- **Detalii clip** (Clipuri → ⓘ): distanță, viteze, altitudine, urcare/coborâre, pantă maximă, g maxim, timp peste limită, semnele văzute și, opțional, numerele de înmatriculare găsite (OCR local, salvate doar pe telefon lângă clip). Totul e și în pachetul de probă (date.csv, semne.csv, numere.csv).
- **Statistici de călătorie**: pe lângă distanță și viteze, accelerări bruște, viraje strânse, timp peste limita recunoscută, urcare/coborâre și un scor de condus; fiecare se poate opri din Setări.
- **Android 7+**: aplicația merge de la Android 7.0. Sub Android 10 ștampila pe video și detecția de mișcare din parcare pornesc oprite (le poți porni din Setări), iar semnele de circulație nu sunt disponibile.
- **Oprire grațioasă**: la pierderea alimentării mai înregistrează 5–30 s (implicit 10) și închide curat segmentul; dacă alimentarea revine în interval, înregistrarea merge mai departe, iar întreruperea apare în jurnal.
- **Protecție termică**: temperatura bateriei + starea termică a telefonului la 15 s. Cald: pauză la semne; fierbinte: max 1080p și ecran 30%; critic: oprire sigură cu avertizare (și Telegram), repornire după răcire.
- **Jurnal de călătorie** (Clipuri → Jurnal): fiecare drum cu tot în afară de video: evenimente cu ora la secundă și locul, opriri cu durata și link Google Maps, semne, verificări Stop/Cedează, temperaturi, baterie, alimentare, numere, clipuri. Export text / GPX / JSON.
- **Scor șofer** (Clipuri → Scor șofer): scor 0–100 pe componente cu ponderi fixe (viteză vs limită 30%, frânări 20%, accelerări 10%, viraje 10%, impacturi 10%, Stop/Cedează 10%, oboseală și noapte 10%), tendință pe drumuri și pe 7/30 de zile, explicația fiecărei scăderi și legătură la momentul din jurnal. Regulile sunt în `src/lib/score.ts` și în aplicație („Cum se calculează”).
- **Pornire/oprire automată**: la încărcător și/sau la conectarea Bluetooth-ului mașinii (alegi mașina din listă); oprire la 20 s după deconectare, niciodată în parcare.
- **Alertă de viteză**: bip (fără voce) peste limita setată.
- **Microfon on/off** dintr-un buton pe ecran.
- **Economisire baterie**: după 30 s fără atingere luminozitatea coboară la 30% (ambele setabile).
- **Widget** pe ecranul principal (Android): Start/Stop și Salvează. Scurtături la apăsare lungă pe iconiță (Android + iOS): pornește/oprește, salvează, mod parcare.
- **Overlay**: viteză GPS (km/h sau mph), coordonate GPS, forța g din accelerometru cu maximul pe 5 s și pragul de impact (tap pe el schimbă sensibilitatea mică / medie / mare). Fiecare se poate opri din setări.

## Alerte Telegram

1. În Telegram, scrie-i lui @BotFather `/newbot` și copiază token-ul.
2. Deschide botul tău și trimite-i `/start` de pe telefonul care trebuie să primească alertele.
3. În DashCam: Setări → Alerte Telegram → pune token-ul, apasă *Detectează* (completează chat ID-ul), activează și apasă *Trimite un test*.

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
- Ștampila se aplică doar clipurilor salvate / de impact (re-encodarea durează cam cât clipul, pe rând, în fundal), nu întregii bucle.
- Camera nu pornește din fundal: pornirea automată, widget-ul și parcarea merg cu aplicația deschisă (widget-ul o aduce în față).
- În modul Spate + Față nu se aplică zoom-ul, expunerea și low light boost din mod.
