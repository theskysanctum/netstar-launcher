package com.netstar.extension;

/**
 * Shared contract between NetStar Launcher and NetStar extension apps.
 *
 * <p>An extension is a separate Android app with one entry activity. The activity declares
 * {@link #ACTION_EXTENSION} with the DEFAULT category and carries the metadata keys below. It does
 * not declare a normal MAIN/LAUNCHER entry, so the default Android app drawer does not show it.
 * Launcher discovers installed extensions, shows them in the NetStar banner menu, and hides their
 * packages (and any component keys they report) from the main app list.
 */
public final class ExtensionContract {

    private ExtensionContract() {}

    /** Intent action that marks an extension entry activity. */
    public static final String ACTION_EXTENSION = "com.netstar.action.EXTENSION";

    /** Short lowercase id, for example {@code games}, {@code remote}, {@code adapter}. */
    public static final String META_ID = "com.netstar.extension.ID";

    /** Menu title. When missing, the activity label is used. */
    public static final String META_TITLE = "com.netstar.extension.TITLE";

    /** Optional ContentProvider authority used to report hidden launchable component keys. */
    public static final String META_HIDDEN_APPS_AUTHORITY =
            "com.netstar.extension.HIDDEN_APPS_AUTHORITY";

    /** Optional GitHub repository ({@code owner/repo}) used for the Obtainium handoff link. */
    public static final String META_UPDATE_REPO = "com.netstar.extension.UPDATE_REPO";

    /** Optional APK asset filename in that repository's releases for the Obtainium filter. */
    public static final String META_UPDATE_ASSET = "com.netstar.extension.UPDATE_ASSET";

    /** ContentProvider call method that returns hidden launchable component keys. */
    public static final String METHOD_LIST_HIDDEN_APPS = "list_hidden_apps";

    /** Bundle/string-list key used by that provider result. */
    public static final String RESULT_HIDDEN_APPS = "keys";

    /** Signature-level permission that protects an extension's hidden-apps provider. */
    public static final String PERMISSION_READ_EXTENSION_DATA =
            "com.netstar.launcher.permission.READ_EXTENSION_DATA";

    /** Normal permission that lets any installed NetStar app read the theme colour. */
    public static final String PERMISSION_READ_PALETTE =
            "com.netstar.launcher.permission.READ_PALETTE";

    /** Launcher settings provider authority, readable by NetStar extensions. */
    public static final String AUTHORITY_LAUNCHER_SETTINGS = "com.netstar.launcher.settings";

    /** Provider call method that returns the selected theme colour as a hex string. */
    public static final String METHOD_GET_PALETTE = "get_palette";

    /** Bundle/string key used by the get_palette provider result. */
    public static final String RESULT_PALETTE = "palette";
}
