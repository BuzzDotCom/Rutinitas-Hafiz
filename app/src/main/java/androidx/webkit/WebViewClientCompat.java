package androidx.webkit;

import android.webkit.SafeBrowsingResponse;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import defpackage.b;
import defpackage.e;
import defpackage.h0;
import defpackage.i;
import defpackage.j;
import defpackage.m0;
import defpackage.s0;
import defpackage.t0;
import java.lang.reflect.InvocationHandler;
import java.lang.reflect.Proxy;
import org.chromium.support_lib_boundary.SafeBrowsingResponseBoundaryInterface;
import org.chromium.support_lib_boundary.WebResourceErrorBoundaryInterface;
import org.chromium.support_lib_boundary.WebViewClientBoundaryInterface;
import org.chromium.support_lib_boundary.WebkitToCompatConverterBoundaryInterface;

/* JADX INFO: compiled from: r8-map-id-5c458ee2a56990e4d9e55d0fb0827a3bd74b6ca0376d690a22b39c4bf5556454 */
/* JADX INFO: loaded from: classes.dex */
public abstract class WebViewClientCompat extends WebViewClient implements WebViewClientBoundaryInterface {
    public static final String[] a = {"VISUAL_STATE_CALLBACK", "RECEIVE_WEB_RESOURCE_ERROR", "RECEIVE_HTTP_ERROR", "SHOULD_OVERRIDE_WITH_REDIRECTS", "SAFE_BROWSING_HIT"};

    public static void b(h0 h0Var) {
        if (!s0.a("SAFE_BROWSING_RESPONSE_SHOW_INTERSTITIAL")) {
            throw new UnsupportedOperationException("This method is not supported by the current version of the framework and the current WebView APK");
        }
        b bVar = s0.a;
        if (bVar.a()) {
            SafeBrowsingResponse safeBrowsingResponseA = h0Var.a;
            if (safeBrowsingResponseA == null) {
                i iVar = t0.a;
                safeBrowsingResponseA = e.a(((WebkitToCompatConverterBoundaryInterface) iVar.a).convertSafeBrowsingResponse(Proxy.getInvocationHandler(h0Var.b)));
                h0Var.a = safeBrowsingResponseA;
            }
            safeBrowsingResponseA.showInterstitial(true);
            return;
        }
        if (!bVar.b()) {
            throw new UnsupportedOperationException("This method is not supported by the current version of the framework and the current WebView APK");
        }
        SafeBrowsingResponseBoundaryInterface safeBrowsingResponseBoundaryInterface = h0Var.b;
        if (safeBrowsingResponseBoundaryInterface == null) {
            i iVar2 = t0.a;
            safeBrowsingResponseBoundaryInterface = (SafeBrowsingResponseBoundaryInterface) j.a(SafeBrowsingResponseBoundaryInterface.class, ((WebkitToCompatConverterBoundaryInterface) iVar2.a).convertSafeBrowsingResponse(h0Var.a));
            h0Var.b = safeBrowsingResponseBoundaryInterface;
        }
        safeBrowsingResponseBoundaryInterface.showInterstitial(true);
    }

    public final void a(WebView webView, WebResourceRequest webResourceRequest, m0 m0Var) {
        WebResourceErrorBoundaryInterface webResourceErrorBoundaryInterface = m0Var.b;
        if (s0.a("WEB_RESOURCE_ERROR_GET_CODE") && s0.a("WEB_RESOURCE_ERROR_GET_DESCRIPTION") && webResourceRequest.isForMainFrame()) {
            WebResourceError webResourceError = m0Var.a;
            if (webResourceError == null) {
                i iVar = t0.a;
                webResourceError = (WebResourceError) ((WebkitToCompatConverterBoundaryInterface) iVar.a).convertWebResourceError(Proxy.getInvocationHandler(webResourceErrorBoundaryInterface));
                m0Var.a = webResourceError;
            }
            int errorCode = webResourceError.getErrorCode();
            WebResourceError webResourceError2 = m0Var.a;
            if (webResourceError2 == null) {
                i iVar2 = t0.a;
                webResourceError2 = (WebResourceError) ((WebkitToCompatConverterBoundaryInterface) iVar2.a).convertWebResourceError(Proxy.getInvocationHandler(webResourceErrorBoundaryInterface));
                m0Var.a = webResourceError2;
            }
            onReceivedError(webView, errorCode, webResourceError2.getDescription().toString(), webResourceRequest.getUrl().toString());
        }
    }

    @Override // org.chromium.support_lib_boundary.FeatureFlagHolderBoundaryInterface
    public final String[] getSupportedFeatures() {
        return a;
    }

    @Override // android.webkit.WebViewClient, org.chromium.support_lib_boundary.WebViewClientBoundaryInterface
    public final void onPageCommitVisible(WebView webView, String str) {
    }

    @Override // org.chromium.support_lib_boundary.WebViewClientBoundaryInterface
    public final void onReceivedError(WebView webView, WebResourceRequest webResourceRequest, InvocationHandler invocationHandler) {
        m0 m0Var = new m0();
        m0Var.b = (WebResourceErrorBoundaryInterface) j.a(WebResourceErrorBoundaryInterface.class, invocationHandler);
        a(webView, webResourceRequest, m0Var);
    }

    @Override // android.webkit.WebViewClient, org.chromium.support_lib_boundary.WebViewClientBoundaryInterface
    public final void onReceivedHttpError(WebView webView, WebResourceRequest webResourceRequest, WebResourceResponse webResourceResponse) {
    }

    @Override // org.chromium.support_lib_boundary.WebViewClientBoundaryInterface
    public final void onSafeBrowsingHit(WebView webView, WebResourceRequest webResourceRequest, int i, InvocationHandler invocationHandler) {
        h0 h0Var = new h0();
        h0Var.b = (SafeBrowsingResponseBoundaryInterface) j.a(SafeBrowsingResponseBoundaryInterface.class, invocationHandler);
        b(h0Var);
    }

    @Override // android.webkit.WebViewClient
    public final void onReceivedError(WebView webView, WebResourceRequest webResourceRequest, WebResourceError webResourceError) {
        m0 m0Var = new m0();
        m0Var.a = webResourceError;
        a(webView, webResourceRequest, m0Var);
    }

    @Override // android.webkit.WebViewClient
    public final void onSafeBrowsingHit(WebView webView, WebResourceRequest webResourceRequest, int i, SafeBrowsingResponse safeBrowsingResponse) {
        h0 h0Var = new h0();
        h0Var.a = safeBrowsingResponse;
        b(h0Var);
    }
}
