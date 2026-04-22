# Add project-specific ProGuard rules here.
# For more details, see
#   http://developer.android.com/guide/developing/tools/proguard.html

# Keep Retrofit / kotlinx-serialization @Serializable classes — rules
# specific to each library will be added as dependencies are introduced.

# Keep source file names + line numbers in crash traces.
-keepattributes SourceFile,LineNumberTable
-renamesourcefileattribute SourceFile
