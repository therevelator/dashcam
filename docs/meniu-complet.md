# IronGate Drive: meniul complet, cu toate funcțiile

Starea codului: 28 decembrie 2026, cu filmarea care pornește singură și cu noul meniu de Filmare și Navigație. Ultimele schimbări din Offroad sunt adunate în capitolul 10.

Documentul descrie ce există acum. Nu conține propuneri de restructurare, doar observații din cod, în capitolul 9.

## 1. Context pentru cine optimizează

**Ce e aplicația.** Un dashcam pentru Android și iPhone (Expo SDK 58, React Native 0.88, VisionCamera 5). Filmează în buclă și păstrează clipurile la impact sau la cerere. Mai are mod de parcare cu detecție, jurnal de călătorii cu scor, semne de circulație, limite din hartă, date din mașină prin OBD-II, alerte pe Telegram, transmisie Live, mod Offroad și navigație fără internet.

**Cum se ajunge la funcții.** Sunt patru intrări:

1. **Ecranul principal** (camera), cu bara de butoane și banda de sus.
2. **Acces rapid**, panoul deschis din bara de butoane.
3. **Setări** (butonul ☰), cu 6 zone și 21 de intrări. 14 sunt pagini cu setări, 6 deschid alt ecran, iar una trimite un mail.
4. **Ecranele proprii** (OBD, Offroad, Clipuri), care au și ele comenzi și setări.

**Cum se poartă meniul Setări.**

- Pe telefon în portret: listă, apoi pagină. În landscape și pe tabletă: două coloane.
- Ține minte ultima pagină cât timp aplicația e deschisă.
- Căutarea pornește de la 2 litere și filtrează rândurile din toate paginile. Găsește și intrările care deschid alt ecran, dar nu și hărțile din Descărcări.
- Secțiunile „Avansat” stau pliate.
- Multe rânduri apar doar dacă e pornită funcția de care depind. În tabele scrie „doar dacă…”.

**Unde e în cod.**

| Ce | Fișier |
|---|---|
| Meniul și majoritatea paginilor | `src/screens/SettingsScreen.tsx` |
| Componentele de rând și căutarea | `src/components/ui.tsx` |
| Toate setările și valorile implicite | `src/lib/settings.ts`, `defaultSettings()` |
| Acces rapid | `src/components/QuickPanel.tsx` |
| Ecranul principal | `src/screens/CameraScreen.tsx`, `src/components/hud/` |
| Navigarea între ecrane | `App.tsx` |
| Textele în engleză | `src/i18n/en.ts` (cheile sunt textele în română) |

**Hotărâri luate deja, de respectat.**

- GoPro, Google Drive, temele vechi (Drive, Glass vechi, Cluster, HUD) și modurile făcute de utilizator au fost scoase definitiv. Nu se readuc.
- Acces rapid rămâne cum e acum.
- Pe ecranul principal stau doar butoanele esențiale. Restul merge în meniu sau în Acces rapid.
- Un singur loc pentru descărcări: Sistem → Descărcări.
- Developer mode apare doar în versiunea de test, nu la utilizatorul final.
- Filmarea merge singură: pe pagina Filmare stau doar cele cinci setări și bateria minimă. Unde se scriu clipurile și cât se păstrează sunt pe pagina Stocare, lângă ea (proprietarul a cerut-o înapoi pe 29 decembrie 2026), restul e la „Filmare: avansat”.
- Codul e comun pentru Android și iPhone.

## 2. Harta meniului, pe scurt

```
ÎNREGISTRĂRI
  Călătorii ↗                     jurnal, scor, gropi
  Clipuri ↗                       Toate, Salvate, Impact, Parcare, Offroad
FILMARE
  Filmare                         pornire și reluare automată, calitate, buclă, stocare, baterie
  Impact și salvare               Impact · Salvare
  Stocare                         Unde se scriu clipurile · Cât loc ocupă · Câte zile se păstrează
  Export și confidențialitate     Overlay · Numere de înmatriculare · Ce iese de pe telefon · Integritatea clipurilor
  Filmare: avansat                Moduri · Calitate · Expunere · Telefonul în suport · Avansat
LA VOLAN
  Viteză, limite și semne         Viteză și limite · Semne de circulație
  Navigație ↗                     (ascunsă în Parcare)
  Jurnal și scor                  Jurnalul · Ce intră în scor · Oboseală · Avansat
  Offroad                         Mașina ta · Harta · Telefonul și avertizările · Ce se vede pe ecran
  Panou de bord ↗
PARCARE
  Parcare                         pornire automată, detecție, alerte, ore liniștite
CONEXIUNI
  OBD-II                          Adaptor · Mașina · Erori · Pe ecranul camerei
  Ecranul OBD ↗
  Telegram                        Conectare · Ce mesaje pleacă · Avansat
  Live și Supraveghere            Live · Supraveghere
APLICAȚIE
  Ecran și temă                   Temă și ecran · Luminozitate și baterie · Când camera e oprită
  Sistem                          Limbă și unități · Telefonul ăsta · Descărcări · Protecție termică · Informații · Despre
  Stare sistem ↗
  Trimite logul                   (acțiune: mail)

↗ = deschide alt ecran
```

## 3. Setările, explodate

Coloana „Cheie” e numele din `AppSettings`. „da” și „nu” la Implicit înseamnă comutator pornit sau oprit.

### ZONA 1: ÎNREGISTRĂRI

| Intrare | Ce face | Fișier |
|---|---|---|
| **Călătorii** ↗ | Deschide jurnalul drumurilor, scorul de șofer și harta gropilor | `src/screens/ClipsScreen.tsx`, secțiunea `journal` |
| **Clipuri** ↗ | Deschide lista de clipuri, cu filtre | `src/screens/ClipsScreen.tsx`, secțiunea `loop` |

Conținutul lor e în capitolul 6. „Înapoi” revine în meniu.

### ZONA 2: FILMARE

#### 2.1 Filmare

