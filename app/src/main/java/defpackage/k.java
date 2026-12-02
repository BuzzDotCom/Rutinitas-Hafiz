package defpackage;

import org.chromium.support_lib_boundary.StaticsBoundaryInterface;
import org.chromium.support_lib_boundary.WebkitToCompatConverterBoundaryInterface;

/* JADX INFO: compiled from: r8-map-id-5c458ee2a56990e4d9e55d0fb0827a3bd74b6ca0376d690a22b39c4bf5556454 */
/* JADX INFO: loaded from: classes.dex */
public final class k implements v0 {
    public static final String[] a = new String[0];

    @Override // defpackage.v0
    public final String[] a() {
        return a;
    }

    @Override // defpackage.v0
    public final StaticsBoundaryInterface getStatics() {
        throw new UnsupportedOperationException("This should never happen, if this method was called it means we're trying to reach into WebView APK code on an incompatible device. This most likely means the current method is being called too early, or is being called on start-up rather than lazily");
    }

    @Override // defpackage.v0
    public final WebkitToCompatConverterBoundaryInterface getWebkitToCompatConverter() {
        throw new UnsupportedOperationException("This should never happen, if this method was called it means we're trying to reach into WebView APK code on an incompatible device. This most likely means the current method is being called too early, or is being called on start-up rather than lazily");
    }
}
