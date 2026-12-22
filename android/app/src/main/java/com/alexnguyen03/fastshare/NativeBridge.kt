package com.alexnguyen03.fastshare

/** Calls into the Rust core directly so "Send" from the capture bubble never has to start an Activity. */
object NativeBridge {
  init {
    System.loadLibrary("fast_share")
  }

  /**
   * Sends whatever is in the inbox to [pcId] (or the default computer when null).
   * Returns a JSON string: `{"ok":true}` or `{"ok":false,"code":"no-host"|"internal"|...}`.
   */
  @JvmStatic
  external fun sendInbox(dataDir: String, pcId: String?): String
}