| Setare | Ce face | Opțiuni | Implicit | Cheie |
|---|---|---|---|---|
| Auto-record | Filmarea pornește singură când pleacă mașina, cu aplicația deschisă | | da | `autoRecord.start` |
| Auto-resume | Reia filmarea la plecare, în cel mult 30 de minute de la oprire. Pe Android merge și cu altă aplicație în față sau cu ecranul stins | | da | `autoRecord.resume` |
| Calitatea filmării | Rezoluția la condus (Zi și Noapte). Cu două camere, maximum 1080p | 720p, 1080p, 2K, 4K, 8K (doar cele suportate), Maximă nativă | maximă | `modes[].videoResolution` |
| Durata unui clip din buclă | Clipurile se suprapun cu o secundă | 1, 3, 5 min | 3 min | `modes[].segmentSec` |
| Limita de stocare | O singură limită, la orice rezoluție. Cele mai vechi clipuri se șterg singure | 4, 8, 16, 32, 64, 128 GB | 16 GB | `loopGb4k` = `loopGb1080` |
| Baterie minimă | Sub prag, fără încărcător, filmarea se oprește și nu pornește nici filmarea, nici un traseu Offroad | 5, 10, 15, 20% | 10% | `minBatteryPct` |

#### 2.2 Impact și salvare

**Impact**

| Setare | Ce face | Opțiuni | Implicit | Cheie |
|---|---|---|---|---|
| Sensibilitate la condus (Zi și Noapte) | De la ce lovitură se salvează clipul (2,2 / 1,5 / 1,0 g pe orizontală) | Oprită, Mică, Medie, Mare | Medie | `modes[].impactSensitivity` |
| Sensibilitate în Parcare | La fel, cu mașina parcată | Oprită, Mică, Medie, Mare | Mare | `modes[].impactSensitivity` |
| Detecție de accident | Lovitură peste 2,5 g la peste 25 km/h, urmată de oprire. Pleacă pe Telegram chiar cu alertele oprite | | da | `sensors.accident` |

**Salvare**

| Setare | Ce face | Opțiuni | Implicit | Cheie |
|---|---|---|---|---|
| Triplu tap pe imagine salvează clipul | Gest pe ecranul principal | | da | `tapToSave` |
| Dublu tap pe imagine face captură de ecran | Gest pe ecranul principal | | da | `doubleTapShot` |
| Timp între atingeri | Cât de repede trebuie atins | Rapid 250, Normal 350, Lent 500 ms | Normal | `tapWindowMs` |
| Durata înregistrării după eveniment | Cât se mai filmează după salvare sau impact | 5, 10, 15, 30, 60 s | 15 s | `postEventSec` |

#### 2.3 Stocare

**Unde se scriu clipurile**

| Setare | Ce face | Opțiuni | Implicit | Cheie |
|---|---|---|---|---|
| Memoria folosită | Unde se filmează | Memorie internă, Card SD | internă | `storageLocation` |
| Caută din nou cardul | Buton, pe Android când nu se vede cardul | | | |
| Copiază clipurile salvate și în galerie | Copie în galeria telefonului | | da pe Android, nu pe iPhone | `copyToGallery` |

**Cât loc ocupă**

| Setare | Ce face | Opțiuni | Implicit | Cheie |
|---|---|---|---|---|
| Loc pentru clipurile din parcare | Plafon separat | 2, 5, 10, 20, 50 GB | 5 GB | `parking.maxGb` |
| Spațiu liber minim pe telefon / card | Cât rămâne mereu liber | 1, 2, 5, 10, 20 GB | 2 GB | `minFreeGb` |

**Câte zile se păstrează** (`src/components/PrivacySettings.tsx`)

| Setare | Ce face | Opțiuni | Implicit | Cheie |
|---|---|---|---|---|
| Jurnalele de călătorie | Doar dacă jurnalul e pornit | 30, 90 de zile, 1 an, Mereu | 90 | `journal.keepDays` |
| Telemetria brută a clipurilor | Datele de senzori de lângă clip | 7, 30, 90 de zile, Mereu | 30 | `privacy.rawTelemetryDays` |
| Curăță acum | Buton: aplică termenele pe loc | | | |

#### 2.4 Export și confidențialitate

**Overlay** (ce se scrie peste clip la export). Începe cu textul „Cum funcționează”. Clipul original rămâne curat.

| Setare | Implicit | Cheie |
|---|---|---|
| Viteza | da | `overlay.speed` |
| Limita de viteză | da | `overlay.speedLimit` |
| Semnele de circulație | da | `overlay.signs` |
| Poziția exactă | da | `overlay.position` |
| Strada și localitatea | nu | `overlay.street` |
| Altitudinea | da | `overlay.altitude` |
| Panta | da | `overlay.grade` |
| Direcția | da | `overlay.heading` |
| Forța g | da | `overlay.gforce` |
| Datele OBD-II | da | `overlay.obd` |
| Clipurile de pe Telegram cu overlay | da | `overlay.telegram` |
| Și pe poze | nu | `overlayPhotos` |
| Overlay aplicat la salvare (scris definitiv în clip) | nu | `stampVideo` |

**Numere de înmatriculare**

| Setare | Ce face | Implicit | Cheie |
|---|---|---|---|
| Blur pe numere în Live și Telegram | Ascunde numerele din ce pleacă de pe telefon | da | `plates.blurOutgoing` |

**Ce iese de pe telefon**

| Setare | Ce face | Implicit | Cheie |
|---|---|---|---|
| Clipuri trimise fără sunet | Scoate sunetul din copiile trimise | nu | `privacy.muteExports` |
| Telegram, Blur automat, Înregistrarea locală | Trei texte informative, fără comandă | | |

**Integritatea clipurilor**

| Setare | Ce face | Implicit | Cheie |
|---|---|---|---|
| Lanț de amprente SHA-256 | Arată dacă un clip a fost modificat după filmare | da | `privacy.integrity` |

#### 2.5 Filmare: avansat

**Moduri**

| Setare | Ce face | Opțiuni | Implicit | Cheie |
|---|---|---|---|---|
| Modul activ | Alege modul de filmare. Parcare e refuzată cât merge Offroad | Zi, Noapte, Parcare | Zi | `activeModeId` |
| Editează / Închide | Deschide editorul modului (tabelul următor) | | | `modes[]` |
| Mod noapte automat | Trece singur între Zi și Noapte: după senzorul de lumină și soare pe Android, după apus și răsărit pe iPhone | | da | `autoNight` |

**Editorul unui mod.** Zi și Noapte împart camera, rezoluția, lungimea segmentului, sunetul și sensibilitatea la impact: schimbate într-unul, se schimbă și în celălalt.

