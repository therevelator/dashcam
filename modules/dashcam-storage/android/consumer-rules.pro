# ML Kit (OCR pentru blur numere): R8 în modul complet îi strica componentele încărcate prin
# reflecție -> NullPointerException „Attempt to read from field … on a null object reference”.
-keep class com.google.mlkit.** { *; }
-keep class com.google.android.gms.internal.mlkit_vision_text_common.** { *; }
-keep class com.google.android.gms.internal.mlkit_vision_text_latin.** { *; }
-keep class com.google.android.gms.internal.mlkit_vision_common.** { *; }
-keep class com.google.android.gms.internal.mlkit_common.** { *; }
-keep class com.google.android.gms.internal.mlkit_** { *; }
-keep class com.google.android.gms.vision.** { *; }
-keep class com.google.android.odml.** { *; }
-keep class com.google.firebase.components.** { *; }
-keep class com.google.android.gms.tasks.** { *; }
-keep class * implements com.google.firebase.components.ComponentRegistrar { *; }
-dontwarn com.google.mlkit.**

# modulul nostru și Media3 (Transformer): stack trace-uri lizibile și nimic tăiat din efecte
-keep class expo.modules.dashcamstorage.** { *; }
-keep class androidx.media3.** { *; }
-keepattributes SourceFile,LineNumberTable,*Annotation*,Signature,InnerClasses,EnclosingMethod

# LiteRT / TensorFlow Lite (detectorul de numere): clasele chemate din JNI nu au voie să fie redenumite
-keep class org.tensorflow.lite.** { *; }
-dontwarn org.tensorflow.lite.**

# JSch (tunelul Live): încarcă cifrurile / algoritmii după nume de clasă (Class.forName)
-keep class com.jcraft.jsch.** { *; }
-dontwarn com.jcraft.jsch.**
-dontwarn org.bouncycastle.**
-dontwarn org.newsclub.**
-dontwarn com.sun.jna.**
-dontwarn org.slf4j.**
-dontwarn org.apache.logging.**
-dontwarn org.ietf.jgss.**

# PreviewSampler caută preview-ul camerei după numele clasei. Redenumită de R8, nu o mai găsea:
# fără imagine pe pagina Live și fără măsurarea cerului, doar în release (verificat și în build.yml)
-keep class androidx.camera.view.PreviewView
