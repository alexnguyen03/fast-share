package com.alexnguyen03.fastshare

/** Calls into the Rust core directly so "Send" from the capture bubble never has to start an Activity. */
object NativeBridge {
  init {
    System.loadLibrary("fast_share")
  }

  /**
   * Sends whatever is in the inbox to [pcId], or to the computer the phone UI last sent to
   * when it is null. Returns a JSON string:
   * `{"ok":true,"receipt":"copied|stored|received","pcId":...,"pcName":...}` or
   * `{"ok":false,"code":"no-host"|"no-inbox"|"not-trusted"|"expired"|"busy"|"too-large"|"invalid"|"unreachable"|"relay-..."|"internal"}`.
   * The inbox is cleared only when `ok` is true; every failure leaves the files for the editor.
   */
  @JvmStatic
  external fun sendInbox(dataDir: String, pcId: String?): String
}
