package androidx.core.graphics.drawable;

import android.content.res.ColorStateList;
import android.graphics.Bitmap;
import android.graphics.PorterDuff;
import android.graphics.drawable.Icon;
import android.os.Build;
import android.os.Parcelable;
import android.util.Log;
import androidx.versionedparcelable.CustomVersionedParcelable;
import java.lang.reflect.InvocationTargetException;

/* JADX INFO: compiled from: r8-map-id-5c458ee2a56990e4d9e55d0fb0827a3bd74b6ca0376d690a22b39c4bf5556454 */
/* JADX INFO: loaded from: classes.dex */
public class IconCompat extends CustomVersionedParcelable {
    public static final PorterDuff.Mode j = PorterDuff.Mode.SRC_IN;
    public int a;
    public Object b;
    public byte[] c;
    public Parcelable d;
    public int e;
    public int f;
    public ColorStateList g;
    public PorterDuff.Mode h;
    public String i;

    /* JADX WARN: Code duplicated, block: B:65:0x0136  */
    public final String toString() {
        String str;
        String resPackage;
        if (this.a == -1) {
            return String.valueOf(this.b);
        }
        StringBuilder sb = new StringBuilder("Icon(typ=");
        int i = this.a;
        if (i == 1) {
            str = "BITMAP";
        } else if (i == 2) {
            str = "RESOURCE";
        } else if (i == 3) {
            str = "DATA";
        } else if (i != 4) {
            str = i != 5 ? "UNKNOWN" : "BITMAP_MASKABLE";
        } else {
            str = "URI";
        }
        sb.append(str);
        int i2 = this.a;
        if (i2 == 1) {
            sb.append(" size=");
            sb.append(((Bitmap) this.b).getWidth());
            sb.append("x");
            sb.append(((Bitmap) this.b).getHeight());
        } else if (i2 == 2) {
            sb.append(" pkg=");
            int i3 = this.a;
            int iIntValue = 0;
            if (i3 == -1) {
                Icon icon = (Icon) this.b;
                if (Build.VERSION.SDK_INT >= 28) {
                    resPackage = icon.getResPackage();
                } else {
                    try {
                        resPackage = (String) icon.getClass().getMethod("getResPackage", null).invoke(icon, null);
                    } catch (IllegalAccessException e) {
                        Log.e("IconCompat", "Unable to get icon package", e);
                        resPackage = null;
                    } catch (NoSuchMethodException e2) {
                        Log.e("IconCompat", "Unable to get icon package", e2);
                        resPackage = null;
                    } catch (InvocationTargetException e3) {
                        Log.e("IconCompat", "Unable to get icon package", e3);
                        resPackage = null;
                    }
                }
            } else {
                if (i3 != 2) {
                    throw new IllegalStateException("called getResPackage() on " + this);
                }
                resPackage = ((String) this.b).split(":", -1)[0];
            }
            sb.append(resPackage);
            sb.append(" id=");
            int i4 = this.a;
            if (i4 == -1) {
                Icon icon2 = (Icon) this.b;
                if (Build.VERSION.SDK_INT >= 28) {
                    iIntValue = icon2.getResId();
                } else {
                    try {
                        iIntValue = ((Integer) icon2.getClass().getMethod("getResId", null).invoke(icon2, null)).intValue();
                    } catch (IllegalAccessException e4) {
                        Log.e("IconCompat", "Unable to get icon resource", e4);
                    } catch (NoSuchMethodException e5) {
                        Log.e("IconCompat", "Unable to get icon resource", e5);
                    } catch (InvocationTargetException e6) {
                        Log.e("IconCompat", "Unable to get icon resource", e6);
                    }
                }
            } else {
                if (i4 != 2) {
                    throw new IllegalStateException("called getResId() on " + this);
                }
                iIntValue = this.e;
            }
            sb.append(String.format("0x%08x", Integer.valueOf(iIntValue)));
        } else if (i2 == 3) {
            sb.append(" len=");
            sb.append(this.e);
            if (this.f != 0) {
                sb.append(" off=");
                sb.append(this.f);
            }
        } else if (i2 == 4) {
            sb.append(" uri=");
            sb.append(this.b);
        } else if (i2 == 5) {
            sb.append(" size=");
            sb.append(((Bitmap) this.b).getWidth());
            sb.append("x");
            sb.append(((Bitmap) this.b).getHeight());
        }
        if (this.g != null) {
            sb.append(" tint=");
            sb.append(this.g);
        }
        if (this.h != j) {
            sb.append(" mode=");
            sb.append(this.h);
        }
        sb.append(")");
        return sb.toString();
    }
}
