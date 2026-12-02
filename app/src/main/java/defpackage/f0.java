package defpackage;

/* JADX INFO: compiled from: r8-map-id-5c458ee2a56990e4d9e55d0fb0827a3bd74b6ca0376d690a22b39c4bf5556454 */
/* JADX INFO: loaded from: classes.dex */
public final class f0 {
    public final i a;

    public f0(i iVar) {
        this.a = iVar;
    }

    public final boolean equals(Object obj) {
        if (obj instanceof f0) {
            return "/assets/".equals("/assets/") && ((f0) obj).a == this.a;
        }
        return false;
    }

    public final int hashCode() {
        return (-397067779) ^ this.a.hashCode();
    }

    public final String toString() {
        return "Pair{/assets/ " + String.valueOf(this.a) + "}";
    }
}
