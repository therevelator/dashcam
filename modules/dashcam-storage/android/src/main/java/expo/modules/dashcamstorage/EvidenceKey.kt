package expo.modules.dashcamstorage

import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyInfo
import android.security.keystore.KeyProperties
import android.util.Base64
import java.security.KeyFactory
import java.security.KeyPairGenerator
import java.security.KeyStore
import java.security.MessageDigest
import java.security.PrivateKey
import java.security.Signature
import java.security.spec.ECGenParameterSpec

/**
 * Cheia cu care telefonul semnează lanțul de amprente și pachetul de probă: ECDSA P-256, făcută în
 * Android Keystore. Partea privată nu poate ieși din telefon (nici din aplicație). Certificatele de
 * atestare spun, semnat de producător, că e chiar o cheie din cipul telefonului.
 */
object EvidenceKey {
  private const val ALIAS = "dashcam_evidence_v1"
  private const val STORE = "AndroidKeyStore"

  private fun store() = KeyStore.getInstance(STORE).apply { load(null) }

  private fun generate(strongBox: Boolean, attest: Boolean) {
    val spec = KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_SIGN)
      .setAlgorithmParameterSpec(ECGenParameterSpec("secp256r1"))
      .setDigests(KeyProperties.DIGEST_SHA256)
    if (attest) spec.setAttestationChallenge("IronGate Drive evidence v1".toByteArray())
    if (strongBox && Build.VERSION.SDK_INT >= 28) spec.setIsStrongBoxBacked(true)
    KeyPairGenerator.getInstance(KeyProperties.KEY_ALGORITHM_EC, STORE).run {
      initialize(spec.build())
      generateKeyPair()
    }
  }

  @Synchronized
  private fun key(ctx: Context): PrivateKey {
    (store().getKey(ALIAS, null) as? PrivateKey)?.let { return it }
    val sb = Build.VERSION.SDK_INT >= 28 && ctx.packageManager.hasSystemFeature(PackageManager.FEATURE_STRONGBOX_KEYSTORE)
    // cipul separat, apoi zona sigură a procesorului, apoi fără atestare (unele telefoane nu o au)
    var last: Throwable? = null
    for ((strong, attest) in listOf(true to true, false to true, false to false)) {
      if (strong && !sb) continue
      try {
        generate(strong, attest)
        return store().getKey(ALIAS, null) as PrivateKey
      } catch (e: Throwable) {
        last = e
      }
    }
    throw last ?: IllegalStateException("keystore")
  }

  private fun hardware(k: PrivateKey): Boolean = try {
    val info = KeyFactory.getInstance(k.algorithm, STORE).getKeySpec(k, KeyInfo::class.java)
    if (Build.VERSION.SDK_INT >= 31) info.securityLevel != KeyProperties.SECURITY_LEVEL_SOFTWARE && info.securityLevel != KeyProperties.SECURITY_LEVEL_UNKNOWN
    else @Suppress("DEPRECATION") info.isInsideSecureHardware
  } catch (_: Throwable) {
    false
  }

  private fun b64(b: ByteArray) = Base64.encodeToString(b, Base64.NO_WRAP)

  fun info(ctx: Context): Map<String, Any> {
    val k = key(ctx)
    val chain = store().getCertificateChain(ALIAS).orEmpty()
    // X.509 SubjectPublicKeyInfo, exact ce citesc openssl și verify.js
    val spki = chain.first().publicKey.encoded
    val id = MessageDigest.getInstance("SHA-256").digest(spki).joinToString("") { "%02x".format(it) }.take(16)
    return mapOf(
      "id" to id,
      "publicKey" to b64(spki),
      "hardware" to hardware(k),
      // un singur certificat = semnat de el însuși: nu atestă nimic
      "certs" to if (chain.size > 1) chain.map { b64(it.encoded) } else emptyList()
    )
  }

  /** Semnătura (DER, base64) peste textul UTF-8; SHA-256 îl face Keystore. */
  fun sign(ctx: Context, text: String): String {
    val s = Signature.getInstance("SHA256withECDSA")
    s.initSign(key(ctx))
    s.update(text.toByteArray(Charsets.UTF_8))
    return b64(s.sign())
  }
}
