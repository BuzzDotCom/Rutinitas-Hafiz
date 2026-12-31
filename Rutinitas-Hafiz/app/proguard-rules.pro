-keepattributes *Annotation*

-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}

-keep class com.rutinitas.hafiz.bridge.RutinitasJsBridge { *; }
-keep class com.rutinitas.hafiz.MainActivity
-keep class com.rutinitas.hafiz.ScreenWakeService
-keep class com.rutinitas.hafiz.TimerAlarmReceiver
-keep class com.rutinitas.hafiz.ScreenWakeReceiver

# QuickJS JNI wrapper
-keepclasseswithmembers class * {
    native <methods>;
}
-keep class com.whl.quickjs.** { *; }
-keepclassmembers class * {
    @com.whl.quickjs.wrapper.JSMethod <methods>;
}
