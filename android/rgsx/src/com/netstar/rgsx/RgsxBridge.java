package com.netstar.rgsx;

import android.webkit.JavascriptInterface;

/** Methods the NetStar RGSX WebView page calls through {@code window.NetStar}. */
final class RgsxBridge {

    private final MainActivity host;

    RgsxBridge(MainActivity host) {
        this.host = host;
    }

    @JavascriptInterface
    public String getPalette() {
        return host.getPalette();
    }

    @JavascriptInterface
    public String getCatalogue() {
        return host.catalog().getCatalogueJson();
    }

    @JavascriptInterface
    public String getPlatformArt(String platformId) {
        return host.catalog().getPlatformArt(platformId);
    }

    @JavascriptInterface
    public String getGames(String platformId) {
        return host.catalog().getGamesJson(platformId);
    }

    @JavascriptInterface
    public void chooseCatalogue() {
        host.chooseCatalogue();
    }

    @JavascriptInterface
    public void reloadCatalogue() {
        host.catalog().reset();
    }

    @JavascriptInterface
    public void removeCatalogue() {
        host.removeCatalogue();
    }

    @JavascriptInterface
    public String download(String platformId, String gameId) {
        return host.startDownloadJson(platformId, gameId);
    }

    @JavascriptInterface
    public String getDownloads() {
        return host.getDownloadsJson();
    }

    @JavascriptInterface
    public void cancelDownload(String jobId) {
        host.cancelDownload(jobId);
    }

    @JavascriptInterface
    public void clearDownload(String jobId) {
        host.clearDownload(jobId);
    }

    @JavascriptInterface
    public boolean hasStorageAccess() {
        return RgsxDownloader.hasStorageAccess(host);
    }

    @JavascriptInterface
    public void requestStorageAccess() {
        host.requestStorageAccess();
    }

    @JavascriptInterface
    public void toast(String message) {
        host.showToast(message);
    }

    @JavascriptInterface
    public void openUrl(String url) {
        host.openUrlExternally(url);
    }

    @JavascriptInterface
    public String checkSelfUpdate(boolean force) {
        return host.checkSelfUpdate(force);
    }

    @JavascriptInterface
    public String installSelfUpdate() {
        return host.installSelfUpdate();
    }
}
