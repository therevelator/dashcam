import { useEffect, useRef, useState } from 'react'
import { Alert, Linking, Share, StyleSheet, Text, TextInput, View } from 'react-native'
import { driveBackupStatus, forgetDriveBackup, onDriveBackup, runDriveBackup } from '../lib/driveBackup'
import { connectGoogleNative, type DeviceCode, disconnectDrive, driveClient, driveConfigured, driveConnected, nativeGoogle, startDriveLogin } from '../lib/gdrive'
import { DEV_TOOLS } from '../lib/device'
import { formatBytes } from '../lib/storage'
import { type DriveSettings, updateSettings, useSettings } from '../lib/settings'
import { ChoiceRow, colors, FieldRow, Row, Section, TextButton, ToggleRow } from './ui'

const say = (msg: string) => Alert.alert('Google Drive', msg)

/** Setări → Google Drive: conectarea contului și backup-ul automat al clipurilor importante. */
export function DriveSection() {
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
    say(`Conectat${account ? `: ${account}` : ''}. Clipurile importante urcă în folderul DashCam când telefonul e pe Wi-Fi.`)

  const connect = async () => {
    if (nativeGoogle()) {
      setBusy(true)
      try {
        done(await connectGoogleNative())
      } catch (e) {
        if ((e as Error).message !== 'Anulat') say((e as Error).message)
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
          if ((e as Error).message !== 'Anulat') say((e as Error).message)
        })
    } catch (e) {
      say((e as Error).message)
    }
  }

  return (
    <Section title="Google Drive (backup)">
      {connected ? (
        <Row
          label={`Conectat${d.account ? `: ${d.account}` : ''}`}
          hint="Aplicația vede doar folderul DashCam creat de ea, nimic altceva din Drive."
        />
      ) : code ? (
        <View style={styles.code}>
          <Text style={styles.codeHint}>Deschide {code.url} (pe orice telefon sau calculator), intră în contul Google și introdu codul:</Text>
          <Text selectable style={styles.codeText}>
            {code.userCode}
          </Text>
          <View style={styles.actions}>
            <TextButton title="Deschide pagina" onPress={() => void Linking.openURL(code.url)} />
            <TextButton title="Trimite linkul" onPress={() => void Share.share({ message: `${code.url}  cod: ${code.userCode}` })} />
            <TextButton
              title="Anulează"
              onPress={() => {
                code.cancel()
                setCode(null)
              }}
            />
          </View>
          <Text style={styles.codeHint}>Aplicația așteaptă confirmarea și se conectează singură.</Text>
        </View>
      ) : (
        <Row
          label="Neconectat"
          hint={
            driveConfigured(d)
              ? 'Conectează contul Google ca să ai copie a clipurilor de eveniment și coduri QR în raportul zilei. Fără Drive, raportul are doar miniatura, ora și ID-ul clipului.'
              : 'Conectarea cu Google nu e disponibilă în această versiune a aplicației.'
          }
        />
      )}
      <View style={styles.actions}>
        {connected ? (
          <TextButton
            title="Deconectează"
            danger
            onPress={() =>
              Alert.alert('Deconectezi Google Drive?', 'Fișierele deja urcate rămân în Drive. Backup-ul se oprește.', [
                { text: 'Renunță', style: 'cancel' },
                {
                  text: 'Deconectează',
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
          <TextButton title={busy ? 'Se conectează…' : 'Conectează cu Google'} onPress={() => void connect()} />
        ) : null}
      </View>

      <ToggleRow
        label="Backup automat"
        hint="Urcă clipurile de eveniment (Impact) și cele salvate, nu bucla. Doar pe Wi-Fi, doar cu aplicația deschisă și nu în timpul mersului; unul câte unul, impacturile primele."
        value={d.autoBackup}
        onChange={(autoBackup) => set({ autoBackup })}
      />
      <ChoiceRow
        label="Spațiu maxim pe Drive"
        hint="Peste limită se șterg de pe Drive cele mai vechi copii (doar cele urcate de aplicație). Copiile clipurilor deja șterse de pe telefon nu se ating."
        value={d.maxGb}
        options={[
          { value: 2, label: '2 GB' },
          { value: 5, label: '5 GB' },
          { value: 10, label: '10 GB' },
          { value: 50, label: '50 GB' },
          { value: 0, label: 'Fără limită' },
        ]}
        onChange={(maxGb) => set({ maxGb })}
      />
      <ToggleRow
        label="Șterge de pe telefon după urcare"
        hint="Doar după ce Drive confirmă aceeași mărime a fișierului. Traseul și datele clipului rămân pe telefon (Călătorii, raport)."
        value={d.deleteLocal}
        onChange={(deleteLocal) => set({ deleteLocal })}
      />
      <ToggleRow
        label="Linkuri deschise fără cont"
        hint="Oprit: codul QR din raport deschide clipul doar în contul tău Google. Pornit: oricine are raportul (sau linkul) poate vedea clipul."
        value={d.publicLinks}
        onChange={(publicLinks) => set({ publicLinks })}
      />
      {connected && (
        <>
          <Row
            label={`Urcate: ${st.uploaded} (${formatBytes(st.bytes)})${st.pending ? ` · în așteptare: ${st.pending}` : ''}`}
            hint={[
              st.running ? `Se urcă acum: ${st.current ?? '…'}` : null,
              st.lastOkAt ? `Ultima urcare: ${new Date(st.lastOkAt).toLocaleString('ro-RO')}` : null,
              st.lastError ? `Ultima eroare: ${st.lastError}` : null,
            ]
              .filter(Boolean)
              .join('\n') || undefined}
          />
          <View style={styles.actions}>
            <TextButton
              title="Urcă acum"
              onPress={async () => {
                const n = await runDriveBackup({ force: true })
                const after = driveBackupStatus()
                say(n ? `Urcate: ${n}` : after.lastError ? after.lastError : 'Nimic nou de urcat')
              }}
            />
          </View>
        </>
      )}

      {DEV_TOOLS && !nativeGoogle() && (
        <TextButton title={showClient ? 'Ascunde clientul OAuth' : `Client OAuth${builtIn ? ' (inclus în aplicație)' : ''}`} onPress={() => setShowClient((v) => !v)} />
      )}
      {DEV_TOOLS && !nativeGoogle() && showClient && (
        <>
          <Row
            label="Cum se face clientul (o singură dată)"
            hint="console.cloud.google.com → proiect nou → activezi Google Drive API → Ecran de consimțământ OAuth: tip External, apoi Publish (în modul Testing, Google deconectează contul după 7 zile) → Credentials → Create OAuth client ID → tip „TVs and Limited Input devices”. Copiezi aici Client ID și Client secret."
          />
          <FieldRow label="Client ID">
            <TextInput
              value={d.clientId}
              onChangeText={(clientId) => set({ clientId })}
              autoCapitalize="none"
              autoCorrect={false}
              placeholder={builtIn ? 'cel inclus în aplicație' : '…apps.googleusercontent.com'}
              placeholderTextColor={colors.muted}
              style={styles.input}
            />
          </FieldRow>
          <FieldRow label="Client secret">
            <TextInput
              value={d.clientSecret}
              onChangeText={(clientSecret) => set({ clientSecret })}
              autoCapitalize="none"
              autoCorrect={false}
              secureTextEntry
              placeholder={builtIn ? 'cel inclus în aplicație' : 'GOCSPX-…'}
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