| Setare | Ce face | Opțiuni | Zi | Noapte | Parcare | Cheie (în mod) |
|---|---|---|---|---|---|---|
| Cameră | Ce cameră filmează | Lista camerelor telefonului, plus „Spate + Față simultan” dacă telefonul poate | spate | spate | spate + față | `cameraKey` |
| Rezoluție video | Apare doar la Parcare; la condus se alege din 2.1. Cu două camere, maximum 1080p | 720p, 1080p, 2K, 4K, 8K (doar cele suportate), Maximă nativă | maximă | maximă | maximă posibilă | `videoResolution` |
| Lungime segment | Apare doar la Parcare; la condus se alege din 2.1 | 1, 3, 5 min | 3 | 3 | 5 | `segmentSec` |
| Luminozitate ecran | Luminozitatea în modul acesta | Sistem, 2, 10, 25, 50, 75, 100% | Sistem | Sistem | 2% | `brightness` |
| Ecran negru după | Stinge vizual ecranul, filmarea continuă | Niciodată, 5 s, 15 s, 30 s, 1 min, 5 min | Niciodată | 30 s | 5 s | `blackScreenAfterSec` |
| Compensare expunere | Luminează sau întunecă imaginea modului | −1, −0,5, 0, +0,3, +0,7, +1, +1,5 EV | 0 | +1 | 0 | `exposure` |
| Low light boost | Mai multă lumină când e întuneric, dacă telefonul poate | | nu | da | nu | `lowLightBoost` |
| Înregistrează sunet | Microfonul | | da | da | nu | `recordAudio` |

**Calitate**

| Setare | Ce face | Opțiuni | Implicit | Cheie |
|---|---|---|---|---|
| Calitate video (bitrate) | Cât de mari și de clare ies fișierele. La 4K, treptele înseamnă aproximativ 12, 22, 35, 55 Mbps; la 1080p, 3, 6, 10, 16 | Auto, Economic, Standard, Ridicat, Maxim | Auto | `videoBitrate` |
| Stabilizare video | Netezește tremuratul | | da (nu pe Android sub 10) | `sensors.stabilization` |
| Poze la rezoluția maximă a senzorului | Pozele ies la maximul camerei | | da | `photoMaxResolution` |

**Expunere (cer luminos)**

| Setare | Ce face | Opțiuni | Implicit | Cheie |
|---|---|---|---|---|
| Rigla de expunere + „Înapoi la Auto” | Corecție peste orice mod. Aceeași ca pe ecranul principal | −2…+2 EV, pași de 1/3 | Auto | `exposureCtl.comp` |
| Măsurare pe drum | Măsoară lumina pe drum, nu pe cer | | da | `exposureCtl.roadMetering` |
| Protecție cer ars | Coboară expunerea când cerul se albește | | da | `exposureCtl.skyGuard` |
| Expunere după lumină | Folosește senzorul de lumină (doar Android) | | da | `sensors.lightExposure` |

**Telefonul în suport**

| Setare | Ce face | Opțiuni | Implicit | Cheie |
|---|---|---|---|---|
| Nivela de orizont | Linia care arată dacă telefonul stă drept | Automat, Mereu, Niciodată | Automat | `sensors.horizon` |
| Calibrează orizontul acum | Buton: poziția de acum devine „drept” | | | |

**Avansat** (pliat)

| Setare | Ce face | Implicit | Cheie |
|---|---|---|---|
| Codecuri de rezoluție mare | Permite rezoluții pe care codecul obișnuit nu le duce (doar Android) | nu | `highResCodecs` |
| Video HDR (experimental) | Filmează HDR | nu | `exposureCtl.hdrVideo` |

### ZONA 3: LA VOLAN

#### 3.1 Viteză, limite și semne

**Viteză și limite**

| Setare | Ce face | Opțiuni | Implicit | Cheie |
|---|---|---|---|---|
| Alerte oprite | Tace tot ce bipăie la condus. Același lucru cu butonul „Alerte” | | nu | `alertsMuted` |
| Bip peste viteza | Prag fix de viteză | Oprit, 50, 70, 90, 100, 110, 130, 150 km/h (sau praguri în mph) | Oprit | `speedAlertKmh` |
| Ascultă bipul | Buton de probă | | | |
| Toleranță peste limită | Cât se iartă peste limită. Valabilă și pentru semne, și pentru hartă | Exact, +3, +5, +10 | +5 | `signs.limitTolerance` |
| Folosește limita din hartă | Limita din OpenStreetMap, fără internet după descărcare | | da | `speedMap.enabled` |
| Bip după limita din hartă | | | da | `speedMap.alert` |
| Și limitele estimate | Folosește și limita dedusă din tipul drumului | | da | `speedMap.useEstimated` |
| Limita la poziția curentă | Buton „Verifică aici”, doar cu harta descărcată | | | |
| Harta limitelor → Descărcări | Link spre Sistem, doar fără hartă | | | |

**Semne de circulație.** Sub Android 8 apare doar mesajul „Indisponibil pe acest telefon”.

| Setare | Ce face | Implicit | Cheie |
|---|---|---|---|
| Recunoaște semnele | Pornește recunoașterea. Cere modelul descărcat | nu | `signs.enabled` |
| Limita de pe semn comparată cu viteza | Bip când depășești limita văzută pe semn | da | `signs.limitAlert` |
| Testează modelul / Descărcări | Buton: autotest sau link spre descărcare | | |
| Avansat (pliat): Mod diagnostic | Arată pe ecran ce vede modelul | nu | `signs.debug` |

#### 3.2 Navigație ↗

Deschide căutarea de navigație pe ecranul principal, sau pe ecranul Offroad dacă modul e pornit. Nu apare în Parcare. Conținutul e în capitolul 7.

#### 3.3 Jurnal și scor

**Jurnalul și rezumatul**

| Setare | Ce face | Implicit | Cheie |
|---|---|---|---|
| Scrie jurnalul fiecărui drum | Comutatorul principal | da | `journal.enabled` |
| Traseul complet | Doar cu jurnalul pornit | da | `journal.route` |
| Temperatură și baterie | Doar cu jurnalul pornit | da | `journal.temps` |
| Rezumat la final de călătorie | Cardul de la sfârșitul drumului | da | `tripSummary` |

**Ce intră în scor și în jurnal**

| Setare | Ce face | Opțiuni | Implicit | Cheie |
|---|---|---|---|---|
| Frânare bruscă | De la ce frânare se notează (0,75 / 0,6 / 0,45 g) | Oprit, Mică, Medie, Mare | Medie | `hardBrakeSensitivity` |
| Accelerări și viraje din senzori | | | da | `sensors.motionEvents` |
| Harta gropilor | Notează gropile pe hartă | | da | `sensors.potholes` |
| Sensibilitate gropi | Doar cu harta gropilor pornită | Mică, Medie, Mare | Medie | `sensors.potholeSensitivity` |
| Altitudine și pantă din barometru | Aceeași setare apare și la Offroad | | da | `sensors.barometer` |

