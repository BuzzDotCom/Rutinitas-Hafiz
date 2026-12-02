package org.chromium.support_lib_boundary;

import android.os.CancellationSignal;
import android.webkit.CookieManager;
import android.webkit.GeolocationPermissions;
import android.webkit.ServiceWorkerController;
import android.webkit.WebStorage;
import java.lang.reflect.InvocationHandler;
import java.util.List;
import java.util.Set;
import java.util.concurrent.Executor;

/* JADX INFO: compiled from: r8-map-id-5c458ee2a56990e4d9e55d0fb0827a3bd74b6ca0376d690a22b39c4bf5556454 */
/* JADX INFO: loaded from: classes.dex */
public interface ProfileBoundaryInterface {
    void addOriginMatchedHeader(String str, String str2, Set<String> set);

    void addQuicHints(Set<String> set);

    void clearAllOriginMatchedHeaders();

    void clearMaxPrefetches();

    void clearMaxPrerenders();

    @Deprecated
    void clearOriginMatchedHeader(String str);

    void clearOriginMatchedHeader(String str, String str2);

    void clearPrefetch(String str, Executor executor, InvocationHandler invocationHandler);

    void clearPrefetchTtl();

    void enqueuePreconnect(String str);

    CookieManager getCookieManager();

    Set<String> getCrossOriginIsolatedAllowList();

    GeolocationPermissions getGeoLocationPermissions();

    InvocationHandler getHttpCache();

    int getMaxPrefetches();

    int getMaxPrerenders();

    String getName();

    List<InvocationHandler> getOriginMatchedHeaders(String str, String str2);

    int getPrefetchTtlSeconds();

    ServiceWorkerController getServiceWorkerController();

    WebStorage getWebStorage();

    boolean hasOriginMatchedHeader(String str);

    void preconnect(String str);

    void prefetchUrl(String str, CancellationSignal cancellationSignal, Executor executor, InvocationHandler invocationHandler);

    void prefetchUrl(String str, CancellationSignal cancellationSignal, Executor executor, InvocationHandler invocationHandler, InvocationHandler invocationHandler2);

    void setCrossOriginIsolatedAllowList(Set<String> set);

    void setMaxPrefetches(int i);

    void setMaxPrefetches(Integer num);

    void setMaxPrerenders(int i);

    void setMaxPrerenders(Integer num);

    @Deprecated
    void setOriginMatchedHeader(String str, String str2, Set<String> set);

    void setPrefetchTtlSeconds(int i);

    void setPrefetchTtlSeconds(Integer num);

    void setSpeculativeLoadingConfig(InvocationHandler invocationHandler);

    void warmUpRendererProcess();
}
