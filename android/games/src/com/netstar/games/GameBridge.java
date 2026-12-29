package com.netstar.games;

import android.webkit.JavascriptInterface;

/** Methods the NetStar Games WebView page calls through {@code window.NetStar}. */
final class GameBridge {

    private final MainActivity host;

    GameBridge(MainActivity host) {
        this.host = host;
    }

    @JavascriptInterface
    public String getPalette() {
        return host.getPalette();
    }

    @JavascriptInterface
    public String getPlatforms() {
        return host.catalog().getPlatformsJson();
    }

    @JavascriptInterface
    public String getGames(String platformId) {
        return host.catalog().getGamesJson(platformId);
    }

    @JavascriptInterface
    public int getGamesVersion() {
        return host.catalog().getVersion();
    }

    @JavascriptInterface
    public String getGameArt(String id) {
        return host.catalog().getGameArt(id);
    }

    @JavascriptInterface
    public String getGameIcon(String idOrKey) {
        return host.catalog().getGameIcon(idOrKey);
    }

    @JavascriptInterface
    public String getAndroidGameChoices() {
        return host.catalog().getAndroidGameChoicesJson();
    }

    @JavascriptInterface
    public String getGameApps() {
        return host.catalog().getGameAppsJson();
    }

    @JavascriptInterface
    public void setGameApps(String joined) {
        host.catalog().setGameApps(joined);
    }

    @JavascriptInterface
    public String launchGame(String id, String mode) {
        return host.launchGameJson(id, "openwith".equals(mode));
    }

    @JavascriptInterface
    public void appInfo(String packageName, String label) {
        host.appInfo(packageName, label);
    }

    @JavascriptInterface
    public void uninstall(String packageName, String label) {
        host.uninstall(packageName, label);
    }

    @JavascriptInterface
    public void toast(String message) {
        host.showToast(message);
    }

    @JavascriptInterface
    public boolean hasStorageAccess() {
        return host.catalog().hasStorageAccess();
    }

    @JavascriptInterface
    public void requestStorageAccess() {
        host.requestStorageAccess();
    }

    @JavascriptInterface
    public String getRomFolders() {
        return host.catalog().getRomFoldersJson();
    }

    @JavascriptInterface
    public void addRomFolder() {
        host.pickRomFolder();
    }

    @JavascriptInterface
    public void removeRomFolder(String uri) {
        host.catalog().removeRomFolder(uri);
    }

    @JavascriptInterface
    public String refreshGames() {
        host.catalog().forceRescan();
        return host.catalog().getPlatformsJson();
    }

    @JavascriptInterface
    public String getEmulatorSettings() {
        return GameLauncher.settingsJson(host, host.catalog());
    }

    @JavascriptInterface
    public void setPlatformEmulator(String slug, String packageName) {
        GameLauncher.setPlatformEmulator(host, slug, packageName);
    }

    @JavascriptInterface
    public String getIgdbSettings() {
        return host.getIgdbSettingsJson();
    }

    @JavascriptInterface
    public String saveIgdbSettings(String clientId, String clientSecret) {
        return host.saveIgdbSettings(clientId, clientSecret);
    }

    @JavascriptInterface
    public String getArtStatus() {
        return host.artStatusJson();
    }

    @JavascriptInterface
    public String startArtLookup() {
        return host.startArtLookupJson();
    }

    @JavascriptInterface
    public void openUrl(String url) {
        host.openUrlExternally(url);
    }

    @JavascriptInterface
    public String openObtainiumUpdate() {
        return host.openObtainiumUpdate();
    }
}