**Oboseală**

| Setare | Opțiuni | Implicit | Cheie |
|---|---|---|---|
| Alertă de oboseală | | da | `fatigue.enabled` |
| După | 1 h 30, 2 h, 2 h 30, 3 h | 2 h | `fatigue.afterMin` |
| Semn de condus mai agitat | | da | `fatigue.agitation` |

**Avansat** (pliat)

| Setare | Ce face | Implicit | Cheie |
|---|---|---|---|
| Telemetrie pe axele mașinii | Desparte frânarea de viraj, oricum ar sta telefonul | da | `sensors.telemetry` |
| Axa de mers + Reînvață axa de mers | Stare și buton de reluare a calibrării | | |

#### 3.4 Offroad

Cod: `src/components/offroad/OffroadSettings.tsx`, `CarChoice.tsx`, `DataConfig.tsx`. Aceleași opțiuni apar și în foaia „Setări Offroad” de pe ecranul Offroad.

| Setare | Ce face | Implicit | Cheie |
|---|---|---|---|
| Mod Offroad | Pornește modul și deschide ecranul lui. La oprire întreabă de încheierea traseului | nu | `offroad.enabled` |
| Deschide ecranul Offroad | Buton, doar cu modul pornit | | |

**Mașina ta**

| Setare | Opțiuni | Implicit | Cheie |
|---|---|---|---|
| Alege marca și modelul / Schimbă mașina | Căutare, marcă, model, sau model scris de mână cu forma aleasă | nimic ales | `offroad.vehicle.id` |
| Culoarea | Paletă | argintiu | `offroad.vehicle.color` |
| Tracțiunea | Nu știu, Față, Spate, 4x4 | Nu știu | `offroad.vehicle.drive` |
| Scoate mașina | Buton | | |

**Harta**

| Setare | Opțiuni | Implicit | Cheie |
|---|---|---|---|
| Descarcă harta României | Link spre Sistem → Descărcări | | |
| Culorile hărții | Automat, Zi, Noapte, Negru | Automat | `offroad.mapTheme` |

**Telefonul și avertizările**

| Setare | Ce face | Opțiuni | Implicit | Cheie |
|---|---|---|---|---|
| Unde stă telefonul | În buzunar se opresc ruliul, tangajul și alerta de răsturnare | În suport, În buzunar sau altundeva | În suport | `offroad.phoneIn` |
| Traseul pornește singur | La deschiderea ecranului Offroad | | da | `offroad.autoTrack` |
| Anunță obstacolele marcate | Bip și mesaj la apropiere | | da | `offroad.obstacleAlerts` |
| De la ce distanță | Doar cu anunțul pornit | 50, 100, 200, 300 m | 100 m | `offroad.obstacleM` |
| Anunță când e recomandat 4x4 | După panta ultimilor 40 m și tipul drumului | | da | `offroad.fourByFour` |
| Ecran roșu la înclinare | Doar în suport, cu ruliul afișat | | da | `offroad.tiltAlerts` |
| Alarmă cu sunet la înclinare | Aceeași condiție | | nu | `offroad.tiltSound` |
| Unghi de alertă în lateral (ruliu) | Aceeași condiție | 15°…45° | 30° | `offroad.rollLimit` |
| Unghi de alertă la urcare și coborâre (tangaj) | Aceeași condiție | 15°…45° | 35° | `offroad.pitchLimit` |

**Ce se vede pe ecran**

| Setare | Opțiuni | Implicit | Cheie |
|---|---|---|---|
| Vârfuri peste imaginea camerei și pe harta 3D | Cere fișierul de navigație | da | `nav.sights` |
| În mijlocul busolei | Camera, Harta | Camera | `offroad.center` |
| Cât timp arată graficele | 1, 5, 20 min | 5 min | `offroad.chartMin` |
| *Senzorii telefonului:* Ruliu și tangaj | | da | `offroad.show.tilt` |
| Înclinare, ultimul minut | Ascuns, Grafic | Grafic | `offroad.tiles` |
| Ruliu maxim, Tangaj maxim | Ascuns, Cifră | Cifră | `offroad.tiles` |
| Barometru | Aceeași setare ca la Jurnal și scor | da | `sensors.barometer` |
| *GPS:* Altitudine, Viteză | Ascuns, Cifră, Grafic | Grafic | `offroad.tiles` |
| Urcat, Viteză maximă, Distanță, Durată | Ascuns, Cifră | Cifră | `offroad.tiles` |
| *Mașina (OBD-II):* Date OBD | | da | `offroad.show.obd` |
| Fiecare valoare OBD | Ascuns, Cifră, Grafic. Restul sunt sub „Încă N valori…” | lichid de răcire, turație, sarcină | `offroad.car` |
| Deschide ecranul OBD / Pornește OBD-II | Buton | | |

#### 3.5 Panou de bord ↗

Cod: `src/screens/DriveScreen.tsx`. Ecran de citit, fără setări proprii:

- **Acum:** viteză, forța g, altitudine, starea telefonului. Cu OBD apar și motorul, combustibilul, bateria, turația și erorile.
- **Călătoria curentă:** durată, distanță, medie, accelerare și frânare maxime, grafice.
- **Statistici pe ultimele 7 zile:** distanță, drumuri, scor mediu, record de viteză, timp în mișcare.
- **Butoane:** Cameră, Călătorii, OBD.

### ZONA 4: PARCARE

#### 4.1 Parcare

| Setare | Ce face | Opțiuni | Implicit | Cheie |
|---|---|---|---|---|
| Trece singură pe Parcare | După cât timp pe loc, cât se filmează la condus. Doar cu aplicația pe ecran sau cu telefonul la încărcat. La plecare filmează din nou la condus | Oprită, 5, 10, 15 min | 10 min | `parking.autoMin` |
| Butonul Parcare: drumul continuă dacă reiei în | Până când o pauză rămâne parte din același drum | 10, 20, 30, 45, 60 min | 20 min | `parking.resumeMin` |
| Detecție persoană (iPhone) / mișcare (Android) | Filmează când apare ceva | | da | `parking.detection` |
| Alertă când cineva stă lângă mașină de cel puțin | | 5, 8, 15, 30 s | 8 s | `parking.presenceSec` |
| Sensibilitate detecție | | Mică, Medie, Mare | Medie | `parking.sensitivity` |
| Mișcarea telefonului pornește înregistrarea | Dacă mașina e clintită | | da | `parking.motion` |
| Alertă și la mișcare la distanță | Mai multe alerte, mai multe false | | nu | `parking.alertFar` |
| Pauză între alerte | | 2, 5, 10, 20, 30 min | 10 min | `parking.alertCooldownMin` |
| Ore liniștite | Fără alerte într-un interval | | nu | `parking.quietHours.enabled` |
| De la / Până la | Doar cu orele liniștite pornite | 21, 22, 23, 0 / 5, 6, 7, 8 | 23 / 6 | `parking.quietHours` |
| Înregistrare după ultima detecție | | 30 s, 1, 2, 5 min | 1 min | `parking.recordSec` |
| Cum se folosește | Text lung, informativ | | | |

