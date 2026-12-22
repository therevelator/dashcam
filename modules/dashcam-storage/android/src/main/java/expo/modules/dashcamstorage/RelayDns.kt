package expo.modules.dashcamstorage

import okhttp3.Dns
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.InetAddress
import java.net.URL
import java.net.URLEncoder
import java.net.UnknownHostException

/**
 * Adresa relay-ului când DNS-ul rețelei nu o știe: un subdomeniu workers.dev nou ajunge greu la unele
 * servere, iar altele (operator, DNS privat, filtre) îl blochează. Întrebăm direct 1.1.1.1, prin HTTPS.
 */
object RelayDns : Dns {
  /** înlocuit doar de testele de pe desktop */
  @Volatile var resolver = "https://1.1.1.1/dns-query"

  override fun lookup(hostname: String): List<InetAddress> =
    try {
      Dns.SYSTEM.lookup(hostname)
    } catch (e: UnknownHostException) {
      overHttps(hostname).ifEmpty { throw e }
    }

  private fun overHttps(hostname: String): List<InetAddress> =
    try {
      val c = URL("$resolver?type=A&name=" + URLEncoder.encode(hostname, "UTF-8")).openConnection() as HttpURLConnection
      c.connectTimeout = 5_000
      c.readTimeout = 5_000
      c.setRequestProperty("accept", "application/dns-json")
      try {
        val answers = JSONObject(c.inputStream.bufferedReader().readText()).optJSONArray("Answer")
        (0 until (answers?.length() ?: 0))
          .map { answers!!.getJSONObject(it) }
          .filter { it.optInt("type") == 1 }
          // adresă numerică: getByName nu mai întreabă DNS-ul
          .map { InetAddress.getByAddress(hostname, InetAddress.getByName(it.getString("data")).address) }
      } finally {
        c.disconnect()
      }
    } catch (_: Exception) {
      emptyList()
    }
}
