package defpackage;

import java.util.Collection;
import java.util.Iterator;

/* JADX INFO: compiled from: r8-map-id-5c458ee2a56990e4d9e55d0fb0827a3bd74b6ca0376d690a22b39c4bf5556454 */
/* JADX INFO: loaded from: classes.dex */
public final class e0 implements Collection {
    public final /* synthetic */ g a;

    public e0(g gVar) {
        this.a = gVar;
    }

    @Override // java.util.Collection
    public final boolean add(Object obj) {
        throw new UnsupportedOperationException();
    }

    @Override // java.util.Collection
    public final boolean addAll(Collection collection) {
        throw new UnsupportedOperationException();
    }

    @Override // java.util.Collection
    public final void clear() {
        this.a.d.clear();
    }

    @Override // java.util.Collection
    public final boolean contains(Object obj) {
        return this.a.d.g(obj) >= 0;
    }

    @Override // java.util.Collection
    public final boolean containsAll(Collection collection) {
        Iterator it = collection.iterator();
        while (it.hasNext()) {
            if (!contains(it.next())) {
                return false;
            }
        }
        return true;
    }

    @Override // java.util.Collection
    public final boolean isEmpty() {
        return this.a.d.c == 0;
    }

    @Override // java.util.Collection, java.lang.Iterable
    public final Iterator iterator() {
        return new b0(this.a, 1);
    }

    @Override // java.util.Collection
    public final boolean remove(Object obj) {
        g gVar = this.a;
        int iG = gVar.d.g(obj);
        if (iG < 0) {
            return false;
        }
        gVar.b(iG);
        return true;
    }

    @Override // java.util.Collection
    public final boolean removeAll(Collection collection) {
        g gVar = this.a;
        int i = gVar.d.c;
        int i2 = 0;
        boolean z = false;
        while (i2 < i) {
            if (collection.contains(gVar.a(i2, 1))) {
                gVar.b(i2);
                i2--;
                i--;
                z = true;
            }
            i2++;
        }
        return z;
    }

    @Override // java.util.Collection
    public final boolean retainAll(Collection collection) {
        g gVar = this.a;
        int i = gVar.d.c;
        int i2 = 0;
        boolean z = false;
        while (i2 < i) {
            if (!collection.contains(gVar.a(i2, 1))) {
                gVar.b(i2);
                i2--;
                i--;
                z = true;
            }
            i2++;
        }
        return z;
    }

    @Override // java.util.Collection
    public final int size() {
        return this.a.d.c;
    }

    @Override // java.util.Collection
    public final Object[] toArray() {
        g gVar = this.a;
        int i = gVar.d.c;
        Object[] objArr = new Object[i];
        for (int i2 = 0; i2 < i; i2++) {
            objArr[i2] = gVar.a(i2, 1);
        }
        return objArr;
    }

    @Override // java.util.Collection
    public final Object[] toArray(Object[] objArr) {
        return this.a.d(objArr, 1);
    }
}
