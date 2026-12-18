package expo.modules.dashcamstorage

/** Limba mesajelor native (erori, notificări), setată din JS cu setLanguage(). Engleza e implicită. */
object L {
  @Volatile var en: Boolean = true
  fun tr(ro: String, en: String): String = if (this.en) en else ro
}
