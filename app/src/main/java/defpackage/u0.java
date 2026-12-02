package defpackage;

import java.lang.reflect.InvocationTargetException;
import org.chromium.support_lib_boundary.WebViewProviderFactoryBoundaryInterface;

/* JADX INFO: compiled from: r8-map-id-5c458ee2a56990e4d9e55d0fb0827a3bd74b6ca0376d690a22b39c4bf5556454 */
/* JADX INFO: loaded from: classes.dex */
public abstract class u0 {
    public static final v0 a;

    static {
        v0 kVar;
        try {
            kVar = new i((WebViewProviderFactoryBoundaryInterface) j.a(WebViewProviderFactoryBoundaryInterface.class, j.b()));
        } catch (ClassNotFoundException unused) {
            kVar = new k();
        } catch (IllegalAccessException e) {
            throw new RuntimeException(e);
        } catch (NoSuchMethodException e2) {
            throw new RuntimeException(e2);
        } catch (InvocationTargetException e3) {
            throw new RuntimeException(e3);
        }
        a = kVar;
    }
}
