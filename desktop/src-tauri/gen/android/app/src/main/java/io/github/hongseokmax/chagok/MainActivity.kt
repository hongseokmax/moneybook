package io.github.hongseokmax.chagok

import android.content.ComponentName
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.view.View
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.activity.OnBackPressedCallback
import androidx.activity.enableEdgeToEdge
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat

class MainActivity : TauriActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
    // 위 상태 표시줄, 아래 이동 막대, 글자판이 화면을 덮지 않게 그만큼 비운다.
    // 화면(웹) 쪽 여백은 휴대폰의 WebView 버전에 따라 0 으로 오기도 해서 여기서 처리한다.
    val content = findViewById<View>(android.R.id.content)
    content.setBackgroundColor(ContextCompat.getColor(this, R.color.chagok_bg))
    ViewCompat.setOnApplyWindowInsetsListener(content) { v, insets ->
      val b = insets.getInsets(
        WindowInsetsCompat.Type.systemBars() or
          WindowInsetsCompat.Type.displayCutout() or
          WindowInsetsCompat.Type.ime()
      )
      v.setPadding(b.left, b.top, b.right, b.bottom)
      WindowInsetsCompat.CONSUMED
    }
  }

  // 뒤로 단추: 화면에 열린 창이 있으면 그것부터 닫고, 없으면 앱을 끄지 않고 뒤로 보낸다
  override fun onWebViewCreate(webView: WebView) {
    super.onWebViewCreate(webView)
    webView.addJavascriptInterface(Phone(), "ChagokPhone")
    onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
      override fun handleOnBackPressed() {
        webView.evaluateJavascript("!!(window.chagokBack && window.chagokBack())") { closed ->
          if (closed != "true") moveTaskToBack(true)
        }
      }
    })
  }

  /** 관리 → 카드 알림 자동 입력 화면이 쓴다. 허용 여부를 보고 설정 화면을 여는 것까지만 한다. */
  inner class Phone {
    @JavascriptInterface
    fun canRead() = packageName in NotificationManagerCompat.getEnabledListenerPackages(this@MainActivity)

    @JavascriptInterface
    fun appName(pkg: String) = CardAlertListener.appName(this@MainActivity, pkg)

    @JavascriptInterface
    fun openSettings() = runOnUiThread {
      val all = Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS)
      val mine = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R)
        Intent(Settings.ACTION_NOTIFICATION_LISTENER_DETAIL_SETTINGS).putExtra(
          Settings.EXTRA_NOTIFICATION_LISTENER_COMPONENT_NAME,
          ComponentName(this@MainActivity, CardAlertListener::class.java).flattenToString()
        ) else all
      runCatching { startActivity(mine) }.recoverCatching { startActivity(all) }
    }
  }
}
