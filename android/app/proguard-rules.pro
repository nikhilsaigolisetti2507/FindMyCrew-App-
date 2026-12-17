# Add project specific ProGuard rules here.
# By default, the flags in this file are appended to flags specified
# in /usr/local/Cellar/android-sdk/24.3.3/tools/proguard/proguard-android.txt
# You can edit the include path and order by changing the proguardFiles
# directive in build.gradle.
#
# For more details, see
#   http://developer.android.com/guide/developing/tools/proguard.html

# react-native-reanimated
-keep class com.swmansion.reanimated.** { *; }
-keep class com.facebook.react.turbomodule.** { *; }

# FindMyCrew Phase 7/8 native background tracking service, media saver, map tile WebView, WorkManager, BootReceiver & RN bridge
-keep class com.findmycrew.app.location.** { *; }
-keep class com.findmycrew.app.media.** { *; }
-keep class com.findmycrew.app.map.** { *; }
-keepattributes JavascriptInterface
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}
-keepclassmembers class com.findmycrew.app.location.FindMyCrewLocationModule {
    @com.facebook.react.bridge.ReactMethod public *;
}
-keepclassmembers class com.findmycrew.app.media.FindMyCrewMediaModule {
    @com.facebook.react.bridge.ReactMethod public *;
}

# Room / WorkManager / AndroidX Startup R8 full-mode keep rules
# Fixes startup crash: androidx.room:room-runtime:2.5.0 consumer rules omit <init>(),
# causing R8 full mode to strip WorkDatabase_Impl.<init>() needed reflectively by Room.
-keep class androidx.startup.InitializationProvider { *; }
-keep class * implements androidx.startup.Initializer { <init>(); }
-keep class androidx.work.WorkManagerInitializer { *; }
-keep class androidx.work.impl.WorkDatabase { *; }
-keep class androidx.work.impl.WorkDatabase$* { *; }
-keep class androidx.work.impl.WorkDatabase_Impl { *; }
-keep class androidx.work.impl.WorkDatabase_AutoMigration_* { *; }
-keep class * extends androidx.room.RoomDatabase {
    public <init>();
}
-keep class androidx.room.Room { *; }
-keep class * extends androidx.room.migration.AutoMigrationSpec { <init>(); }
-keep class * extends androidx.room.migration.Migration { <init>(...); }
-keep class * extends androidx.work.ListenableWorker {
    public <init>(android.content.Context, androidx.work.WorkerParameters);
}
-keep class androidx.work.WorkerParameters { *; }
-keep class * extends androidx.room.RoomOpenHelper$Delegate { *; }
-keep class androidx.sqlite.** { *; }

# Add any project specific keep options here:
