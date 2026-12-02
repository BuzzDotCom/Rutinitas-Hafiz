package androidx.core.graphics.drawable;

import android.content.res.ColorStateList;
import android.graphics.PorterDuff;
import android.os.Parcel;
import android.os.Parcelable;
import defpackage.j0;
import defpackage.k0;
import java.nio.charset.Charset;

/* JADX INFO: compiled from: r8-map-id-5c458ee2a56990e4d9e55d0fb0827a3bd74b6ca0376d690a22b39c4bf5556454 */
/* JADX INFO: loaded from: classes.dex */
public class IconCompatParcelizer {
    public static IconCompat read(j0 j0Var) {
        IconCompat iconCompat = new IconCompat();
        iconCompat.a = -1;
        byte[] bArr = null;
        iconCompat.c = null;
        iconCompat.d = null;
        iconCompat.e = 0;
        iconCompat.f = 0;
        iconCompat.g = null;
        iconCompat.h = IconCompat.j;
        iconCompat.i = null;
        iconCompat.a = !j0Var.e(1) ? -1 : ((k0) j0Var).e.readInt();
        byte[] bArr2 = iconCompat.c;
        if (j0Var.e(2)) {
            Parcel parcel = ((k0) j0Var).e;
            int i = parcel.readInt();
            if (i >= 0) {
                bArr = new byte[i];
                parcel.readByteArray(bArr);
            }
        } else {
            bArr = bArr2;
        }
        iconCompat.c = bArr;
        iconCompat.d = j0Var.f(iconCompat.d, 3);
        int i2 = iconCompat.e;
        if (j0Var.e(4)) {
            i2 = ((k0) j0Var).e.readInt();
        }
        iconCompat.e = i2;
        int i3 = iconCompat.f;
        if (j0Var.e(5)) {
            i3 = ((k0) j0Var).e.readInt();
        }
        iconCompat.f = i3;
        iconCompat.g = (ColorStateList) j0Var.f(iconCompat.g, 6);
        String string = iconCompat.i;
        if (j0Var.e(7)) {
            string = ((k0) j0Var).e.readString();
        }
        iconCompat.i = string;
        iconCompat.h = PorterDuff.Mode.valueOf(string);
        int i4 = iconCompat.a;
        if (i4 == -1) {
            Parcelable parcelable = iconCompat.d;
            if (parcelable == null) {
                throw new IllegalArgumentException("Invalid icon");
            }
            iconCompat.b = parcelable;
            return iconCompat;
        }
        if (i4 != 1) {
            if (i4 != 2) {
                if (i4 == 3) {
                    iconCompat.b = iconCompat.c;
                    return iconCompat;
                }
                if (i4 != 4) {
                    if (i4 != 5) {
                        return iconCompat;
                    }
                }
            }
            iconCompat.b = new String(iconCompat.c, Charset.forName("UTF-16"));
            return iconCompat;
        }
        Parcelable parcelable2 = iconCompat.d;
        if (parcelable2 != null) {
            iconCompat.b = parcelable2;
            return iconCompat;
        }
        byte[] bArr3 = iconCompat.c;
        iconCompat.b = bArr3;
        iconCompat.a = 3;
        iconCompat.e = 0;
        iconCompat.f = bArr3.length;
        return iconCompat;
    }

    /* JADX WARN: Code duplicated, block: B:14:0x0049  */
    public static void write(IconCompat iconCompat, j0 j0Var) {
        j0Var.getClass();
        iconCompat.i = iconCompat.h.name();
        int i = iconCompat.a;
        if (i == -1 || i == 1) {
            iconCompat.d = (Parcelable) iconCompat.b;
        } else if (i == 2) {
            iconCompat.c = ((String) iconCompat.b).getBytes(Charset.forName("UTF-16"));
        } else if (i == 3) {
            iconCompat.c = (byte[]) iconCompat.b;
        } else if (i == 4) {
            iconCompat.c = iconCompat.b.toString().getBytes(Charset.forName("UTF-16"));
        } else if (i == 5) {
            iconCompat.d = (Parcelable) iconCompat.b;
        }
        int i2 = iconCompat.a;
        if (-1 != i2) {
            j0Var.h(1);
            ((k0) j0Var).e.writeInt(i2);
        }
        byte[] bArr = iconCompat.c;
        if (bArr != null) {
            j0Var.h(2);
            Parcel parcel = ((k0) j0Var).e;
            parcel.writeInt(bArr.length);
            parcel.writeByteArray(bArr);
        }
        Parcelable parcelable = iconCompat.d;
        if (parcelable != null) {
            j0Var.h(3);
            ((k0) j0Var).e.writeParcelable(parcelable, 0);
        }
        int i3 = iconCompat.e;
        if (i3 != 0) {
            j0Var.h(4);
            ((k0) j0Var).e.writeInt(i3);
        }
        int i4 = iconCompat.f;
        if (i4 != 0) {
            j0Var.h(5);
            ((k0) j0Var).e.writeInt(i4);
        }
        ColorStateList colorStateList = iconCompat.g;
        if (colorStateList != null) {
            j0Var.h(6);
            ((k0) j0Var).e.writeParcelable(colorStateList, 0);
        }
        String str = iconCompat.i;
        if (str != null) {
            j0Var.h(7);
            ((k0) j0Var).e.writeString(str);
        }
    }
}
