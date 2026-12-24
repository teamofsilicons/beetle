# kotlinx.serialization: keep generated serializers for the wire models.
-keepattributes *Annotation*, InnerClasses, Signature, EnclosingMethod
-keepclassmembers @kotlinx.serialization.Serializable class com.teamofsilicons.beetle.** {
    *** Companion;
    *** INSTANCE;
    kotlinx.serialization.KSerializer serializer(...);
}
-keepclasseswithmembers class com.teamofsilicons.beetle.** {
    kotlinx.serialization.KSerializer serializer(...);
}
-if @kotlinx.serialization.Serializable class com.teamofsilicons.beetle.**
-keepclassmembers class <1>$Companion {
    kotlinx.serialization.KSerializer serializer(...);
}

# LiveKit and its bundled WebRTC are reached through JNI and reflection.
-keep class livekit.org.webrtc.** { *; }
-keep class io.livekit.android.** { *; }
-keep class livekit.** { *; }
-dontwarn org.slf4j.**
-dontwarn com.google.errorprone.annotations.**
-dontwarn javax.annotation.**

# Firebase is set up by hand (no google-services plugin); nothing of it is reached by reflection here.
-dontwarn com.google.firebase.**

# WorkManager keeps its jobs in a Room database, which Room makes by reflection: keep the generated
# databases' constructors (R8 removed WorkDatabase_Impl.<init>, and the release build crashed on start).
-keep class * extends androidx.room.RoomDatabase { <init>(); }

# Glance makes a widget's ActionCallbacks by reflection, from their names (actionRunCallback<…>): keep
# their constructors (R8 removed WidgetTap.<init>, and taps on silicons' widgets did nothing).
-keep class * implements androidx.glance.appwidget.action.ActionCallback { <init>(); }
