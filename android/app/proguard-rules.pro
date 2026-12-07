# R8 rules for the release build (minifyEnabled true, see build.gradle).
#
# Capacitor (node_modules/@capacitor/android/capacitor/proguard-rules.pro) already ships consumer
# rules that keep @CapacitorPlugin classes, @PluginMethod methods, callback methods and the
# annotation types read by reflection; AGP's proguard-android-optimize.txt keeps
# @JavascriptInterface methods (the WebView bridge). Google libraries (Firebase, Play services,
# AndroidX, AdMob) carry their own consumer rules inside their AARs.
#
# The rules below are a deliberate extra guard: the bridge finds plugins by class name
# (capacitor.plugins.json) and calls their methods by name from JavaScript, and this build could not
# be exercised on a device before merging. Keeping these packages whole costs little (they are a
# tiny share of the dex; AndroidX/Firebase/Play services code is still obfuscated).

# Capacitor bridge, built-in plugins and Cordova compatibility layer.
-keep class com.getcapacitor.** { *; }
-keep interface com.getcapacitor.** { *; }
-keep class org.apache.cordova.** { *; }

# Capacitor plugins used by this app (package names of their Android sources).
-keep class com.capacitorjs.plugins.** { *; }
-keep class com.getcapacitor.community.** { *; }
-keep class io.capawesome.capacitorjs.plugins.** { *; }

# Keep line numbers so Play / client error reports show readable stack traces once de-obfuscated
# with the mapping file that is bundled in the AAB, and hide the original source file name.
-keepattributes SourceFile,LineNumberTable,*Annotation*,Signature,InnerClasses,EnclosingMethod
-renamesourcefileattribute SourceFile