### ZONA 5: CONEXIUNI

#### 5.1 OBD-II

Cod: `src/components/ObdSettings.tsx`. Cu OBD oprit se vede doar primul comutator.

| Setare | Ce face | Opțiuni | Implicit | Cheie |
|---|---|---|---|---|
| Folosește adaptorul OBD-II | Comutatorul principal | | nu | `obd.enabled` |
| Tipul adaptorului | Doar pe Android | Bluetooth LE (BLE / 4.0), Bluetooth clasic | clasic | `obd.transport` |
| Adaptorul | Lista găsită | | | `obd.address`, `obd.name` |
| Caută adaptoare BLE / Reîncarcă lista, Setări Bluetooth | Butoane de căutare | | | |
| Reconectează, Ecranul OBD | Butoane | | | |
| Stare + valorile live | Doar afișare | | | |
| Mașina | Numele mașinii, detectată după adaptor și VIN | text | | `obd.cars[]` |
| Combustibil | | Benzină, Motorină, Electrică, Necunoscut | Necunoscut | `obd.cars[]` |
| Alte mașini salvate + Șterge-le | | | | `obd.cars[]` |
| Citește erorile, Caută codurile, Șterge erorile | Codurile de eroare ale motorului. Ștergerea cere confirmare | | | |
| Reconectare automată | | | da | `obd.autoConnect` |
| Verifică erorile motorului | Citire periodică | | da | `obd.checkDtc` |
| Probleme motor pe ecran | Card peste imagine | | da | `obd.engineAlerts` |
| Bipurile grave și cu Alerte oprite | | | da | `obd.criticalBeepsOverMute` |
| Alertă baterie mașină sub | | Oprit, 11,6, 11,8, 11,9, 12,0, 12,2 V | 11,9 V | `obd.lowVoltage` |

**Pe ecranul camerei**

| Setare | Opțiuni | Implicit | Cheie |
|---|---|---|---|
| Valorile OBD pe ecranul camerei | | da | `obd.showInHud` |
| Zona de jos cu OBD conectat | Date OBD, sau Busolă, călătorie, sistem | Date OBD | `obd.deck` |
| Câte valori OBD | 4, 6, 8 | 6 | `obd.deckCount` |
| Aspect | Indicatoare, Bare, Cifre | Indicatoare | `obd.widgetStyle` |
| Temă indicatoare | Neon, Sport, Clasic, Minimal | Neon | `obd.gaugeTheme` |

Care valori apar (`obd.hudKeys`) se alege doar pe Ecranul OBD.

#### 5.2 Ecranul OBD ↗

Cod: `src/screens/ObdScreen.tsx`.

- Starea legăturii, cu Reconectează și link spre Setări OBD-II.
- **Starea motorului:** Citește, Caută, Șterge erorile, istoricul codurilor, Golește istoricul.
- Cadrane mari de turație și viteză, cu alegerea temei indicatoarelor (aceeași setare ca în 5.1).
- Fereastra graficelor: 1, 2, 5, 10 min, implicit 2 (`obd.chartMin`).
- **În overlay:** bifează și ordonează valorile de pe ecranul camerei. Are „Toți parametrii” și „Debifează tot”.
- **Aspect pe ecran:** aceeași setare ca în 5.1.
- Un card cu grafic pentru fiecare valoare, care se poate fixa sus.
- PID-urile brute, pentru diagnostic.

#### 5.3 Telegram

**Conectare**

| Setare | Ce face | Implicit | Cheie |
|---|---|---|---|
| Trimite alerte pe Telegram | Comutatorul principal | nu | `telegram.enabled` |
| Token bot, Conectează, Renunță | Neconectat: lipești tokenul, apoi trimiți /start botului | | în Keychain / Keystore |
| Trimite un test, Deconectează | Când e conectat | | |
| Coada de trimitere: Încearcă acum, Golește coada | Mesajele rămase fără internet | | |

**Ce mesaje pleacă.** Începe cu textul „Când” (alertele pleacă din Parcare; accidentul pleacă mereu).

| Mesaj | Implicit | Cheie |
|---|---|---|
| Trimite și clipul | da | `telegram.sendVideo` |
| Mașina lovită în Parcare | da | `telegram.events.parking` |
| Înregistrarea s-a oprit | da | `telegram.events.recStopped` |
| Telefonul se supraîncălzește | da | `telegram.events.thermal` |
| Alimentarea întreruptă / revenită | da | `telegram.events.power` |
| Baterie descărcată | da | `telegram.events.battery` |
| Spațiu puțin | da | `telegram.events.storage` |
| Plecare din Parcare | da | `telegram.events.engine` |
| OBD: erori și tensiune | da | `telegram.events.obd` |
| Rezumat la final de drum | da | `telegram.events.trip` |
| Rezumatul zilei (PDF) | da | `telegram.events.daily` |
| Aplicația a pornit | nu | `telegram.events.appStart` |
| Ora rezumatului zilnic: 8, 12, 18, 20, 21, 22, 23 | 21 | `telegram.dailyHour` |
| Rezumatul zilei acum | buton | |

**Avansat** (pliat)

| Setare | Implicit | Cheie |
|---|---|---|
| Detalii în fiecare alertă | da | `telegram.richDetails` |
| Informările fără sunet | da | `telegram.silentInfo` |
| Chat ID | completat la conectare | `telegram.chatId` |

#### 5.4 Live și Supraveghere

**Live** (doar Android)

