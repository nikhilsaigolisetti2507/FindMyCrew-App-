package com.findmycrew.app.location

import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.uimanager.ViewManager
import com.findmycrew.app.map.FindMyCrewTileMapViewManager
import com.findmycrew.app.media.FindMyCrewMediaModule

class FindMyCrewLocationPackage : ReactPackage {
    override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> =
        listOf(
            FindMyCrewLocationModule(reactContext),
            FindMyCrewMediaModule(reactContext)
        )

    override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<*, *>> =
        listOf(FindMyCrewTileMapViewManager())
}
