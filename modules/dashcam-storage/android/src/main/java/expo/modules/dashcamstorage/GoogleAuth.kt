package expo.modules.dashcamstorage

import android.app.Activity
import android.content.Intent
import com.google.android.gms.auth.api.identity.AuthorizationRequest
import com.google.android.gms.auth.api.identity.AuthorizationResult
import com.google.android.gms.auth.api.identity.Identity
import com.google.android.gms.common.api.ApiException
import com.google.android.gms.common.api.Scope
import expo.modules.kotlin.Promise

/**
 * „Conectează cu Google” pentru Drive, nativ (Google Identity Services, AuthorizationClient).
 * Fără client ID în aplicație: Google recunoaște aplicația după pachet + amprenta SHA-1 a semnăturii
 * (clientul Android din Google Cloud). Primim direct un token de acces pentru scope-ul drive.file;
 * când expiră, cerem altul fără ecran (authorize silențios), cât timp utilizatorul nu a revocat accesul.
 */
object GoogleAuth {
  const val REQUEST_CODE = 47021
  private const val DRIVE_FILE = "https://www.googleapis.com/auth/drive.file"
  private var pending: Promise? = null

  private fun request() = AuthorizationRequest.builder().setRequestedScopes(listOf(Scope(DRIVE_FILE))).build()

  private fun resultMap(r: AuthorizationResult): Map<String, Any?> {
    val email = try {
      @Suppress("DEPRECATION")
      r.toGoogleSignInAccount()?.email
    } catch (_: Throwable) {
      null
    }
    return mapOf("accessToken" to r.accessToken, "email" to email)
  }

  /** interactive=false: doar dacă accesul a fost deja dat (null = trebuie apăsat butonul) */
  fun authorize(activity: Activity?, context: android.content.Context, interactive: Boolean, promise: Promise) {
    val client = if (activity != null) Identity.getAuthorizationClient(activity) else Identity.getAuthorizationClient(context)
    client.authorize(request())
      .addOnSuccessListener { r ->
        if (!r.hasResolution()) {
          promise.resolve(resultMap(r))
          return@addOnSuccessListener
        }
        val pi = r.pendingIntent
        if (!interactive || activity == null || pi == null) {
          promise.resolve(null)
          return@addOnSuccessListener
        }
        pending?.reject("ERR_GOOGLE_AUTH", L.tr("Înlocuit de o cerere nouă", "Replaced by a new request"), null)
        pending = promise
        try {
          activity.startIntentSenderForResult(pi.intentSender, REQUEST_CODE, null, 0, 0, 0, null)
        } catch (e: Throwable) {
          pending = null
          promise.reject("ERR_GOOGLE_AUTH", L.tr("Ecranul Google nu a pornit: ${e.message}", "The Google screen didn't open: ${e.message}"), e)
        }
      }
      .addOnFailureListener { e ->
        val code = (e as? ApiException)?.statusCode
        // 10 = DEVELOPER_ERROR: clientul Android din Google Cloud lipsește sau are alt pachet / SHA-1
        val why = if (code == 10) L.tr("aplicația nu e înregistrată în Google Cloud (pachet / SHA-1)", "the app is not registered in Google Cloud (package / SHA-1)") else (e.message ?: L.tr("eroare necunoscută", "unknown error"))
        promise.reject("ERR_GOOGLE_AUTH", L.tr("Google a refuzat conectarea: $why", "Google refused the sign-in: $why"), e)
      }
  }

  fun onActivityResult(activity: Activity, requestCode: Int, resultCode: Int, data: Intent?) {
    if (requestCode != REQUEST_CODE) return
    val p = pending ?: return
    pending = null
    if (resultCode != Activity.RESULT_OK) {
      p.reject("ERR_GOOGLE_AUTH_CANCELLED", L.tr("Anulat", "Cancelled"), null)
      return
    }
    try {
      val r = Identity.getAuthorizationClient(activity).getAuthorizationResultFromIntent(data)
      p.resolve(resultMap(r))
    } catch (e: Throwable) {
      p.reject("ERR_GOOGLE_AUTH", L.tr("Conectarea nu a mers: ${e.message}", "Sign-in failed: ${e.message}"), e)
    }
  }
}
