package com.rutinitas.hafiz.web;

import android.content.Context;
import android.content.res.AssetManager;
import android.net.Uri;
import android.util.Log;
import android.webkit.WebResourceResponse;
import com.rutinitas.hafiz.MainActivity;
import java.io.IOException;
import java.io.InputStream;
import java.net.URLConnection;
import java.util.Collections;
import java.util.Locale;
import java.util.Map;
import java.util.zip.GZIPInputStream;

/**
 * Zero-dependency local APK asset server for https://appassets.androidplatform.net/assets/*,
 * replacing the decompiled androidx.webkit WebViewAssetLoader copy.
 */
public final class RutinitasAssetLoader {
    private static final String ASSETS_PREFIX = "/assets/";
    private static final Map<String, String> NO_CACHE_HEADERS =
            Collections.singletonMap("Cache-Control", "no-cache, no-store, must-revalidate");
    private static final Map<String, String> STATIC_CACHE_HEADERS =
            Collections.singletonMap("Cache-Control", "private, max-age=3600");

    private final AssetManager assetManager;

    public RutinitasAssetLoader(Context context) {
        this.assetManager = context.getApplicationContext().getAssets();
    }

    public WebResourceResponse shouldInterceptRequest(Uri uri) {
        if (!MainActivity.isAppAssetUri(uri)) {
            return null;
        }
        String path = uri.getPath();
        if (path == null || !path.startsWith(ASSETS_PREFIX)) {
            return null;
        }
        String assetPath = sanitizeAssetPath(path.substring(ASSETS_PREFIX.length()));
        if (assetPath == null) {
            return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found", NO_CACHE_HEADERS, null);
        }
        try {
            InputStream rawStream = this.assetManager.open(assetPath, AssetManager.ACCESS_BUFFER);
            InputStream stream = assetPath.toLowerCase(Locale.ROOT).endsWith(".svgz")
                    ? new GZIPInputStream(rawStream)
                    : rawStream;
            String mimeType = guessMimeType(assetPath);
            String encoding = isTextMime(mimeType) ? "UTF-8" : null;
            // [ASSET-CACHE-POLICY] Never cache bundled HTML/JS/CSS across APK updates.
            Map<String, String> headers = isAppCodeMime(mimeType) ? NO_CACHE_HEADERS : STATIC_CACHE_HEADERS;
            return new WebResourceResponse(mimeType, encoding, 200, "OK", headers, stream);
        } catch (IOException e) {
            Log.e("RutinitasAssetLoader", "Error opening asset path: " + assetPath, e);
            return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found", NO_CACHE_HEADERS, null);
        }
    }

    private static String sanitizeAssetPath(String rawRelative) {
        if (rawRelative == null) {
            return null;
        }
        String rel = rawRelative.startsWith("/") ? rawRelative.substring(1) : rawRelative;
        if (rel.isEmpty() || rel.indexOf('\\') >= 0 || rel.indexOf('\0') >= 0) {
            return null;
        }
        String[] segments = rel.split("/");
        for (String seg : segments) {
            if (seg.isEmpty() || ".".equals(seg) || "..".equals(seg)) {
                return null;
            }
        }
        return rel;
    }

    private static boolean isAppCodeMime(String mimeType) {
        return "text/html".equals(mimeType)
                || "text/javascript".equals(mimeType)
                || "text/css".equals(mimeType);
    }

    private static boolean isTextMime(String mimeType) {
        return mimeType != null && (mimeType.startsWith("text/")
                || "application/json".equals(mimeType)
                || "image/svg+xml".equals(mimeType));
    }

    static String guessMimeType(String assetPath) {
        int dot = assetPath.lastIndexOf('.');
        if (dot >= 0 && dot < assetPath.length() - 1) {
            String ext = assetPath.substring(dot + 1).toLowerCase(Locale.ROOT);
            switch (ext) {
                case "html":
                case "htm":
                    return "text/html";
                case "js":
                case "mjs":
                    return "text/javascript";
                case "css":
                    return "text/css";
                case "json":
                    return "application/json";
                case "woff2":
                    return "font/woff2";
                case "woff":
                    return "font/woff";
                case "otf":
                    return "font/otf";
                case "ttf":
                    return "font/ttf";
                case "svg":
                case "svgz":
                    return "image/svg+xml";
                case "png":
                    return "image/png";
                case "jpg":
                case "jpeg":
                    return "image/jpeg";
                case "gif":
                    return "image/gif";
                case "webp":
                    return "image/webp";
                case "ico":
                    return "image/x-icon";
                case "wav":
                    return "audio/wav";
                case "txt":
                    return "text/plain";
                default:
                    break;
            }
        }
        String guessed = URLConnection.guessContentTypeFromName(assetPath);
        return guessed != null ? guessed : "application/octet-stream";
    }
}
