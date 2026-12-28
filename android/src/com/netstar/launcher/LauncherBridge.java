package com.netstar.launcher;

import android.text.format.DateFormat;
import android.webkit.JavascriptInterface;

import org.json.JSONArray;

/** The methods the WebView page can call through {@code window.NetStar}. */
final class LauncherBridge {

    private final MainActivity host;

    LauncherBridge(MainActivity host) {
        this.host = host;
    }

    @JavascriptInterface
    public String getApps() {
        return host.catalog().getAppsJson();
    }

    @JavascriptInterface
    public int getAppsVersion() {
        return host.catalog().getVersion();
    }

    @JavascriptInterface
    public String getAppIcon(String key) {
        return host.catalog().getIcon(key);
    }

    @JavascriptInterface
    public String getPinned() {
        return new JSONArray(host.readPinned()).toString();
    }

    @JavascriptInterface
    public void setPinned(String joined) {
        host.writePinned(joined);
    }

    @JavascriptInterface
    public String getPalette() {
        return host.getSavedPalette();
    }

    @JavascriptInterface
    public void setPalette(String hex) {
        host.savePalette(hex);
    }

    @JavascriptInterface
    public boolean isInstalled(String packageName) {
        return host.isPackageInstalled(packageName);
    }

    @JavascriptInterface
    public boolean isEscapesWallpaperActive() {
        return host.isEscapesWallpaperActive();
    }

    @JavascriptInterface
    public boolean is24Hour() {
        return DateFormat.is24HourFormat(host);
    }

    @JavascriptInterface
    public void openTile(String which) {
        host.openTile(which);
    }

    @JavascriptInterface
    public String getExtensions() {
        return host.getExtensionsJson();
    }

    @JavascriptInterface
    public void openExtension(String id) {
        host.openExtension(id);
    }

    @JavascriptInterface
    public String checkUpdates(boolean force) {
        return host.checkUpdates(force);
    }

    @JavascriptInterface
    public String installUpdate(String packageName) {
        return host.installUpdate(packageName);
    }

    @JavascriptInterface
    public void launchApp(String key, String label) {
        host.launchApp(key, label);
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
    public boolean notificationsEnabled() {
        return Notifications.canPost(host);
    }

    @JavascriptInterface
    public void requestNotificationPermission() {
        host.requestNotificationPermission();
    }

    @JavascriptInterface
    public void openNotificationSettings() {
        host.openNotificationSettings();
    }

    @JavascriptInterface
    public void sendTestNotification() {
        host.sendTestNotification();
    }

    @JavascriptInterface
    public String relayStatus() {
        return RemoteLink.status(host).toString();
    }

    @JavascriptInterface
    public String findComputers() {
        return RemoteLink.findComputers();
    }

    @JavascriptInterface
    public String connectComputer(String address) {
        return RemoteLink.connect(host, address).toString();
    }

    @JavascriptInterface
    public void forgetComputer() {
        RemoteLink.forget(host);
    }

    @JavascriptInterface
    public boolean relayNotificationsEnabled() {
        return RemoteLink.notificationAccessEnabled(host);
    }

    @JavascriptInterface
    public void openRelayNotificationSettings() {
        host.openRelayNotificationSettings();
    }

    @JavascriptInterface
    public String sendTestRelay() {
        return RemoteLink.sendTest(host).toString();
    }
}