| Setare | Ce face | Implicit | Cheie |
|---|---|---|---|
| Live în Parcare | Link cu imaginea, din Parcare | nu | `parking.liveLink` |
| Live la condus (Zi, Noapte) | | nu | `live.enabled` |
| Și video la condus | Altfel doar harta și viteza | da | `live.videoWhileDriving` |
| Live de oriunde (tunel) | Merge și din afara rețelei. La prima pornire întreabă cine poate vedea | nu | `live.tunnel` |
| Poziție live pe Telegram | Se oprește cât sunt alertele oprite | da | `live.telegramLocation` |
| Live: valorile OBD și motorul | | da | `privacy.liveObd` |
| Live: forța g, înclinarea și călătoria | | da | `privacy.liveTelemetry` |
| Trimite linkul, Cheie nouă | Cheia nouă anulează linkurile vechi | | `live.key` |
| Texte și stare | Când merge, Cine poate vedea, linkurile de acum | | |

**Supraveghere** (mașina dată altcuiva; `src/components/SurveillanceSettings.tsx`)

| Setare | Opțiuni | Implicit | Cheie |
|---|---|---|---|
| Mod Supraveghere | Pornirea cere confirmare | nu | `surveillance.enabled` |
| Alertă la viteză peste | Oprit, 50…160 km/h | Oprit | `surveillance.speedKmh` |
| Cât timp peste prag | 5, 10, 20, 30 s; doar cu prag ales | 10 s | `surveillance.speedHoldSec` |
| Alertă la ieșirea din zonă | | nu | `surveillance.zoneOn` |
| Raza zonei | 2…200 km | 30 km | `surveillance.zoneKm` |
| Centrul zonei = poziția de acum | Buton | | `surveillance.zoneLat`, `zoneLon` |
| Frânări, accelerări și viraje bruște | | da | `surveillance.harsh` |
| Impact / posibil accident | | da | `surveillance.impact` |
| Raport la final de drum | | da | `surveillance.report` |
| Poziție live pe hartă în Telegram | | da | `surveillance.liveLocation` |
| GPS pierdut / revenit | E o setare de Telegram afișată aici | da | `telegram.events.gpsLost` |

### ZONA 6: APLICAȚIE

#### 6.1 Ecran și temă

| Setare | Ce face | Opțiuni | Implicit | Cheie |
|---|---|---|---|---|
| Temă | Aspectul ecranului principal | Slate, Glass, Carbon, Neon, Retro, Military, Time Machine, Classic, Avionics | Slate | `uiTheme` |
| Overlay HUD verde | Liniile verzi de peste imagine: orizont, tangaj, viteză, altitudine, direcție. Apare doar cu tema Avionics | Oprit, Discret, Normal, Puternic | Normal | `avionicsHud` |
| Cât se vede pe ecranul camerei | | Puțin, Tot, Doar text, Ales de mine | Tot | `hudPreset`, `hudTextOnly` |
| Viteza GPS, Coordonate GPS, Accelerometru (g), Busolă, Butoane de zoom | Cinci comutatoare, doar la „Ales de mine” | | toate da | `showSpeed`, `showGps`, `showGForce`, `sensors.compass`, `zoomButtons` |
| Banda de sus | Mereu desfăcută, sau restrânsă până o atingi | Permanent, Collapsed | Collapsed | `topBar` |
| Orientare | | Automat, Landscape, Portret | Automat | `orientation` |
| Poziția camerei din față (Spate + Față) | Resetează, dacă ai mutat-o | | | `pipPos` |
| Poziția hărții mici | Resetează, dacă ai mutat-o | | | `miniMapPos` |

**Luminozitate și baterie**

| Setare | Opțiuni | Implicit | Cheie |
|---|---|---|---|
| Ecranul în timpul călătoriei | Mereu aprins, Se stinge singur | Mereu aprins | `keepScreenOn` |
| Reduce luminozitatea când nu atingi ecranul | | da | `batterySaver.enabled` |
| După | 15, 30, 60, 120, 300 s | 30 s | `batterySaver.afterSec` |
| Luminozitate în economisire | 10, 20, 30, 50, 70% | 30% | `batterySaver.brightness` |

**Când camera e oprită** (`src/components/CameraOff.tsx`)

| Setare | Opțiuni | Implicit | Cheie |
|---|---|---|---|
| Pe ecran, în locul imaginii | Hartă, Panou cu senzori, Bord OBD | Hartă | `cameraOff.view` |
| Ce arată panoul cu senzori (pliat) | Viteză, Direcție, Altitudine, Panta drumului, Forța g, Înclinarea mașinii (doar Offroad), Călătoria curentă, Medie și maximă, Precizie GPS, Telefon | toate da | `cameraOff.tiles` |
| | Spațiu liber, Ora | nu | `cameraOff.tiles` |
| Ordinea casetelor | Se mută ținând apăsat pe panou; aici e „Ordinea inițială” | | `cameraOff.order` |
| Valorile mașinii cu camera oprită (pliat, doar cu OBD) | Listă de valori OBD | turație, lichid de răcire, combustibil, sarcină | `cameraOff.obdKeys` |

#### 6.2 Sistem

**Limbă și unități**

| Setare | Opțiuni | Implicit |
|---|---|---|
| Limbă | English, Română | engleză |
| Unități | km/h, mph | km/h (`speedUnit`) |

**Telefonul ăsta** (`src/screens/SetupScreen.tsx`, `src/lib/role.ts`)

| Setare | Ce face | Opțiuni | Implicit | Cheie |
|---|---|---|---|---|
| Rolul telefonului | Pune deodată rezoluția, durata clipului, limita de stocare, bateria minimă, copia în galerie și deschiderea la încărcător | Telefonul meu de zi cu zi; Un telefon vechi, lăsat în mașină | se alege la prima pornire | `role` |
| Revino la setările dinainte | Buton, doar după o schimbare de rol | | | `roleBefore` |
| Se deschide singură la încărcător | Doar Android; cere „Afișare peste alte aplicații” | | da la telefonul din mașină | `autoOpen` |
| Reia configurarea de la început | Buton: pașii de la prima pornire | | | `setupDone`, `setupStep` |

**Descărcări** (`src/components/offroad/MapDownloads.tsx`)

| Ce se descarcă | Comenzi | La ce folosește |
|---|---|---|
| Harta României | Descarcă, Pauză, Continuă, Actualizează, Șterge | Offroad, harta mică, harta cu camera oprită |
| Relief 3D | la fel | Harta 3D |
| Navigație România | la fel | Rute, căutare, vârfuri peste cameră |
| Zone din alte țări | Descarcă zona de pe ecran, Șterge | Harta în afara României |
| Harta limitelor | Descarcă, Actualizează, Șterge | Limita de viteză |
| Modelul de semne | Descarcă, Șterge (oprește și recunoașterea). Dacă descărcarea pică, se reia singură cât sunt pornite semnele | Recunoașterea semnelor |

