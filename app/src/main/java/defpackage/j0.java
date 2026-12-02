package defpackage;

import android.os.Parcel;
import android.os.Parcelable;
import java.lang.reflect.InvocationTargetException;
import java.lang.reflect.Method;

/* JADX INFO: compiled from: r8-map-id-5c458ee2a56990e4d9e55d0fb0827a3bd74b6ca0376d690a22b39c4bf5556454 */
/* JADX INFO: loaded from: classes.dex */
public abstract class j0 {
    public final h a;
    public final h b;
    public final h c;

    public j0(h hVar, h hVar2, h hVar3) {
        this.a = hVar;
        this.b = hVar2;
        this.c = hVar3;
    }

    public abstract k0 a();

    public final Class b(Class cls) throws ClassNotFoundException {
        String name = cls.getName();
        h hVar = this.c;
        Class cls2 = (Class) hVar.get(name);
        if (cls2 != null) {
            return cls2;
        }
        Class<?> cls3 = Class.forName(cls.getPackage().getName() + "." + cls.getSimpleName() + "Parcelizer", false, cls.getClassLoader());
        hVar.put(cls.getName(), cls3);
        return cls3;
    }

    public final Method c(String str) throws NoSuchMethodException, ClassNotFoundException {
        h hVar = this.a;
        Method method = (Method) hVar.get(str);
        if (method != null) {
            return method;
        }
        System.currentTimeMillis();
        Method declaredMethod = Class.forName(str, true, j0.class.getClassLoader()).getDeclaredMethod("read", j0.class);
        hVar.put(str, declaredMethod);
        return declaredMethod;
    }

    public final Method d(Class cls) throws NoSuchMethodException, ClassNotFoundException {
        String name = cls.getName();
        h hVar = this.b;
        Method method = (Method) hVar.get(name);
        if (method != null) {
            return method;
        }
        Class clsB = b(cls);
        System.currentTimeMillis();
        Method declaredMethod = clsB.getDeclaredMethod("write", cls, j0.class);
        hVar.put(cls.getName(), declaredMethod);
        return declaredMethod;
    }

    public abstract boolean e(int i);

    public final Parcelable f(Parcelable parcelable, int i) {
        if (!e(i)) {
            return parcelable;
        }
        return ((k0) this).e.readParcelable(k0.class.getClassLoader());
    }

    public final l0 g() {
        String string = ((k0) this).e.readString();
        if (string == null) {
            return null;
        }
        try {
            return (l0) c(string).invoke(null, a());
        } catch (ClassNotFoundException e) {
            throw new RuntimeException("VersionedParcel encountered ClassNotFoundException", e);
        } catch (IllegalAccessException e2) {
            throw new RuntimeException("VersionedParcel encountered IllegalAccessException", e2);
        } catch (NoSuchMethodException e3) {
            throw new RuntimeException("VersionedParcel encountered NoSuchMethodException", e3);
        } catch (InvocationTargetException e4) {
            if (e4.getCause() instanceof RuntimeException) {
                throw ((RuntimeException) e4.getCause());
            }
            throw new RuntimeException("VersionedParcel encountered InvocationTargetException", e4);
        }
    }

    public abstract void h(int i);

    public final void i(l0 l0Var) {
        if (l0Var == null) {
            ((k0) this).e.writeString(null);
            return;
        }
        try {
            ((k0) this).e.writeString(b(l0Var.getClass()).getName());
            k0 k0VarA = a();
            try {
                d(l0Var.getClass()).invoke(null, l0Var, k0VarA);
                Parcel parcel = k0VarA.e;
                int i = k0VarA.i;
                if (i >= 0) {
                    int i2 = k0VarA.d.get(i);
                    int iDataPosition = parcel.dataPosition();
                    parcel.setDataPosition(i2);
                    parcel.writeInt(iDataPosition - i2);
                    parcel.setDataPosition(iDataPosition);
                }
            } catch (ClassNotFoundException e) {
                throw new RuntimeException("VersionedParcel encountered ClassNotFoundException", e);
            } catch (IllegalAccessException e2) {
                throw new RuntimeException("VersionedParcel encountered IllegalAccessException", e2);
            } catch (NoSuchMethodException e3) {
                throw new RuntimeException("VersionedParcel encountered NoSuchMethodException", e3);
            } catch (InvocationTargetException e4) {
                if (!(e4.getCause() instanceof RuntimeException)) {
                    throw new RuntimeException("VersionedParcel encountered InvocationTargetException", e4);
                }
                throw ((RuntimeException) e4.getCause());
            }
        } catch (ClassNotFoundException e5) {
            throw new RuntimeException(l0Var.getClass().getSimpleName().concat(" does not have a Parcelizer"), e5);
        }
    }
}
