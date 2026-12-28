(function (NS) {
  'use strict';

  NS.state = {
    palette: NS.DEFAULT_PALETTE,
    apps: [],
    appsVersion: -1,
    pinned: [],
    wallpaperActive: false,
    is24Hour: false,
    modal: null,
    pickerChecked: new Set()
  };
  NS.els = {};

  NS.$ = function (id) {
    return document.getElementById(id);
  };

  var labelCollator = typeof Intl !== 'undefined' && Intl.Collator
    ? new Intl.Collator(undefined, { sensitivity: 'base', numeric: true })
    : null;

  NS.compareLabels = function (left, right) {
    var a = String(left || '');
    var b = String(right || '');
    if (labelCollator) {
      return labelCollator.compare(a, b);
    }
    a = a.toLowerCase();
    b = b.toLowerCase();
    if (a < b) return -1;
    if (a > b) return 1;
    return 0;
  };

  /** Keeps home screen keys in A-to-Z order by the label the user sees. */
  NS.sortAppKeys = function (keys, apps) {
    var byKey = {};
    (apps || []).forEach(function (app) {
      if (app && typeof app.key === 'string') {
        byKey[app.key] = app;
      }
    });
    return (keys || []).slice().sort(function (left, right) {
      var a = byKey[left] ? byKey[left].label : '';
      var b = byKey[right] ? byKey[right].label : '';
      var result = NS.compareLabels(a, b);
      return result !== 0 ? result : NS.compareLabels(left, right);
    });
  };

  NS.bridge = function () {
    return window.NetStar || null;
  };

  /**
   * Reads the bridge only when something changed. The Android side caches the app list and icons
   * and bumps its version when a package is added, removed or replaced; the page keeps the parsed
   * apps and the rendered rows otherwise.
   */
  NS.refreshData = function () {
    var state = NS.state;
    var api = NS.bridge();
    var result = {
      appsChanged: false,
      pinnedChanged: false,
      paletteChanged: false,
      wallpaperChanged: false
    };
    if (!api) {
      return result;
    }

    var version = -1;
    try {
      version = api.getAppsVersion ? api.getAppsVersion() : -1;
    } catch (error) {
      version = -1;
    }
    if (version !== state.appsVersion) {
      var apps = [];
      try {
        apps = JSON.parse(api.getApps() || '[]');
      } catch (error) {
        apps = [];
      }
      if (!Array.isArray(apps)) {
        apps = [];
      }
      state.apps = apps.filter(function (app) {
        return app && typeof app.key === 'string' && typeof app.label === 'string';
      });
      state.apps.sort(function (left, right) {
        var result = NS.compareLabels(left.label, right.label);
        return result !== 0 ? result : NS.compareLabels(left.key, right.key);
      });
      // The catalog bumps its version when it builds a new list, so read it again after getApps.
      try {
        state.appsVersion = api.getAppsVersion ? api.getAppsVersion() : version;
      } catch (error) {
        state.appsVersion = version;
      }
      result.appsChanged = true;
    }

    var savedPinned = [];
    try {
      savedPinned = JSON.parse(api.getPinned() || '[]');
    } catch (error) {
      savedPinned = [];
    }
    if (!Array.isArray(savedPinned)) {
      savedPinned = [];
    }

    var byKey = {};
    state.apps.forEach(function (app) {
      byKey[app.key] = app;
    });
    var clean = [];
    savedPinned.forEach(function (key) {
      if (byKey[key] && clean.indexOf(key) === -1) {
        clean.push(key);
      }
    });
    clean = NS.sortAppKeys(clean, state.apps);
    var orderChanged = clean.length !== savedPinned.length ||
      clean.some(function (key, index) {
        return key !== savedPinned[index];
      });
    if (orderChanged) {
      api.setPinned(clean.join('\n'));
    }
    var pinnedChanged = clean.length !== state.pinned.length ||
      clean.some(function (key, index) {
        return key !== state.pinned[index];
      });
    if (pinnedChanged) {
      state.pinned = clean;
      result.pinnedChanged = true;
    }

    var nowWallpaper = false;
    try {
      nowWallpaper = api.isEscapesWallpaperActive ? !!api.isEscapesWallpaperActive() : false;
    } catch (error) {
      nowWallpaper = false;
    }
    if (nowWallpaper !== state.wallpaperActive) {
      state.wallpaperActive = nowWallpaper;
      result.wallpaperChanged = true;
    }

    var savedPalette = '';
    try {
      savedPalette = api.getPalette() || '';
    } catch (error) {
      savedPalette = '';
    }
    var nextPalette = /^#[0-9a-fA-F]{6}$/.test(savedPalette)
      ? savedPalette.toLowerCase()
      : NS.DEFAULT_PALETTE;
    if (nextPalette !== state.palette) {
      state.palette = nextPalette;
      result.paletteChanged = true;
    }

    return result;
  };

  var dateFormatter = null;
  var dateFormatterFailed = false;
  var lastClockKey = '';
  var lastDateKey = '';

  function formatDate(now) {
    if (!dateFormatter && !dateFormatterFailed) {
      try {
        dateFormatter = new Intl.DateTimeFormat(undefined, {
          weekday: 'long',
          year: 'numeric',
          month: 'long',
          day: 'numeric'
        });
      } catch (error) {
        dateFormatterFailed = true;
      }
    }
    if (dateFormatter) {
      return dateFormatter.format(now);
    }
    return now.toLocaleDateString();
  }

  /** Writes the clock and date only when the minute or the day changed. */
  NS.updateClock = function () {
    var now = new Date();
    var minutes = String(now.getMinutes()).padStart(2, '0');
    var hours = now.getHours();
    var dayKey = now.getFullYear() + '-' + now.getMonth() + '-' + now.getDate();
    var clockKey = dayKey + ' ' + hours + ':' + minutes + (NS.state.is24Hour ? ' 24' : ' 12');
    if (clockKey !== lastClockKey) {
      lastClockKey = clockKey;
      var time;
      if (NS.state.is24Hour) {
        time = String(hours).padStart(2, '0') + ':' + minutes;
      } else {
        time = (hours % 12 || 12) + ':' + minutes;
      }
      if (NS.els.clock.textContent !== time) {
        NS.els.clock.textContent = time;
      }
    }
    if (dayKey !== lastDateKey) {
      lastDateKey = dayKey;
      var dateText = formatDate(now);
      if (NS.els.date.textContent !== dateText) {
        NS.els.date.textContent = dateText;
      }
    }
  };

  /** Wakes once at the start of each minute instead of every second. */
  function scheduleClock() {
    var delay = 60000 - (Date.now() % 60000) + 100;
    setTimeout(function () {
      NS.updateClock();
      scheduleClock();
    }, delay);
  }

  /** Shows the phone wallpaper behind glass panels while an Escapes live wallpaper is set. */
  NS.applyWallpaperMode = function (active) {
    document.documentElement.classList.toggle('show-wallpaper', !!active);
    document.body.classList.toggle('show-wallpaper', !!active);
  };

  /** Runs when Home is shown again: touch only the parts whose data changed. */
  function refreshAndRender() {
    var changes = NS.refreshData();
    if (changes.wallpaperChanged) {
      NS.applyWallpaperMode(NS.state.wallpaperActive);
    }
    if (changes.paletteChanged || changes.appsChanged) {
      NS.applyTheme(NS.state.palette, NS.els.backdrop);
    }
    if (changes.appsChanged || changes.pinnedChanged) {
      NS.renderApps();
    }
    NS.updateClock();
    if (NS.state.modal === 'settings' && NS.openSettingsModal) {
      // Keep the place and any typed address when Settings redraws after a return from Android.
      var oldBody = document.querySelector('#modalRoot .modal-body');
      var oldScroll = oldBody ? oldBody.scrollTop : 0;
      var oldInput = document.querySelector('#modalRoot .settings-input');
      var typed = oldInput ? oldInput.value : '';
      NS.openSettingsModal();
      var newBody = document.querySelector('#modalRoot .modal-body');
      if (newBody) {
        newBody.scrollTop = oldScroll;
      }
      var newInput = document.querySelector('#modalRoot .settings-input');
      if (newInput && typed) {
        newInput.value = typed;
      }
    }
  }

  window.netstarOnResume = function () {
    refreshAndRender();
  };

  window.netstarHandleBack = function () {
    // Android hides an open keyboard before this runs; here Back closes an open dialog.
    if (NS.state.modal) {
      NS.closeModal();
      return true;
    }
    return false;
  };

  function init() {
    NS.els.backdrop = NS.$('backdrop');
    NS.els.clock = NS.$('clock');
    NS.els.date = NS.$('date');
    NS.els.settingsButton = NS.$('settingsButton');
    NS.els.netstarButton = NS.$('netstarButton');
    NS.els.addAppsButton = NS.$('addAppsButton');
    NS.els.emptyHome = NS.$('emptyHome');
    NS.els.appList = NS.$('appList');
    NS.els.modalRoot = NS.$('modalRoot');

    var api = NS.bridge();
    if (api) {
      try {
        NS.state.is24Hour = !!api.is24Hour();
      } catch (error) {
        NS.state.is24Hour = false;
      }
    }

    NS.bindStatic();
    NS.refreshData();
    NS.applyWallpaperMode(NS.state.wallpaperActive);
    NS.applyTheme(NS.state.palette, NS.els.backdrop);
    NS.renderApps();
    NS.updateClock();
    scheduleClock();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})(window.NS);
