package defpackage;

import android.os.Build;

/* JADX INFO: compiled from: r8-map-id-5c458ee2a56990e4d9e55d0fb0827a3bd74b6ca0376d690a22b39c4bf5556454 */
/* JADX INFO: loaded from: classes.dex */
public class b extends c {
    public final /* synthetic */ byte d;

    /* JADX WARN: 'super' call moved to the top of the method (can break code semantics) */
    public b(String str) {
        super("IMPLEMENTATION_ONLY_FEATURE", str);
        this.d = (byte) 3;
    }

    @Override // defpackage.c
    public final boolean a() {
        switch (this.d) {
            case 0:
            case 1:
                return true;
            case 2:
            case 3:
                return false;
            case 4:
                return Build.VERSION.SDK_INT >= 26;
            case 5:
                return Build.VERSION.SDK_INT >= 27;
            case 6:
                return Build.VERSION.SDK_INT >= 28;
            default:
                return Build.VERSION.SDK_INT >= 29;
        }
    }

    /* JADX WARN: 'super' call moved to the top of the method (can break code semantics) */
    public /* synthetic */ b(String str, String str2, byte b) {
        super(str, str2);
        this.d = b;
    }
}
