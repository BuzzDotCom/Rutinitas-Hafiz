package defpackage;

import android.net.Uri;
import android.util.Log;
import android.webkit.WebResourceResponse;
import com.rutinitas.islamic.MainActivity;
import java.io.IOException;
import java.io.InputStream;
import java.util.AbstractMap;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.Map;
import java.util.Objects;
import java.util.zip.GZIPInputStream;

/* JADX INFO: compiled from: r8-map-id-5c458ee2a56990e4d9e55d0fb0827a3bd74b6ca0376d690a22b39c4bf5556454 */
/* JADX INFO: loaded from: classes.dex */
public final class o0 {
    public static final Map b;
    public final ArrayList a;

    static {
        Map.Entry[] entryArr = {new AbstractMap.SimpleEntry("Cache-Control", "private, max-age=31536000")};
        HashMap map = new HashMap(1);
        Map.Entry entry = entryArr[0];
        Object key = entry.getKey();
        Objects.requireNonNull(key);
        Object value = entry.getValue();
        Objects.requireNonNull(value);
        if (map.put(key, value) == null) {
            b = Collections.unmodifiableMap(map);
        } else {
            throw new IllegalArgumentException("duplicate key: " + key);
        }
    }

    public o0(ArrayList arrayList) {
        this.a = arrayList;
    }

    public final WebResourceResponse a(Uri uri) {
        ArrayList arrayList = this.a;
        int size = arrayList.size();
        int idx = 0;
        while (idx < size) {
            Object obj = arrayList.get(idx);
            idx++;
            n0 n0Var = (n0) obj;
            n0Var.getClass();
            i iVar = (uri.getScheme().equals("http") || !((uri.getScheme().equals("http") || uri.getScheme().equals("https")) && uri.getAuthority().equals("appassets.androidplatform.net") && uri.getPath().startsWith("/assets/"))) ? null : n0Var.a;
            if (iVar != null) {
                String strReplaceFirst = uri.getPath().replaceFirst("/assets/", "");
                try {
                    i iVar2 = (i) iVar.a;
                    String strSubstring = (strReplaceFirst.length() <= 1 || strReplaceFirst.charAt(0) != '/') ? strReplaceFirst : strReplaceFirst.substring(1);
                    InputStream inputStreamOpen = ((MainActivity) iVar2.a).getAssets().open(strSubstring, 2);
                    return new WebResourceResponse(i.b(strReplaceFirst), null, 200, "OK", b, strSubstring.endsWith(".svgz") ? new GZIPInputStream(inputStreamOpen) : inputStreamOpen);
                } catch (IOException e) {
                    Log.e("WebViewAssetLoader", "Error opening asset path: " + strReplaceFirst, e);
                    return new WebResourceResponse(null, null, null);
                }
            }
        }
        return null;
    }
}
