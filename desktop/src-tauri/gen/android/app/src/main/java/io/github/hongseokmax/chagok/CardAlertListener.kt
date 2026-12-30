package io.github.hongseokmax.chagok

import android.app.Notification
import android.content.ComponentName
import android.content.Context
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import android.util.Log
import org.json.JSONObject
import java.io.File
import java.security.MessageDigest

/**
 * 카드 결제로 보이는 알림만 휴대폰 안의 파일로 담는다. 인터넷으로 보내지 않는다.
 * 금액·가게를 읽고 거르는 일은 화면 쪽(cards.js)이 한다. 여기서는 결제 글이 아닌 것을 남기지 않는 데까지만 한다.
 */
class CardAlertListener : NotificationListenerService() {
  // 차곡이 잠깐 꺼져 있던 동안 온 알림도 아직 떠 있으면 담는다. 처음 허용하기 전에 온 것은 담지 않는다.
  override fun onListenerConnected() {
    val prefs = getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    val since = prefs.getLong("since", 0L)
    if (since == 0L) prefs.edit().putLong("since", System.currentTimeMillis()).apply()
    else runCatching { activeNotifications?.filter { it.postTime >= since }?.forEach(::keep) }.onFailure(::failed)
  }

  override fun onListenerDisconnected() {
    runCatching { requestRebind(ComponentName(this, CardAlertListener::class.java)) }
  }

  override fun onNotificationPosted(sbn: StatusBarNotification?) {
    if (sbn != null) keep(sbn)
  }

  private fun keep(sbn: StatusBarNotification) {
    runCatching { store(sbn) }.onFailure(::failed)
  }

  // 알림 글은 기록에 남기지 않는다. 무엇이 잘못됐는지만 남긴다
  private fun failed(e: Throwable) {
    Log.w("CardAlert", "알림을 담지 못했습니다: ${e.javaClass.name} ${e.stackTrace.firstOrNull()}")
  }

  @Synchronized
  private fun store(sbn: StatusBarNotification) {
    if (sbn.packageName == packageName) return
    val n = sbn.notification ?: return
    if (n.flags and (Notification.FLAG_GROUP_SUMMARY or Notification.FLAG_ONGOING_EVENT) != 0) return
    val dir = folder(this)
    if (File(dir, "off.txt").let { it.exists() && sbn.packageName in it.readLines() }) return

    val x = n.extras
    val body = (x.getCharSequence(Notification.EXTRA_BIG_TEXT) ?: x.getCharSequence(Notification.EXTRA_TEXT) ?: "").toString()
    val text = listOf(x.getCharSequence(Notification.EXTRA_TITLE)?.toString() ?: "", body)
      .filter { it.isNotBlank() }.joinToString("\n").take(1000)
    if (!looksPaid(sbn.packageName, text)) return

    // 같은 알림이 다시 떠도 한 번만 담는다
    val id = MessageDigest.getInstance("SHA-256").digest("${sbn.key}|${sbn.postTime}|$text".toByteArray())
      .take(16).joinToString("") { "%02x".format(it) }
    val prefs = getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    val seen = (prefs.getString("seen", "") ?: "").split(",").filter { it.isNotEmpty() }
    if (id in seen) return
    dir.mkdirs()
    if ((dir.list()?.size ?: 0) > 500) return
    val data = JSONObject().put("pkg", sbn.packageName).put("label", appName(this, sbn.packageName))
      .put("text", text).put("at", sbn.postTime).toString()
    // 쓰다 만 파일을 화면이 읽지 않게 다 쓴 다음 이름을 바꾼다
    val draft = File(dir, "$id.tmp")
    draft.writeText(data)
    if (draft.renameTo(File(dir, "$id.json"))) {
      prefs.edit().putString("seen", (seen + id).takeLast(300).joinToString(",")).apply()
    }
  }

  companion object {
    private const val PREFS = "card-alerts"
    private val AMOUNT = Regex("\\d\\s*원|USD|EUR|JPY|CNY|GBP|[$€¥]|달러")
    private val PAID = Regex("승인|결제|취소|사용|이용")
    private val CHAT = Regex("talk|mms|messag|sms", RegexOption.IGNORE_CASE)
    private val CLOCK = Regex("\\d{1,2}:\\d{2}|\\d{1,2}시\\s*\\d{1,2}분")

    fun looksPaid(pkg: String, text: String): Boolean {
      if (!AMOUNT.containsMatchIn(text) || !PAID.containsMatchIn(text)) return false
      // 문자·카톡은 개인 대화도 함께 오므로 승인 글이나 시각이 적힌 글만 본다
      return !CHAT.containsMatchIn(pkg) || text.contains("승인") || CLOCK.containsMatchIn(text)
    }

    /** src/alerts.rs 의 app_data_dir 와 같은 곳 */
    fun folder(context: Context) = File(context.dataDir, "card-alerts")

    fun appName(context: Context, pkg: String): String = runCatching {
      context.packageManager.run { getApplicationLabel(getApplicationInfo(pkg, 0)).toString() }
    }.getOrDefault(pkg)
  }
}
