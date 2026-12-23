import { useEffect, useRef, useState } from 'react'
import { Alert, Linking, Share, StyleSheet, View } from 'react-native'
import { driveBackupStatus, forgetDriveBackup, onDriveBackup, runDriveBackup } from '../lib/driveBackup'
import { connectGoogleNative, type DeviceCode, disconnectDrive, driveClient, driveConfigured, driveConnected, nativeGoogle, startDriveLogin } from '../lib/gdrive'
import { DEV_TOOLS } from '../lib/device'
import { formatBytes } from '../lib/storage'
import { type DriveSettings, updateSettings, useSettings } from '../lib/settings'
import { ChoiceRow, colors, FieldRow, Row, Section, TextButton, ToggleRow } from './ui'
import { locale, t, useLang } from '../i18n'
import { Text, TextInput } from './scaled'

const say = (msg: string) => Alert.alert(t('Google Drive'), msg)

/** Setări → Google Drive: conectarea contului și backup-ul automat al clipurilor importante. */
export function DriveSection() {
  useLang()
  const s = useSettings()
  const d = s.drive
  const set = (patch: Partial<DriveSettings>) => updateSettings((x) => ({ ...x, drive: { ...x.drive, ...patch } }))
  const [code, setCode] = useState<DeviceCode | null>(null)
  const codeRef = useRef<DeviceCode | null>(null)
  const [, setRev] = useState(0)
  const [showClient, setShowClient] = useState(false)
  useEffect(() => onDriveBackup(() => setRev((r) => r + 1)), [])
  useEffect(() => () => codeRef.current?.cancel(), [])

  const connected = driveConnected(d)
  const st = driveBackupStatus()
  const builtIn = !d.clientId.trim() && !!driveClient(d).id

  const [busy, setBusy] = useState(false)
  const done = (account: string) =>
    say(t('Conectat{0}. Clipurile importante urcă în folderul IronGate Drive când telefonul e pe Wi-Fi.', { 0: account ? `: ${account}` : '' }))

  const connect = async () => {
    if (nativeGoogle()) {
      setBusy(true)
      try {
        done(await connectGoogleNative())
      } catch (e) {
        if ((e as { code?: string }).code !== 'ERR_GOOGLE_AUTH_CANCELLED' && (e as Error).message !== t('Anulat')) say((e as Error).message)
      } finally {
        setBusy(false)
      }
      return
    }
    try {
      const c = await startDriveLogin()
      codeRef.current = c
      setCode(c)
      void Linking.openURL(c.url).catch(() => {})
      c.done
        .then((account) => {
          setCode(null)
          done(account)
        })
        .catch((e) => {
          setCode(null)
          if ((e as { code?: string }).code !== 'ERR_GOOGLE_AUTH_CANCELLED' && (e as Error).message !== t('Anulat')) say((e as Error).message)
        })
    } catch (e) {
      say((e as Error).message)
    }
  }

  return (
    <Section title={t('Google Drive (backup)')}>
      {connected ? (
        <Row
          label={t('Conectat{0}', { 0: d.account ? `: ${d.account}` : '' })}
          hint={t('Aplicația vede doar folderul IronGate Drive creat de ea, nimic altceva din Drive.')}
        />
      ) : code ? (
        <View style={styles.code}>
          <Text style={styles.codeHint}>{t('Deschide')}{' '}{code.url}{' '}{t('(pe orice telefon sau calculator), intră în contul Google și introdu codul:')}</Text>
          <Text selectable style={styles.codeText}>
            {code.userCode}
          </Text>
          <View style={styles.actions}>
            <TextButton title={t('Deschide pagina')} onPress={() => void Linking.openURL(code.url)} />
            <TextButton title={t('Trimite linkul')} onPress={() => void Share.share({ message: t('{url}  cod: {userCode}', { url: code.url, userCode: code.userCode }) })} />
            <TextButton
              title={t('Anulează')}
              onPress={() => {
                code.cancel()
                setCode(null)
              }}
            />
          </View>
          <Text style={styles.codeHint}>{t('Aplicația așteaptă confirmarea și se conectează singură.')}</Text>
        </View>
      ) : (
        <Row
          label={t('Neconectat')}
          hint={
            driveConfigured(d)
              ? t('Conectează contul Google ca să ai copie a clipurilor de eveniment și coduri QR în raportul zilei. Fără Drive, raportul are doar miniatura, ora și ID-ul clipului.')
              : t('Conectarea cu Google nu e disponibilă în această versiune a aplicației.')
          }
        />
      )}
      <View style={styles.actions}>
        {connected ? (
          <TextButton
            title={t('Deconectează')}
            danger
            onPress={() =>
              Alert.alert(t('Deconectezi Google Drive?'), t('Fișierele deja urcate rămân în Drive. Backup-ul se oprește.'), [
                { text: t('Renunță'), style: 'cancel' },
                {
                  text: t('Deconectează'),
                  style: 'destructive',
                  onPress: () => {
                    disconnectDrive()
                    forgetDriveBackup()
                  },
                },
              ])
            }
          />
        ) : !code ? (
          <TextButton title={busy ? t('Se conectează…') : t('Conectează cu Google')} onPress={() => void connect()} />
        ) : null}
      </View>

      <ToggleRow
        label={t('Backup automat')}
        hint={t('Urcă clipurile de eveniment (Impact) și cele salvate, nu bucla. Doar pe Wi-Fi, doar cu aplicația deschisă și nu în timpul mersului; unul câte unul, impacturile primele.')}
        value={d.autoBackup}
        onChange={(autoBackup) => set({ autoBackup })}
      />
      <ChoiceRow
        label={t('Spațiu maxim pe Drive')}
        hint={t('Peste limită se șterg de pe Drive cele mai vechi copii (doar cele urcate de aplicație). Copiile clipurilor deja șterse de pe telefon nu se ating.')}
        value={d.maxGb}
        options={[
          { value: 2, label: '2 GB' },
          { value: 5, label: '5 GB' },
          { value: 10, label: '10 GB' },
          { value: 50, label: '50 GB' },
          { value: 0, label: t('Fără limită') },
        ]}
        onChange={(maxGb) => set({ maxGb })}
      />
      <ToggleRow
        label={t('Șterge de pe telefon după urcare')}
        hint={t('Doar după ce Drive confirmă aceeași mărime a fișierului. Traseul și datele clipului rămân pe telefon (Călătorii, raport).')}
        value={d.deleteLocal}
        onChange={(deleteLocal) => set({ deleteLocal })}
      />
      <ToggleRow
        label={t('Linkuri deschise fără cont')}
        hint={t('Oprit: codul QR din raport deschide clipul doar în contul tău Google. Pornit: oricine are raportul (sau linkul) poate vedea clipul.')}
        value={d.publicLinks}
        onChange={(publicLinks) => set({ publicLinks })}
      />
      {connected && (
        <>
          <Row
            label={t('Urcate: {uploaded} ({0}){1}', { uploaded: st.uploaded, 0: formatBytes(st.bytes), 1: st.pending ? t(' · în așteptare: {pending}', { pending: st.pending }) : '' })}
            hint={[
              st.running ? t('Se urcă acum: {0}', { 0: st.current ?? '…' }) : null,
              st.lastOkAt ? t('Ultima urcare: {0}', { 0: new Date(st.lastOkAt).toLocaleString(locale()) }) : null,
              st.lastError ? t('Ultima eroare: {lastError}', { lastError: st.lastError }) : null,
            ]
              .filter(Boolean)
              .join('\n') || undefined}
          />
          <View style={styles.actions}>
            <TextButton
              title={t('Urcă acum')}
              onPress={async () => {
                const n = await runDriveBackup({ force: true })
                const after = driveBackupStatus()
                say(n ? t('Urcate: {n}', { n }) : after.lastError ? after.lastError : t('Nimic nou de urcat'))
              }}
            />
          </View>
        </>
      )}

      {DEV_TOOLS && !nativeGoogle() && (
        <TextButton title={showClient ? t('Ascunde clientul OAuth') : t('Client OAuth{0}', { 0: builtIn ? t(' (inclus în aplicație)') : '' })} onPress={() => setShowClient((v) => !v)} />
      )}
      {DEV_TOOLS && !nativeGoogle() && showClient && (
        <>
          <Row
            label={t('Cum se face clientul (o singură dată)')}
            hint={t('console.cloud.google.com → proiect nou → activezi Google Drive API → Ecran de consimțământ OAuth: tip External, apoi Publish (în modul Testing, Google deconectează contul după 7 zile) → Credentials → Create OAuth client ID → tip „TVs and Limited Input devices”. Copiezi aici Client ID și Client secret.')}
          />
          <FieldRow label={t('Client ID')}>
            <TextInput
              value={d.clientId}
              onChangeText={(clientId) => set({ clientId })}
              autoCapitalize="none"
              autoCorrect={false}
              placeholder={builtIn ? t('cel inclus în aplicație') : '…apps.googleusercontent.com'}
              placeholderTextColor={colors.muted}
              style={styles.input}
            />
          </FieldRow>
          <FieldRow label={t('Client secret')}>
            <TextInput
              value={d.clientSecret}
              onChangeText={(clientSecret) => set({ clientSecret })}
              autoCapitalize="none"
              autoCorrect={false}
              secureTextEntry
              placeholder={builtIn ? t('cel inclus în aplicație') : 'GOCSPX-…'}
              placeholderTextColor={colors.muted}
              style={styles.input}
            />
          </FieldRow>
        </>
      )}
    </Section>
  )
}

const styles = StyleSheet.create({
  actions: { flexDirection: 'row', justifyContent: 'flex-end', flexWrap: 'wrap', paddingHorizontal: 6, paddingVertical: 4 },
  code: { paddingHorizontal: 14, paddingVertical: 10, gap: 8 },
  codeHint: { color: colors.muted, fontSize: 13, lineHeight: 18 },
  codeText: { color: colors.text, fontSize: 30, fontWeight: '800', letterSpacing: 3, textAlign: 'center', fontVariant: ['tabular-nums'] },
  input: { color: colors.text, borderBottomWidth: 1, borderBottomColor: colors.border, minWidth: 0, alignSelf: 'stretch', paddingVertical: 4, fontSize: 15 },
})