**Protecție termică**

| Setare | Ce face | Opțiuni | Implicit | Cheie |
|---|---|---|---|---|
| Protejează telefonul la căldură | | | da | `thermal.enabled` |
| Prima treaptă (cald) | Doar Android. Următoarele trepte vin la +3, +7 și +10 °C | 43, 45, 47, 50 °C | 45 °C | `thermal.warmC` |
| *Avansat (pliat):* Avertizare din timp | | | da | `thermal.earlyWarning` |
| Semne: la 1/s când e cald, oprite când e fierbinte | | | da | `thermal.pauseSigns` |
| Reduce sarcina | Coboară rezoluția și luminozitatea | | da | `thermal.lowerLoad` |
| Urgență: oprirea înregistrării | | | da | `thermal.stopAtCritical` |
| Repornește după răcire | | | da | `thermal.resumeWhenCool` |

**Informații și despre**

| Rând | Ce arată |
|---|---|
| Telefon cu Android vechi | Ce merge mai lent; doar sub Android 10 |
| Camerele telefonului (pliat) | Lista camerelor, cu rezoluții |
| Senzorii telefonului (pliat) | Ce senzori are telefonul |
| Despre | Versiune, sistem, Politica de confidențialitate |
| Developer mode | Doar în versiunea de test (`devOverlay`) |

#### 6.3 Stare sistem ↗

Cod: `src/screens/SystemStatusScreen.tsx`, `src/lib/systemStatus.ts`. Verifică Camera, Microfonul, Locația, GPS-ul, Optimizarea bateriei, Economisirea de energie, Afișarea peste alte aplicații, Notificările, Spațiul liber, cât ocupă Impact și Salvate, Ultima întrerupere și Cardul SD. Fiecare problemă are butonul „Rezolvă”. În meniu, intrarea își schimbă culoarea și textul când ceva nu e în regulă.

#### 6.4 Trimite logul

Acțiune directă: pregătește un mail cu logul ultimelor 7 zile. Cod: `src/lib/debugLogSend.ts`.

## 4. Acces rapid

Cod: `src/components/QuickPanel.tsx`. În portret se deschide jos, în landscape la dreapta. **Rămâne cum e.** E aici ca să se vadă ce dublează din Setări.

| Element | Tip | Când apare | Aceeași setare și în |
|---|---|---|---|
| Hartă, Panou, Bord OBD | alegere | doar cu camera oprită | 6.1 |
| Mod Offroad | link, îl și pornește | mereu | 3.4 |
| Navigație | link | nu în Parcare | 3.2 |
| Arată / Oprește drumul înapoi | acțiune | nu în Parcare | |
| Harta 3D | link | nu în Parcare | |
| Salvează clipul | acțiune | cu camera pornită | triplu tap |
| Ecranul OBD | link | cu OBD pornit | 5.2 |
| Microfon | comutator | mereu | 2.5, editorul modului |
| Alerte | comutator | mereu | 3.1, banda de sus |
| Semne | comutator | mereu | 3.1 |
| Widgeturi OBD | comutator | cu OBD pornit | 5.1 |
| Viteza, Forța g, Coordonate, Busolă, Butoane zoom | comutatoare | mereu | 6.1 |
| Ecran aprins | comutator | mereu | 6.1 |
| HUD: Drive, Telemetry, Custom | alegere | mereu | 6.1, cu alte nume |
| Temă | alegere | mereu | 6.1 |
| Overlay HUD verde | alegere | cu tema Avionics | 6.1 |
| Banda de sus | alegere | mereu | 6.1 |
| Zona de jos cu OBD conectat | alegere | cu OBD pornit | 5.1 |
| Afișaj HUD: Normal, Doar text | alegere | mereu | 6.1 |
| Orientare | alegere | mereu | 6.1 |
| Panou de bord, Toate setările | linkuri | mereu | 3.5 |

## 5. Ecranul principal

**Bara de butoane** (`src/components/hud/deck/Rail.tsx`; tema Time Machine are varianta ei, `FilmRail.tsx`, iar Avionics are tastele în `hud/avionics/index.tsx`, cu aceleași funcții)

| Buton | Ce face |
|---|---|
| Setări (☰) | Deschide meniul |
| Acces rapid | Deschide panoul din capitolul 4 |
| Record | Pornește sau oprește filmarea. La oprire ai 5 secunde să te răzgândești (Continuă filmarea, Oprește acum). Cu camera oprită înregistrează doar drumul |
| P / Reia condusul | Trece pe Parcare și înapoi. Lipsește în Offroad |
| Fotografie | Face o poză |
| Oprește / Pornește camera | Stinge camera, restul funcțiilor merg mai departe |

**Banda de sus** (`TopBar.tsx`). Restrânsă arată starea; atinsă, se desface 7 secunde.

| Element | La atingere |
|---|---|
| Mod | Alege Zi, Noapte, Parcare |
| Cameră | Trece la camera următoare |
| Rezoluție | Alege rezoluția |
| Hartă mică | Pornit / oprit (`miniMap`, implicit nu) |
| Expunere | Deschide rigla; apăsare lungă revine la Auto |
| Alerte | Pornit / oprit |
| OBD | Deschide Ecranul OBD |
| Spațiu, Telegram | Doar afișare |

**Mesaje care apar singure:** motivul lângă „OPRIT” (baterie mică, fără spațiu, camera nu răspunde), se salvează, starea parcării, Reia condusul, Supraveghere, condus mai agitat, fără GPS, „Semne active” sau de ce nu merg semnele (atingerea pornește diagnosticul), câți se uită pe Live, probleme OBD.

**Gesturi și elemente de pe imagine**

| Gest sau element | Ce face |
|---|---|
| Dublu tap | Captură de ecran cu datele de pe ea |
| Triplu tap | Salvează clipul (nu în Parcare) |
| Două degete, sau pastila de zoom | Zoom, până la 3x |
| Tragi camera mică din față | O muți |
| Ții apăsat pe harta mică | O muți; atingerea deschide harta mare |
| Atingi indicatorul de forță g | Schimbă sensibilitatea la impact |
| Cardul de problemă la motor, nivela, cardul de final de drum, avertizările de la pornire | Apar când e cazul |

**În afara ecranului**

- Widget pe Android: Start / Stop, Salvează.
- Apăsare lungă pe pictograma aplicației: Start / Stop, Salvează clipul, Mod Parcare.
- Bara de navigare (`src/components/NavFrame.tsx`): Cameră, Condus sau Offroad, OBD, Călătorii, Clipuri, Setări. Pe telefon apare doar pe Panoul de bord și pe Ecranul OBD, pe tabletă pe aproape toate ecranele.

