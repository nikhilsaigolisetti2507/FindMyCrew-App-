package com.findmycrew.app.map

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Color
import android.net.Uri
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import android.webkit.JavascriptInterface
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.annotation.Keep
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.WritableMap
import com.facebook.react.uimanager.SimpleViewManager
import com.facebook.react.uimanager.ThemedReactContext
import com.facebook.react.uimanager.UIManagerHelper
import com.facebook.react.uimanager.annotations.ReactProp
import com.facebook.react.uimanager.events.Event
import org.json.JSONObject

private const val MAP_ASSET_URL = "file:///android_asset/map/index.html"
private const val TAG_PENDING_STATE = 0x7F0A0001
private const val TAG_PENDING_CMD = 0x7F0A0002
private const val TAG_PAGE_READY = 0x7F0A0003

@Keep
class FindMyCrewMapWebView(context: Context) : WebView(context) {
    override fun onTouchEvent(event: MotionEvent?): Boolean {
        when (event?.actionMasked) {
            MotionEvent.ACTION_DOWN, MotionEvent.ACTION_POINTER_DOWN ->
                parent?.requestDisallowInterceptTouchEvent(true)
            MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL ->
                parent?.requestDisallowInterceptTouchEvent(false)
        }
        return super.onTouchEvent(event)
    }
}

private class FindMyCrewMapEvent(
    surfaceId: Int,
    viewTag: Int,
    private val data: WritableMap
) : Event<FindMyCrewMapEvent>(surfaceId, viewTag) {
    override fun getEventName(): String = "topMapEvent"
    override fun getEventData(): WritableMap = data
}

@Keep
class FindMyCrewTileMapViewManager : SimpleViewManager<FindMyCrewMapWebView>() {
    override fun getName(): String = "FindMyCrewTileMapView"

    @SuppressLint("SetJavaScriptEnabled", "JavascriptInterface")
    override fun createViewInstance(reactContext: ThemedReactContext): FindMyCrewMapWebView {
        val webView = FindMyCrewMapWebView(reactContext).apply {
            layoutParams = ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
            setBackgroundColor(Color.parseColor("#161719"))
            setLayerType(View.LAYER_TYPE_HARDWARE, null)
            isHorizontalScrollBarEnabled = false
            isVerticalScrollBarEnabled = false
            overScrollMode = View.OVER_SCROLL_NEVER
            setTag(TAG_PAGE_READY, false)

            settings.apply {
                javaScriptEnabled = true
                domStorageEnabled = true
                allowFileAccess = true
                allowFileAccessFromFileURLs = false
                allowUniversalAccessFromFileURLs = false
                mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
                cacheMode = WebSettings.LOAD_DEFAULT
                builtInZoomControls = false
                displayZoomControls = false
                setSupportZoom(false)
                useWideViewPort = false
                loadWithOverviewMode = false
            }

            webChromeClient = WebChromeClient()
            webViewClient = object : WebViewClient() {
                override fun shouldOverrideUrlLoading(
                    view: WebView?,
                    request: WebResourceRequest?
                ): Boolean {
                    val uri: Uri = request?.url ?: return true
                    return uri.toString() != MAP_ASSET_URL
                }

                override fun onPageFinished(view: WebView?, url: String?) {
                    super.onPageFinished(view, url)
                    val mapView = view ?: return
                    mapView.setTag(TAG_PAGE_READY, true)
                    val pendingState = mapView.getTag(TAG_PENDING_STATE) as? String
                    if (!pendingState.isNullOrEmpty()) {
                        dispatchJs(mapView, "__findmycrewUpdateState", pendingState)
                    }
                    val pendingCmd = mapView.getTag(TAG_PENDING_CMD) as? String
                    if (!pendingCmd.isNullOrEmpty()) {
                        dispatchJs(mapView, "__findmycrewRunCommand", pendingCmd)
                    }
                }
            }
        }

        webView.addJavascriptInterface(
            MapJavascriptBridge(reactContext, webView),
            "AndroidBridge"
        )
        webView.loadUrl(MAP_ASSET_URL)
        return webView
    }

    @ReactProp(name = "mapStateJson")
    fun setMapStateJson(view: FindMyCrewMapWebView, json: String?) {
        val safe = json ?: return
        view.setTag(TAG_PENDING_STATE, safe)
        if (view.getTag(TAG_PAGE_READY) == true) {
            dispatchJs(view, "__findmycrewUpdateState", safe)
        }
    }

    @ReactProp(name = "cameraCommandJson")
    fun setCameraCommandJson(view: FindMyCrewMapWebView, json: String?) {
        val safe = json ?: return
        view.setTag(TAG_PENDING_CMD, safe)
        if (view.getTag(TAG_PAGE_READY) == true) {
            dispatchJs(view, "__findmycrewRunCommand", safe)
        }
    }

    override fun getExportedCustomDirectEventTypeConstants(): MutableMap<String, Any> =
        mutableMapOf(
            "topMapEvent" to mapOf("registrationName" to "onMapEvent")
        )

    private fun dispatchJs(view: WebView, fnName: String, rawJson: String) {
        val quoted = JSONObject.quote(rawJson)
        view.post {
            view.evaluateJavascript("window.$fnName && window.$fnName($quoted);", null)
        }
    }

    @Keep
    private class MapJavascriptBridge(
        private val reactContext: ThemedReactContext,
        private val webView: FindMyCrewMapWebView
    ) {
        @Keep
        @JavascriptInterface
        fun postEvent(rawJson: String?) {
            if (rawJson.isNullOrBlank()) return
            webView.post {
                val parsed = runCatching { JSONObject(rawJson) }.getOrNull() ?: return@post
                val map = Arguments.createMap().apply {
                    putString("type", parsed.optString("type", ""))
                    if (parsed.has("userId") && !parsed.isNull("userId")) {
                        putString("userId", parsed.optString("userId"))
                    }
                    if (parsed.has("warning") && !parsed.isNull("warning")) {
                        putBoolean("warning", parsed.optBoolean("warning", false))
                    }
                    if (parsed.has("loading") && !parsed.isNull("loading")) {
                        putBoolean("loading", parsed.optBoolean("loading", false))
                    }
                    if (parsed.has("routeIndex") && !parsed.isNull("routeIndex")) {
                        putInt("routeIndex", parsed.optInt("routeIndex", 0))
                    }
                    if (parsed.has("bearing") && !parsed.isNull("bearing")) {
                        putDouble("bearing", parsed.optDouble("bearing", 0.0))
                    }
                    if (parsed.has("pitch") && !parsed.isNull("pitch")) {
                        putDouble("pitch", parsed.optDouble("pitch", 0.0))
                    }
                    if (parsed.has("memberIds") && !parsed.isNull("memberIds")) {
                        val arr = parsed.optJSONArray("memberIds")
                        if (arr != null) {
                            val ids = Arguments.createArray()
                            for (i in 0 until arr.length()) {
                                arr.optString(i)?.takeIf { it.isNotBlank() }?.let { ids.pushString(it) }
                            }
                            putArray("memberIds", ids)
                        }
                    }
                }
                val surfaceId = UIManagerHelper.getSurfaceId(reactContext)
                val dispatcher = UIManagerHelper.getEventDispatcher(reactContext)
                dispatcher?.dispatchEvent(FindMyCrewMapEvent(surfaceId, webView.id, map))
            }
        }
    }
}
