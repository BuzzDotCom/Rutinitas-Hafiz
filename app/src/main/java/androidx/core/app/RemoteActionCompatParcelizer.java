package androidx.core.app;

import android.app.PendingIntent;
import android.os.Parcel;
import android.text.TextUtils;
import androidx.core.graphics.drawable.IconCompat;
import defpackage.j0;
import defpackage.k0;
import defpackage.l0;

/* JADX INFO: compiled from: r8-map-id-5c458ee2a56990e4d9e55d0fb0827a3bd74b6ca0376d690a22b39c4bf5556454 */
/* JADX INFO: loaded from: classes.dex */
public class RemoteActionCompatParcelizer {
    public static RemoteActionCompat read(j0 j0Var) {
        RemoteActionCompat remoteActionCompat = new RemoteActionCompat();
        l0 l0VarG = remoteActionCompat.a;
        boolean z = true;
        if (j0Var.e(1)) {
            l0VarG = j0Var.g();
        }
        remoteActionCompat.a = (IconCompat) l0VarG;
        CharSequence charSequence = remoteActionCompat.b;
        if (j0Var.e(2)) {
            charSequence = (CharSequence) TextUtils.CHAR_SEQUENCE_CREATOR.createFromParcel(((k0) j0Var).e);
        }
        remoteActionCompat.b = charSequence;
        CharSequence charSequence2 = remoteActionCompat.c;
        if (j0Var.e(3)) {
            charSequence2 = (CharSequence) TextUtils.CHAR_SEQUENCE_CREATOR.createFromParcel(((k0) j0Var).e);
        }
        remoteActionCompat.c = charSequence2;
        remoteActionCompat.d = (PendingIntent) j0Var.f(remoteActionCompat.d, 4);
        boolean z2 = remoteActionCompat.e;
        if (j0Var.e(5)) {
            z2 = ((k0) j0Var).e.readInt() != 0;
        }
        remoteActionCompat.e = z2;
        boolean z3 = remoteActionCompat.f;
        if (!j0Var.e(6)) {
            z = z3;
        } else if (((k0) j0Var).e.readInt() == 0) {
            z = false;
        }
        remoteActionCompat.f = z;
        return remoteActionCompat;
    }

    public static void write(RemoteActionCompat remoteActionCompat, j0 j0Var) {
        j0Var.getClass();
        IconCompat iconCompat = remoteActionCompat.a;
        j0Var.h(1);
        j0Var.i(iconCompat);
        CharSequence charSequence = remoteActionCompat.b;
        j0Var.h(2);
        Parcel parcel = ((k0) j0Var).e;
        TextUtils.writeToParcel(charSequence, parcel, 0);
        CharSequence charSequence2 = remoteActionCompat.c;
        j0Var.h(3);
        TextUtils.writeToParcel(charSequence2, parcel, 0);
        PendingIntent pendingIntent = remoteActionCompat.d;
        j0Var.h(4);
        parcel.writeParcelable(pendingIntent, 0);
        boolean z = remoteActionCompat.e;
        j0Var.h(5);
        parcel.writeInt(z ? 1 : 0);
        boolean z2 = remoteActionCompat.f;
        j0Var.h(6);
        parcel.writeInt(z2 ? 1 : 0);
    }
}
