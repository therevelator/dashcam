import { muteAvailable } from '../../modules/dashcam-storage/src'
import { notify } from '../lib/events'
import { runRetention } from '../lib/retention'
import { type PrivacySettings, updateSettings, useSettings } from '../lib/settings'
import { ChoiceRow, Row, Section, TextButton, ToggleRow } from './ui'
import { t, useLang } from '../i18n'

/**
 * Setări → Sistem → Confidențialitate și probe: cât se păstrează datele personale, lanțul de
 * amprente pentru pachetul de probă și ce iese de pe telefon (Live, Telegram, Drive).
 */
export function PrivacySection() {
  useLang()
  const s = useSettings()
  const p = s.privacy
  const set = (patch: Partial<PrivacySettings>) => updateSettings((x) => ({ ...x, privacy: { ...x.privacy, ...patch } }))
  const days = (n: number) => (n === 1 ? t('1 zi') : t('{0} zile', { 0: n }))

  return (
    <>
      <Section title={t('Cât se păstrează')}>
        <ChoiceRow
          label={t('Telemetria brută a clipurilor')}
          hint={t('Forța g pe axe și valorile OBD pe secundă, salvate lângă fiecare clip. După termen rămân traseul GPS, forța g maximă, semnele și clipul (harta, overlay-ul și pachetul de probă merg mai departe).')}
          value={p.rawTelemetryDays}
          options={[
            { value: 7, label: days(7) },
            { value: 30, label: days(30) },
            { value: 90, label: days(90) },
            { value: 0, label: t('Mereu') },
          ]}
          onChange={(rawTelemetryDays) => set({ rawTelemetryDays })}
        />
        {s.plates.save && (
          <ChoiceRow
            label={t('Numerele de înmatriculare citite')}
            hint={t('Textul numerelor găsite în clipuri (date personale). Clipul rămâne; doar lista de numere se șterge.')}
            value={p.platesDays}
            options={[
              { value: 1, label: days(1) },
              { value: 7, label: days(7) },
              { value: 30, label: days(30) },
              { value: 0, label: t('Mereu') },
            ]}
            onChange={(platesDays) => set({ platesDays })}
          />
        )}
        <ChoiceRow
          label={t('Copiile de pe Google Drive')}
          hint={t('Copiile mai vechi se șterg din Drive. Un clip care nu mai e pe telefon rămâne pe Drive (e singura copie). Limita de spațiu din Google Drive se aplică oricum.')}
          value={p.driveDays}
          options={[
            { value: 30, label: days(30) },
            { value: 90, label: days(90) },
            { value: 365, label: t('1 an') },
            { value: 0, label: t('Până la limita de spațiu') },
          ]}
          onChange={(driveDays) => set({ driveDays })}
        />
        <Row
          label={t('Jurnalele de călătorie')}
          hint={
            s.journal.keepDays
              ? t('Se păstrează {0}; se schimbă din Condus → Jurnal de călătorie.', { 0: days(s.journal.keepDays) })
              : t('Se păstrează mereu; se schimbă din Condus → Jurnal de călătorie.')
          }
        />
        <Row
          label={t('Clipurile')}
          hint={t('Bucla se rescrie singură după spațiul ales; clipurile din Salvate și Impact rămân până le ștergi tu (sunt probe).')}
        />
        <TextButton
          title={t('Curăță acum')}
          onPress={() => {
            const r = runRetention()
            notify(r.stripped ? t('Curățat: {0} trasee de clip', { 0: r.stripped }) : t('Nu era nimic de curățat'), 'save')
          }}
        />
      </Section>

      <Section title={t('Integritatea clipurilor')}>
        <ToggleRow
          label={t('Lanț de amprente SHA-256')}
          hint={t('La închiderea fiecărui segment, telefonul calculează amprenta clipului și o leagă de cea dinainte. Pachetul de probă arată apoi dacă un clip e neschimbat de la înregistrare (manifest.json + VERIFICARE.txt). Lanțul și pachetul sunt semnate cu o cheie din cipul de securitate al telefonului, care nu poate fi copiată.')}
          value={p.integrity}
          onChange={(integrity) => set({ integrity })}
        />
      </Section>

      <Section title={t('Ce iese de pe telefon')}>
        {muteAvailable() && (
          <ToggleRow
            label={t('Clipuri trimise fără sunet')}
            hint={t('Ce trimiți din Clipuri, din Jurnal sau ca pachet al zilei pleacă fără voci și muzică. Pachetul de probă și clipul de pe telefon rămân cu sunet. Se alege și în meniul Trimite.')}
            value={p.muteExports}
            onChange={(muteExports) => set({ muteExports })}
          />
        )}
        <ToggleRow
          label={t('Live: valorile OBD și motorul')}
          hint={t('Cine are linkul vede și datele mașinii (turație, temperaturi, coduri de eroare). Oprit: doar video, poziție și viteză.')}
          value={p.liveObd}
          onChange={(liveObd) => set({ liveObd })}
        />
        <ToggleRow
          label={t('Live: forța g, înclinarea și călătoria')}
          hint={t('Telemetria și cifrele drumului curent (km, viteză medie).')}
          value={p.liveTelemetry}
          onChange={(liveTelemetry) => set({ liveTelemetry })}
        />
        <Row
          label={t('Live')}
          hint={t('Linkul public trece printr-un serviciu gratuit de tunel (Serveo sau unul de rezervă): imaginea e criptată pe drum, dar serviciul o poate vedea. Oricine are linkul se poate uita: îl schimbi din Live → Cheie nouă. Cât se uită cineva, pe ecranul camerei apare „Live: N se uită”.')}
        />
        <Row
          label={t('Telegram')}
          hint={t('Mesajele, clipurile și rapoartele trimise rămân pe serverele Telegram până le ștergi din chat (chat-urile cu boți nu sunt criptate end-to-end). Clipurile se pot opri din Alerte Telegram.')}
        />
        <Row
          label={t('Google Drive')}
          hint={t('Aplicația vede doar fișierele urcate de ea. Linkurile publice sunt oprite implicit.')}
        />
        <Row
          label={t('Blur automat')}
          hint={t('Blur-ul automat poate rata numere (mici, din unghi, murdare, noaptea, acoperite parțial) și nu ascunde fețele, sunetul, mașina, străzile sau numerele de casă. Dacă publici clipul, răspunderea (GDPR) e a ta: uită-te prin el înainte.')}
        />
        <Row
          label={t('Înregistrarea locală')}
          hint={t('Clipurile de pe telefon nu se blurează niciodată: sunt proba ta în caz de accident. Trimite originalele doar poliției, asiguratorului sau avocatului.')}
        />
      </Section>
    </>
  )
}
