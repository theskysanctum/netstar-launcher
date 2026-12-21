package com.netstar.launcher;

import android.app.Activity;
import android.content.Intent;
import android.os.Bundle;

/**
 * Entry point for the NetStar Launcher icon in other launchers.
 *
 * <p>Android shows a card in Recent apps for the focused task even when that task has
 * android:excludeFromRecents. A task started with the HOME category is a home task and never gets
 * a card, so this activity hands the icon tap to MainActivity as a HOME launch and closes before
 * it leaves a task of its own.
 */
public class LauncherIconActivity extends Activity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        Intent home = new Intent(Intent.ACTION_MAIN);
        home.addCategory(Intent.CATEGORY_HOME);
        home.setClass(this, MainActivity.class);
        home.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        startActivity(home);
        finish();
    }
}