**La prima pornire:** limba, apoi permisiunile (cameră, microfon, galerie, locație, notificări), apoi Stare sistem o singură dată.

## 6. Ecranul Înregistrări

Cod: `src/screens/ClipsScreen.tsx`.

- **Călătorii:** Drumuri (cu detalii, traseu, evenimente, export), Scor șofer, Gropi.
- **Clipuri:** Toate, Salvate, Impact, Parcare, Offroad (Trasee, Clipuri).
- **Pe fiecare clip:** redare, păstrare, detalii, traseu pe hartă, blocare sau deblocare la impact, trimitere, ștergere.
- **Pe listă:** ștergerea unei categorii sau a tot, cu confirmare.

**Foaia „Trimite”** (`src/components/ExportSheet.tsx`)

| Opțiune | Ce face |
|---|---|
| Cu overlay | Pornit / oprit, plus alegerea elementelor. Sunt aceleași setări ca în 2.4 |
| Fără sunet | Doar pentru copia trimisă |
| Blur numere | Pixelează numerele într-o copie |
| Fără blur | Trimite la rezoluția originală |
| Pachet probă (ZIP) | Clip spate și față, traseu, viteză, forța g, raport PDF |

## 7. Ecranul Offroad și navigația

Cod: `src/screens/OffroadScreen.tsx`, `src/components/nav/NavSheet.tsx`, `src/components/offroad/MapScreen.tsx`. Cât e pornit, ține locul ecranului principal.

- **Sus și în mijloc:** Ieși, busola cu camera sau harta în centru, scara hărții, Navigație, Vârfuri, tot ecranul.
- **Comenzi:** Alege mașina, Pune la zero, Alarmă, Telefon în suport, Harta pe tot ecranul, Trasee, Obstacole.
- **Jos:** Obstacol (marchează), Navigație, Întoarcere / Oprește, Traseu / Stop, Setări.
- **Comenzile camerei:** schimbă camera, poză, înregistrare, Salvează, Microfon, oprește camera, zoom.
- **Navigația:** Locuri și Trasee marcate, căutare, rute cu mașina, pe jos sau combinat, Oprește navigația, Indicații cu voce (`nav.voice`, implicit da).
- **Harta mare:** Hărți offline, culori, Legendă, 2D / 3D, vârfuri, nordul sau direcția de mers în sus, tot traseul, înapoi la mașină, marchează un obstacol.

## 8. Setări care nu apar în paginile din meniu

| Cheie | Ce e | De unde se schimbă |
|---|---|---|
| `nav.voice` | Indicațiile cu voce | doar din foaia de navigație |
| `miniMap` | Harta mică | doar din banda de sus |
| `exportOverlay` | Exportul cu sau fără overlay | doar din foaia „Trimite” |
| `obd.hudKeys` | Ce valori OBD apar pe cameră | doar de pe Ecranul OBD |
| `obd.chartMin` | Fereastra graficelor OBD | doar de pe Ecranul OBD |
| `offroad.map3d`, `offroad.mapView` | Harta 3D, zoom, înclinare, nordul sus | din hărți |
| `offroad.zero`, `offroad.zeros` | Punerea la zero a înclinometrului | de pe ecranul Offroad |
| `signs.inStamp` | Rămasă în setări, fără comandă; nu am găsit unde se mai folosește în `src` | nicăieri |

## 9. Observații din cod, utile la optimizare

**Același lucru în mai multe locuri**

1. Alertele oprite: Setări, banda de sus și Acces rapid.
2. Barometrul: Jurnal și scor, apoi iar la Offroad.
3. Expunerea: „Compensare expunere” pe fiecare mod, plus rigla globală de pe aceeași pagină („Filmare: avansat”) și de pe ecranul principal.
4. Aspectul și tema indicatoarelor OBD: în Setări și pe Ecranul OBD.
5. Poziția live pe Telegram: două comutatoare diferite, la Live și la Supraveghere, pe aceeași pagină.
6. Elementele de overlay: în Setări și în foaia „Trimite”.
7. „Clipuri trimise fără sunet” în Setări și „Fără sunet” în foaia „Trimite”.

**Nume diferite pentru același lucru**

8. Ce se vede pe ecran: „Puțin, Tot, Doar text, Ales de mine” în Setări, dar „Drive, Telemetry, Custom” plus un rând separat „Afișaj HUD” în Acces rapid.
9. „Banda de sus” are valorile „Permanent” și „Collapsed”, amestec de română și engleză.

**Setări care stau departe de funcția lor**

10. Sensibilitatea la impact e pe altă pagină decât editorul modului, deși e o proprietate a modului.
11. Locul pentru clipurile din parcare e la Stocare, nu la Parcare.
12. „GPS pierdut / revenit” e un mesaj Telegram, dar se vede doar la Supraveghere.
13. „Live în Parcare” e o setare de parcare, pusă la Live.
14. Limita din hartă, semnele, navigația și harta Offroad depind toate de Sistem → Descărcări, aflat în altă zonă.
15. Valorile OBD de pe ecranul camerei: câte și cum arată se aleg în Setări, dar care anume doar pe Ecranul OBD.

**Pagini încărcate**

16. „Filmare: avansat” are 5 secțiuni și un editor pentru fiecare din cele 3 moduri. Editorul modului Parcare are rezoluția și lungimea segmentului doar acolo, nu pe pagina Parcare.
17. „Sistem” adună limba, descărcările, protecția termică, informații despre telefon și versiunea.
18. „Offroad” e cea mai lungă pagină când toate valorile OBD sunt desfăcute.
19. „Parcare” are peste 10 rânduri și două texte explicative într-o singură secțiune.

**Căutarea**

20. Nu găsește hărțile de descărcat, deși de ele depind mai multe funcții.

## 10. Ce s-a schimbat în Offroad (28 decembrie 2026, build 156)

- „Încheie” se numește acum „Stop”.
- Buton nou **Cort și mașină**: salvezi locul și te duce înapoi la el.
- Întoarcere pe orice traseu salvat, din orice loc, cu alegerea traseului.
- Aduci un traseu GPX și îl urmezi, inclusiv din Clipuri → Offroad.
- La fiecare intrare, telefonul e pus pe „În suport”, iar ecranul nu se mai rotește cât merge traseul.
- În pagina de setări Offroad n-au apărut rânduri noi, s-au schimbat doar texte.
