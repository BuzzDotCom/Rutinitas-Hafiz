package androidx.versionedparcelable;

import android.os.Parcel;
import android.os.Parcelable;
import defpackage.g0;
import defpackage.k0;
import defpackage.l0;

/* JADX INFO: compiled from: r8-map-id-5c458ee2a56990e4d9e55d0fb0827a3bd74b6ca0376d690a22b39c4bf5556454 */
/* JADX INFO: loaded from: classes.dex */
public class ParcelImpl implements Parcelable {
    public static final Parcelable.Creator<ParcelImpl> CREATOR = new g0();
    public final l0 a;

    public ParcelImpl(Parcel parcel) {
        this.a = new k0(parcel).g();
    }

    @Override // android.os.Parcelable
    public final int describeContents() {
        return 0;
    }

    @Override // android.os.Parcelable
    public final void writeToParcel(Parcel parcel, int i) {
        new k0(parcel).i(this.a);
    }
}
