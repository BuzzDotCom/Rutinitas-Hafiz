package defpackage;

import java.lang.reflect.Array;
import java.util.Set;

/* JADX INFO: compiled from: r8-map-id-5c458ee2a56990e4d9e55d0fb0827a3bd74b6ca0376d690a22b39c4bf5556454 */
/* JADX INFO: loaded from: classes.dex */
public final class g {
    public c0 a;
    public c0 b;
    public e0 c;
    public final /* synthetic */ h d;

    public g(h hVar) {
        this.d = hVar;
    }

    public static boolean c(Set set, Object obj) {
        if (set == obj) {
            return true;
        }
        if (!(obj instanceof Set)) {
            return false;
        }
        Set set2 = (Set) obj;
        try {
            return set.size() == set2.size() && set.containsAll(set2);
        } catch (ClassCastException | NullPointerException unused) {
            return false;
        }
    }

    public final Object a(int i, int i2) {
        return this.d.b[(i << 1) + i2];
    }

    public final void b(int i) {
        this.d.h(i);
    }

    public final Object[] d(Object[] objArr, int i) {
        int i2 = this.d.c;
        if (objArr.length < i2) {
            objArr = (Object[]) Array.newInstance(objArr.getClass().getComponentType(), i2);
        }
        for (int i3 = 0; i3 < i2; i3++) {
            objArr[i3] = a(i3, i);
        }
        if (objArr.length > i2) {
            objArr[i2] = null;
        }
        return objArr;
    }
}
