package defpackage;

import java.util.Collection;
import java.util.Iterator;
import java.util.Map;
import java.util.Set;

/* JADX INFO: compiled from: r8-map-id-5c458ee2a56990e4d9e55d0fb0827a3bd74b6ca0376d690a22b39c4bf5556454 */
/* JADX INFO: loaded from: classes.dex */
public final class c0 implements Set {
    public final /* synthetic */ byte a;
    public final /* synthetic */ g b;

    public /* synthetic */ c0(g gVar, byte b) {
        this.a = b;
        this.b = gVar;
    }

    @Override // java.util.Set, java.util.Collection
    public final boolean add(Object obj) {
        switch (this.a) {
            case 0:
                throw new UnsupportedOperationException();
            default:
                throw new UnsupportedOperationException();
        }
    }

    @Override // java.util.Set, java.util.Collection
    public final boolean addAll(Collection collection) {
        switch (this.a) {
            case 0:
                h hVar = this.b.d;
                int i = hVar.c;
                Iterator it = collection.iterator();
                while (it.hasNext()) {
                    Map.Entry entry = (Map.Entry) it.next();
                    hVar.put(entry.getKey(), entry.getValue());
                }
                return i != hVar.c;
            default:
                throw new UnsupportedOperationException();
        }
    }

    @Override // java.util.Set, java.util.Collection
    public final void clear() {
        byte b = this.a;
        g gVar = this.b;
        switch (b) {
            case 0:
                gVar.d.clear();
                break;
            default:
                gVar.d.clear();
                break;
        }
    }

    @Override // java.util.Set, java.util.Collection
    public final boolean contains(Object obj) {
        byte b = this.a;
        g gVar = this.b;
        switch (b) {
            case 0:
                if (!(obj instanceof Map.Entry)) {
                    return false;
                }
                Map.Entry entry = (Map.Entry) obj;
                int iE = gVar.d.e(entry.getKey());
                if (iE < 0) {
                    return false;
                }
                Object objA = gVar.a(iE, 1);
                Object value = entry.getValue();
                return objA == value || (objA != null && objA.equals(value));
            default:
                return gVar.d.e(obj) >= 0;
        }
    }

    @Override // java.util.Set, java.util.Collection
    public final boolean containsAll(Collection collection) {
        switch (this.a) {
            case 0:
                Iterator it = collection.iterator();
                while (it.hasNext()) {
                    if (!contains(it.next())) {
                        return false;
                    }
                }
                return true;
            default:
                h hVar = this.b.d;
                Iterator it2 = collection.iterator();
                while (it2.hasNext()) {
                    if (!hVar.containsKey(it2.next())) {
                        return false;
                    }
                }
                return true;
        }
    }

    @Override // java.util.Set, java.util.Collection
    public final boolean equals(Object obj) {
        switch (this.a) {
            case 0:
                break;
        }
        return g.c(this, obj);
    }

    @Override // java.util.Set, java.util.Collection
    public final int hashCode() {
        byte b = this.a;
        g gVar = this.b;
        switch (b) {
            case 0:
                int iHashCode = 0;
                for (int i = gVar.d.c - 1; i >= 0; i--) {
                    Object objA = gVar.a(i, 0);
                    Object objA2 = gVar.a(i, 1);
                    iHashCode += (objA == null ? 0 : objA.hashCode()) ^ (objA2 == null ? 0 : objA2.hashCode());
                }
                return iHashCode;
            default:
                int iHashCode2 = 0;
                for (int i2 = gVar.d.c - 1; i2 >= 0; i2--) {
                    Object objA3 = gVar.a(i2, 0);
                    iHashCode2 += objA3 == null ? 0 : objA3.hashCode();
                }
                return iHashCode2;
        }
    }

    @Override // java.util.Set, java.util.Collection
    public final boolean isEmpty() {
        byte b = this.a;
        g gVar = this.b;
        switch (b) {
            case 0:
                return gVar.d.c == 0;
            default:
                return gVar.d.c == 0;
        }
    }

    @Override // java.util.Set, java.util.Collection, java.lang.Iterable
    public final Iterator iterator() {
        byte b = this.a;
        g gVar = this.b;
        switch (b) {
            case 0:
                return new d0(gVar);
            default:
                return new b0(gVar, 0);
        }
    }

    @Override // java.util.Set, java.util.Collection
    public final boolean remove(Object obj) {
        switch (this.a) {
            case 0:
                throw new UnsupportedOperationException();
            default:
                g gVar = this.b;
                int iE = gVar.d.e(obj);
                if (iE < 0) {
                    return false;
                }
                gVar.b(iE);
                return true;
        }
    }

    @Override // java.util.Set, java.util.Collection
    public final boolean removeAll(Collection collection) {
        switch (this.a) {
            case 0:
                throw new UnsupportedOperationException();
            default:
                h hVar = this.b.d;
                int i = hVar.c;
                Iterator it = collection.iterator();
                while (it.hasNext()) {
                    hVar.remove(it.next());
                }
                return i != hVar.c;
        }
    }

    @Override // java.util.Set, java.util.Collection
    public final boolean retainAll(Collection collection) {
        switch (this.a) {
            case 0:
                throw new UnsupportedOperationException();
            default:
                h hVar = this.b.d;
                int i = hVar.c;
                Iterator it = ((c0) hVar.keySet()).iterator();
                while (it.hasNext()) {
                    if (!collection.contains(it.next())) {
                        it.remove();
                    }
                }
                return i != hVar.c;
        }
    }

    @Override // java.util.Set, java.util.Collection
    public final int size() {
        byte b = this.a;
        g gVar = this.b;
        switch (b) {
            case 0:
                break;
        }
        return gVar.d.c;
    }

    @Override // java.util.Set, java.util.Collection
    public final Object[] toArray() {
        switch (this.a) {
            case 0:
                throw new UnsupportedOperationException();
            default:
                g gVar = this.b;
                int i = gVar.d.c;
                Object[] objArr = new Object[i];
                for (int i2 = 0; i2 < i; i2++) {
                    objArr[i2] = gVar.a(i2, 0);
                }
                return objArr;
        }
    }

    @Override // java.util.Set, java.util.Collection
    public final Object[] toArray(Object[] objArr) {
        switch (this.a) {
            case 0:
                throw new UnsupportedOperationException();
            default:
                return this.b.d(objArr, 0);
        }
    }
}
