package defpackage;

import android.content.pm.PackageInfo;
import android.os.Build;
import android.webkit.WebView;

/* JADX INFO: compiled from: r8-map-id-5c458ee2a56990e4d9e55d0fb0827a3bd74b6ca0376d690a22b39c4bf5556454 */
/* JADX INFO: loaded from: classes.dex */
public final class r0 extends b {
    public final /* synthetic */ byte e;

    /* JADX WARN: 'super' call moved to the top of the method (can break code semantics) */
    public /* synthetic */ r0(String str, String str2, byte b) {
        super(str, str2, (byte) 2);
        this.e = b;
    }

    @Override // defpackage.c
    public final boolean b() {
        PackageInfo packageInfoA;
        switch (this.e) {
            case 0:
                if (!super.b()) {
                    return false;
                }
                int i = p0.a;
                if (Build.VERSION.SDK_INT < 26) {
                    try {
                        packageInfoA = p0.a();
                    } catch (Exception unused) {
                        packageInfoA = null;
                    }
                } else {
                    packageInfoA = WebView.getCurrentWebViewPackage();
                }
                if (packageInfoA != null) {
                    return (Build.VERSION.SDK_INT >= 28 ? packageInfoA.getLongVersionCode() : (long) packageInfoA.versionCode) >= 636700000;
                }
                return false;
            case 1:
                if (!super.b() || !s0.a("MULTI_PROCESS")) {
                    return false;
                }
                int i2 = p0.a;
                if (s0.b.b()) {
                    return u0.a.getStatics().isMultiProcessEnabled();
                }
                throw new UnsupportedOperationException("This method is not supported by the current version of the framework and the current WebView APK");
            default:
                if (s0.a("MULTI_PROFILE")) {
                    return super.b();
                }
                return false;
        }
    }
}
